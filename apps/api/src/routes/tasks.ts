import { Hono } from 'hono';
import { TaskCreateReq, CancelReq, IssueReq, PickupConfirmReq, ISSUE_TYPES } from '@taiyue/shared';
import { Env, Actor, one, all, stmt, now, id, bad, forbidden, unprocessable, auditStmt, getSettings } from '../lib/core';
import { requireAuth, requireRole, teacherStudentIds, assertCanActOnStudent } from '../lib/auth';
import { createTask, loadTask, presentTask, cancelTask, transition, techNotifyStmts, TaskRow } from '../services/tasks';
import { invalidate, kick } from '../lib/hub';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const tasks = new Hono<H>();
// 学生不登录：所有打印都由老师或管理员代为兑换
tasks.use('*', requireAuth(), requireRole('TEACHER', 'ADMIN'));

async function canSeeTask(db: D1Database, a: Actor, t: TaskRow) {
  if (a.role === 'ADMIN') return;
  if (!(await teacherStudentIds(db, a.id)).has(t.student_id)) throw forbidden('只能看你班上学生的兑换');
}

const wu = (c: any) => c.executionCtx.waitUntil.bind(c.executionCtx);

tasks.post('/tasks', async (c) => {
  const a = c.get('actor');
  const b = TaskCreateReq.parse(await c.req.json());
  const studentId = b.studentId;
  await assertCanActOnStudent(c.env.DB, a, studentId);
  const s = await getSettings(c.env.DB);
  if (!b.handleModelId && !s.allowBaseOnlyTasks) throw bad('请先挑一个把手');
  let r;
  for (let i = 0; i < 3; i++) {
    try { r = await createTask(c.env, a, { ...b, studentId }); break; }
    catch (e) { if (i < 2 && /task_no/.test(String((e as any)?.message))) continue; throw e; }
  }
  invalidate(c.env, a.storeId, { roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'wallet', 'students'] }, wu(c));
  if (r!.status === 'QUEUED') kick(c.env, a.storeId, wu(c));
  return c.json(r);
});

tasks.get('/tasks', async (c) => {
  const a = c.get('actor');
  const q = c.req.query();
  const args: unknown[] = [a.storeId];
  let sql = `SELECT t.*, u.display_name AS student_name FROM print_tasks t JOIN users u ON u.id=t.student_id WHERE t.store_id=?`;
  if (q.studentId) { sql += ' AND t.student_id=?'; args.push(q.studentId); }
  if (q.status) { const ss = q.status.split(','); sql += ` AND t.status IN (${ss.map(() => '?').join(',')})`; args.push(...ss); }
  if (q.q) { sql += ' AND (t.task_no LIKE ? OR u.display_name LIKE ? OR u.pinyin_initials LIKE ?)'; args.push(`%${q.q}%`, `%${q.q}%`, `${q.q.toLowerCase()}%`); }
  if (q.cancelRequested) sql += ' AND t.cancel_requested_at IS NOT NULL';
  sql += ` ORDER BY CASE t.status WHEN 'COMPLETED' THEN 0 WHEN 'PRINTING' THEN 1 WHEN 'STARTING' THEN 1 WHEN 'PAUSED' THEN 1 ELSE 2 END, t.created_at DESC LIMIT ${Math.min(200, Number(q.limit) || 100)}`;
  let rows = await all<TaskRow & { student_name: string }>(c.env.DB, sql, ...args);
  if (a.role === 'TEACHER') { const mine = await teacherStudentIds(c.env.DB, a.id); rows = rows.filter((r) => mine.has(r.student_id)); }
  return c.json({ items: rows.map((t) => presentTask(t, a.role, { studentName: t.student_name })) });
});

tasks.get('/tasks/:id', async (c) => {
  const a = c.get('actor');
  const t = await loadTask(c.env.DB, c.req.param('id'));
  await canSeeTask(c.env.DB, a, t);
  const stu = await one<any>(c.env.DB, 'SELECT display_name, login FROM users WHERE id=?', t.student_id);
  const events = await all(c.env.DB, `SELECT e.to_status AS toStatus, e.from_status AS fromStatus, e.note, e.actor_type AS actorType, u.display_name AS actorName, e.created_at AS createdAt
    FROM task_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.task_id=? ORDER BY e.created_at`, t.id);
  const issues = await all(c.env.DB, 'SELECT i.id, i.type, i.description, i.status, i.resolution_note AS resolutionNote, u.display_name AS reporter, i.created_at AS createdAt FROM issues i JOIN users u ON u.id=i.reporter_id WHERE i.task_id=? ORDER BY i.created_at', t.id);
  const settings = await getSettings(c.env.DB);
  const printer = a.role === 'TECH' && t.printer_id ? await one<any>(c.env.DB, 'SELECT name FROM printers WHERE id=?', t.printer_id) : null;
  // 老师只看大白话的进展，不出现打印机、切片、网关这些后台细节
  const plain: Record<string, string> = { QUEUED: '已下单，积分已扣', PRINTING: '开始做了', COMPLETED: '做好了，可以交给学生', PICKED_UP: '已交给学生', CANCELLED: '取消了，积分已退回', EXCEPTION: '出了点问题，管理员在处理', CLOSED: '管理员处理完了', REJECTED: '没通过' };
  const shown = a.role === 'TECH' ? events : (events as any[]).flatMap((e) => {
    if (e.toStatus === e.fromStatus) return /取消/.test(e.note ?? '') ? [{ ...e, note: '申请取消', actorType: e.actorType }] : [];
    const n = plain[e.toStatus]; return n ? [{ ...e, note: n, actorName: e.actorType === 'USER' ? e.actorName : null }] : [];
  });
  const ahead = t.status === 'QUEUED' || t.status === 'READY' || t.status === 'PREPARING'
    ? (await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM print_tasks WHERE store_id=? AND status IN ('QUEUED','PREPARING','READY','STARTING','PRINTING','PAUSED') AND created_at < ?", t.store_id, t.created_at))?.n ?? 0 : null;
  return c.json({
    task: presentTask(t, a.role, { studentName: stu?.display_name, studentLogin: stu?.login, ...(a.role === 'TECH' ? { printerName: printer?.name ?? null } : {}), queueAhead: ahead }),
    events: shown, issues,
    pickup: t.status === 'COMPLETED' ? { location: settings.pickupLocation, hours: settings.pickupHours } : null,
  });
});

tasks.post('/tasks/:id/cancel', async (c) => {
  const a = c.get('actor');
  const b = CancelReq.parse(await c.req.json().catch(() => ({})));
  const t = await loadTask(c.env.DB, c.req.param('id'));
  await canSeeTask(c.env.DB, a, t);
  const r = await cancelTask(c.env, a, t, b.reason);
  invalidate(c.env, a.storeId, { roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'wallet', 'dispatch', 'students'] }, wu(c));
  return c.json(r);
});

// ---------- 问题反馈（T-06）----------
tasks.post('/tasks/:id/issues', async (c) => {
  const a = c.get('actor');
  const b = IssueReq.parse(await c.req.json());
  const t = await loadTask(c.env.DB, c.req.param('id'));
  await canSeeTask(c.env.DB, a, t);
  const iid = id();
  const label = ISSUE_TYPES.find((x) => x.id === b.type)?.label ?? '';
  await c.env.DB.batch([
    stmt(c.env.DB, 'INSERT INTO issues (id, task_id, reporter_id, type, description, created_at) VALUES (?,?,?,?,?,?)', iid, t.id, a.id, b.type, b.description ?? null, now()),
    stmt(c.env.DB, 'INSERT INTO task_events (id, task_id, from_status, to_status, actor_type, actor_id, note, created_at) VALUES (?,?,?,?,?,?,?,?)', id(), t.id, t.status, t.status, 'USER', a.id, `${a.displayName} 反馈：${label}${b.description ? `，${b.description}` : ''}`, now()),
    ...(await techNotifyStmts(c.env.DB, a.storeId, `${a.displayName}反馈 ${t.task_no}：${label}`, `/tech/orders?id=${t.id}`)),
    auditStmt(c.env.DB, a.id, 'issue.create', 'issue', iid),
  ]);
  invalidate(c.env, a.storeId, { roles: ['ADMIN'], keys: ['issues', 'tasks', 'today'] }, wu(c));
  return c.json({ id: iid });
});

// ---------- 发成品（T-07 / A-09）：老师/管理员当面交给学生后确认 ----------
tasks.post('/pickups/confirm', async (c) => {
  const a = c.get('actor');
  const { taskIds } = PickupConfirmReq.parse(await c.req.json());
  const done: string[] = [];
  for (const tid of taskIds) {
    const t = await loadTask(c.env.DB, tid);
    await canSeeTask(c.env.DB, a, t);
    await transition(c.env.DB, t, 'pickup', { type: 'USER', id: a.id }, { set: { picked_up_at: now(), picked_up_by: a.id }, note: `${a.displayName} 交给了学生`,
      extra: [auditStmt(c.env.DB, a.id, 'pickup.confirm', 'print_task', t.id)] });
    done.push(t.id);
  }
  invalidate(c.env, a.storeId, { roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'pickup', 'today'] }, wu(c));
  return c.json({ done });
});

export { unprocessable, bad };
