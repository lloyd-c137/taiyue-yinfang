// 人工打印（printMode=MANUAL）：老师下单 → 技术员在后台「订单」看详情、下载模型、手动打印 → 打好了 → 发成品
import { Hono } from 'hono';
import { colorById, computeModuleImpact, ModulesPatchReq, SEAL_STYLES, sealText } from '@taiyue/shared';
import { Env, Actor, one, all, stmt, now, id, bad, notFound, conflict, unprocessable, auditStmt, notifyStmt, getSettings } from '../lib/core';
import { requireAuth, requireRole } from '../lib/auth';
import { loadTask, presentTask, transition, captureStmts, pickupCode, itemLabel, cancelTask, TaskRow } from '../services/tasks';
import { hashPassword, tempPassword } from '../lib/crypto';
import { pinyinInitials } from '../lib/pinyin';
import { revokeUserSessions } from '../lib/auth';
import { invalidate } from '../lib/hub';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const orders = new Hono<H>();
orders.use('*', requireAuth(), requireRole('TECH'));
const wu = (c: any) => c.executionCtx.waitUntil.bind(c.executionCtx);
const refresh = (c: any, t: TaskRow) => invalidate(c.env, c.get('actor').storeId, { users: [t.student_id, t.created_by], roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'task', 'orders', 'wallet', 'today', 'pickup', 'student'] }, wu(c));

export const ORDER_TABS: Record<string, string> = {
  new: "'QUEUED','PREPARING','READY'",
  printing: "'STARTING','PRINTING','PAUSED'",
  done: "'COMPLETED'",
  problem: "'EXCEPTION'",
  all: "'QUEUED','PREPARING','READY','STARTING','PRINTING','PAUSED','COMPLETED','PICKED_UP','EXCEPTION','CANCELLED','CLOSED','PENDING_REVIEW','REJECTED'",
};

/** 技术员要的全部信息：谁的、做什么、什么颜色、几套、印章刻什么字多大、模型文件在哪 */
function detail(t: TaskRow & Record<string, any>) {
  const snap = JSON.parse(t.snapshot_json);
  const d = snap.base?.design;
  const style = d ? SEAL_STYLES.find((s) => s.id === d.style) : null;
  return {
    ...presentTask(t, 'ADMIN', { studentName: t.student_name }),
    studentLogin: t.student_login, studentClasses: t.student_classes, creatorName: t.creator_name, creatorRole: t.created_by_role,
    hasOpenIssue: !!t.open_issues,
    model: {
      id: t.handle_model_id, title: snap.handle.title, coverKey: snap.handle.coverKey,
      // 下单时的文件；老订单没记，就用模型现在的文件
      fileKey: snap.handle.sourceKey ?? t.model_source_key ?? null, clipKey: snap.handle.stlKey ?? t.model_stl_key ?? null,
      sourceUrl: snap.handle.sourceUrl ?? t.model_source_url ?? null,
      color: snap.handle.color, colorName: colorById(snap.handle.color)?.name, colorHex: colorById(snap.handle.color)?.hex,
    },
    seal: d ? {
      text: sealText(d), styleName: style?.name ?? d.style, shape: d.shape, engraving: d.engraving === 'yin' ? '白字（字凹下去）' : '红字（字凸出来）',
      widthMm: d.width, heightMm: d.height, baseMm: d.base, reliefMm: d.relief, borderMm: d.border, connector: d.connector, fontTag: style?.fontTag,
      color: snap.base.color, colorName: colorById(snap.base.color)?.name, colorHex: colorById(snap.base.color)?.hex, design: d,
    } : null,
  };
}

const SELECT = `SELECT t.*, s.display_name AS student_name, s.login AS student_login, cr.display_name AS creator_name,
    (SELECT GROUP_CONCAT(cl.name, '、') FROM class_members cm JOIN classes cl ON cl.id=cm.class_id WHERE cm.user_id=s.id AND cm.member_role='STUDENT') AS student_classes,
    m.source_key AS model_source_key, m.handle_stl_key AS model_stl_key, m.source_url AS model_source_url,
    (SELECT COUNT(*) FROM issues i WHERE i.task_id=t.id AND i.status='OPEN') AS open_issues
  FROM print_tasks t JOIN users s ON s.id=t.student_id LEFT JOIN users cr ON cr.id=t.created_by LEFT JOIN models m ON m.id=t.handle_model_id`;

orders.get('/orders', async (c) => {
  const a = c.get('actor'); const q = c.req.query();
  const tab = ORDER_TABS[q.tab ?? 'new'] ? (q.tab ?? 'new') : 'new';
  const args: unknown[] = [a.storeId];
  let where = `t.store_id=? AND (t.status IN (${ORDER_TABS[tab]})${tab === 'problem' ? " OR EXISTS (SELECT 1 FROM issues i WHERE i.task_id=t.id AND i.status='OPEN')" : ''})`;
  if (q.q) { const k = q.q.trim().toLowerCase(); where += ' AND (s.display_name LIKE ? OR s.pinyin_initials LIKE ? OR lower(s.login) LIKE ? OR t.task_no LIKE ?)'; args.push(`%${k}%`, `${k}%`, `%${k}%`, `%${k.toUpperCase()}%`); }
  // 新订单先来先做；其他按最近
  const order = tab === 'new' ? 't.queue_priority DESC, t.created_at ASC' : 't.status_changed_at DESC';
  const rows = await all<any>(c.env.DB, `${SELECT} WHERE ${where} ORDER BY ${order} LIMIT 200`, ...args);
  const counts = await one<any>(c.env.DB, `SELECT SUM(status IN ('QUEUED','PREPARING','READY')) AS new, SUM(status IN ('STARTING','PRINTING','PAUSED')) AS printing, SUM(status='COMPLETED') AS done,
      SUM(status='EXCEPTION' OR EXISTS (SELECT 1 FROM issues i WHERE i.task_id=print_tasks.id AND i.status='OPEN')) AS problem FROM print_tasks WHERE store_id=?`, a.storeId);
  return c.json({ items: rows.map(detail), counts: { new: counts?.new ?? 0, printing: counts?.printing ?? 0, done: counts?.done ?? 0, problem: counts?.problem ?? 0 } });
});

orders.get('/orders/:id', async (c) => {
  const t = await one<any>(c.env.DB, `${SELECT} WHERE t.id=? AND t.store_id=?`, c.req.param('id'), c.get('actor').storeId);
  if (!t) return c.json({ code: 'NOT_FOUND', message: '找不到这个订单' }, 404);
  const events = await all(c.env.DB, `SELECT e.from_status AS fromStatus, e.to_status AS toStatus, e.note, e.created_at AS at, u.display_name AS actor FROM task_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.task_id=? ORDER BY e.created_at`, t.id);
  const issues = await all(c.env.DB, `SELECT i.id, i.type, i.description, i.status, i.created_at AS at, u.display_name AS reporter FROM issues i LEFT JOIN users u ON u.id=i.reporter_id WHERE i.task_id=? ORDER BY i.created_at DESC`, t.id);
  return c.json({ order: detail(t), events, issues });
});

/** 开始打印：这时才真正扣学生的分 */
orders.post('/orders/:id/start', async (c) => {
  const a = c.get('actor'); const db = c.env.DB;
  const t = await loadTask(db, c.req.param('id'), a.storeId);
  if (t.cancel_requested_at) throw conflict('老师申请取消了这单，先处理取消');
  await transition(db, t, 'manual_start', { type: 'USER', id: a.id }, {
    set: { started_at: now(), captured: t.points_total > 0 ? 1 : 0, progress: 0 }, note: `${a.displayName} 开始手动打印`,
    extra: [...captureStmts(db, t), auditStmt(db, a.id, 'order.start', 'print_task', t.id)],
  });
  refresh(c, t);
  return c.json({ ok: true });
});

/** 打好了：进入「发成品」，通知下单的老师 */
orders.post('/orders/:id/finish', async (c) => {
  const a = c.get('actor'); const db = c.env.DB;
  let t = await loadTask(db, c.req.param('id'), a.storeId);
  if (t.status === 'PAUSED') { await transition(db, t, 'resume', { type: 'USER', id: a.id }); t = await loadTask(db, t.id, a.storeId); }
  for (let i = 0; i < 5; i++) {
    try {
      await transition(db, t, 'finish', { type: 'USER', id: a.id }, {
        set: { finished_at: now(), progress: 100, remaining_min: 0, pickup_code: pickupCode() }, note: `${a.displayName}：打好了，可以交给学生`,
        extra: [notifyStmt(db, t.created_by, 'ready', `${itemLabel(t)} 做好了，可以交给学生`, t.created_by_role === 'TEACHER' ? '/t/handout' : '/a/pickup'), auditStmt(db, a.id, 'order.finish', 'print_task', t.id)],
      });
      break;
    } catch (e) { if (!/pickup_code|UNIQUE/.test(String((e as any)?.message)) || i === 4) throw e; }
  }
  refresh(c, t);
  return c.json({ ok: true });
});

/** 打坏了：转到「有问题」，再选重打 / 退分 / 结束 */
orders.post('/orders/:id/fail', async (c) => {
  const a = c.get('actor'); const db = c.env.DB;
  const { note } = await c.req.json<{ note?: string }>().catch(() => ({ note: undefined }));
  const t = await loadTask(db, c.req.param('id'), a.storeId);
  await transition(db, t, 'fail', { type: 'USER', id: a.id }, {
    set: { failure_code: 'PRINT_FAILED', failure_detail: note?.slice(0, 200) || '技术员标记没打好' }, note: `没打好${note ? `：${note.slice(0, 200)}` : ''}`,
    extra: [auditStmt(db, a.id, 'order.fail', 'print_task', t.id)],
  });
  refresh(c, t);
  return c.json({ ok: true });
});

/** 还没开始做的订单：技术员取消，扣的分退回给学生 */
orders.post('/orders/:id/cancel', async (c) => {
  const a = c.get('actor');
  const t = await loadTask(c.env.DB, c.req.param('id'), a.storeId);
  if (!['QUEUED', 'PREPARING', 'READY', 'PENDING_REVIEW'].includes(t.status)) throw conflict('已经开始做了，请用「没打好」转到有问题再退分');
  const { note } = await c.req.json<{ note?: string }>().catch(() => ({ note: undefined }));
  await cancelTask(c.env, a, t, note || '技术员取消');
  refresh(c, t);
  return c.json({ ok: true });
});

// ---------- 技术员（平台开发者）账号：只在技术员后台管理，门店管理员看不到 ----------
orders.get('/accounts', async (c) => c.json({ items: await all(c.env.DB, `SELECT id, login, display_name AS name, status, last_login_at AS lastLoginAt, must_change_password AS mustChange, created_at AS createdAt
  FROM users WHERE store_id=? AND role='TECH' ORDER BY created_at`, c.get('actor').storeId) }));
orders.post('/accounts', async (c) => {
  const a = c.get('actor'); const db = c.env.DB;
  const b = await c.req.json<{ login: string; displayName: string }>();
  if (!b.login || !/^[A-Za-z0-9_.-]{2,32}$/.test(b.login)) throw bad('账号只能是字母、数字');
  if (!b.displayName?.trim()) throw bad('写个名字');
  if (await one(db, 'SELECT id FROM users WHERE store_id=? AND login=?', a.storeId, b.login)) throw unprocessable('这个账号已经有人用了');
  const pwd = tempPassword() + tempPassword().slice(0, 4); const h = await hashPassword(pwd); const uid = id(), t = now();
  await db.batch([
    stmt(db, `INSERT INTO users (id, store_id, login, display_name, pinyin_initials, role, password_hash, password_salt, password_iter, must_change_password, created_at, updated_at)
      VALUES (?,?,?,?,?,'TECH',?,?,?,0,?,?)`, uid, a.storeId, b.login, b.displayName.trim(), pinyinInitials(b.displayName.trim()), h.hash, h.salt, h.iter, t, t),
    stmt(db, 'INSERT INTO wallets (user_id, updated_at) VALUES (?, ?)', uid, t),
    auditStmt(db, a.id, 'tech.create', 'user', uid, { login: b.login }),
  ]);
  return c.json({ id: uid, tempPassword: pwd });
});
orders.post('/accounts/:id/:action{disable|enable|reset}', async (c) => {
  const a = c.get('actor'); const db = c.env.DB; const action = c.req.param('action');
  const u = await one<any>(db, "SELECT id FROM users WHERE id=? AND store_id=? AND role='TECH'", c.req.param('id'), a.storeId);
  if (!u) throw notFound();
  if (action === 'disable') {
    if (u.id === a.id) throw unprocessable('不能停用自己');
    await db.batch([stmt(db, "UPDATE users SET status='DISABLED', updated_at=? WHERE id=?", now(), u.id), revokeUserSessions(db, u.id), auditStmt(db, a.id, 'tech.disable', 'user', u.id)]);
    return c.json({ ok: true });
  }
  if (action === 'enable') { await db.batch([stmt(db, "UPDATE users SET status='ACTIVE', updated_at=? WHERE id=?", now(), u.id), auditStmt(db, a.id, 'tech.enable', 'user', u.id)]); return c.json({ ok: true }); }
  const pwd = tempPassword() + tempPassword().slice(0, 4); const h = await hashPassword(pwd);
  await db.batch([stmt(db, 'UPDATE users SET password_hash=?, password_salt=?, password_iter=?, must_change_password=0, failed_logins=0, locked_until=NULL, totp_secret_enc=NULL, updated_at=? WHERE id=?', h.hash, h.salt, h.iter, now(), u.id),
    revokeUserSessions(db, u.id), auditStmt(db, a.id, 'tech.reset', 'user', u.id)]);
  return c.json({ tempPassword: pwd });
});

// ---------- 功能开关（TECH 专属：热生效 + 强依赖自动级联 + 审计）----------
orders.get('/modules', async (c) => {
  const settings = await getSettings(c.env.DB);
  return c.json({ modules: settings.modules, printMode: settings.printMode });
});

orders.put('/modules', async (c) => {
  const a = c.get('actor');
  const db = c.env.DB;
  const patch = ModulesPatchReq.parse(await c.req.json());
  const current = await getSettings(db);
  const { resolved, cascadedOff, warnings } = computeModuleImpact(current.modules, patch);
  const nextPrintMode = resolved.autoPrint ? 'AUTO' : 'MANUAL';
  const ts = now();
  await db.batch([
    stmt(db, 'INSERT INTO settings (key, value_json, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at', 'modules', JSON.stringify(resolved), a.id, ts),
    stmt(db, 'INSERT INTO settings (key, value_json, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at', 'printMode', JSON.stringify(nextPrintMode), a.id, ts),
    auditStmt(db, a.id, 'tech.modules.update', 'settings', 'modules', { from: current.modules, to: resolved, cascadedOff }),
  ]);
  invalidate(c.env, a.storeId, { roles: ['TECH', 'ADMIN', 'TEACHER'], keys: ['me', 'settings', 'modules', 'today'] }, wu(c));
  return c.json({ modules: resolved, printMode: nextPrintMode, cascadedOff, warnings });
});
