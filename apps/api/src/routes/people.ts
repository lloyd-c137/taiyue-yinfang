import { Hono } from 'hono';
import { GrantReq, AccountCreateReq, AccountPatchReq } from '@taiyue/shared';
import { Env, Actor, one, all, stmt, now, id, bad, forbidden, notFound, unprocessable, conflict, auditStmt, notifyStmt, getSettings, storeDate, storeTz, isGuardFailure } from '../lib/core';
import { presentTask } from '../services/tasks';
import { requireAuth, requireModule, requireRole, isAdminRole, teacherStudentSubquery, teacherStudentIds, assertCanActOnStudent, revokeUserSessions, closeRealtimeSessions } from '../lib/auth';
import { hashPassword, tempPassword } from '../lib/crypto';
import { pinyinInitials } from '../lib/pinyin';
import { ledgerStmts, reversiblePointLedger, runBatch } from '../services/ledger';
import { invalidate } from '../lib/hub';
import { walletPointHistory } from '../services/profile';
import { listAdminAccounts, listStoreClasses, replaceAccountMemberships, validateActiveStoreClasses } from '../services/accounts';
import { CsvParseError, parseCsvRows } from '../lib/csv';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const people = new Hono<H>();
people.use('*', requireAuth());

// ---------- 学生查找（T-02）----------
people.get('/students', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const q = (c.req.query('q') ?? '').trim().toLowerCase();
  const classId = c.req.query('classId');
  const args: unknown[] = [a.storeId];
  let sql = `SELECT u.id, u.login, u.display_name AS name, u.pinyin_initials AS py, w.balance - w.held AS available, w.held,
      (SELECT GROUP_CONCAT(cl.name, '、') FROM class_members cm JOIN classes cl ON cl.id=cm.class_id WHERE cm.user_id=u.id AND cm.member_role='STUDENT' AND cl.store_id=u.store_id) AS classes
    FROM users u JOIN wallets w ON w.user_id=u.id WHERE u.store_id=? AND u.role='STUDENT' AND u.status='ACTIVE'`;
  if (a.role === 'TEACHER') { sql += ` AND u.id IN (${teacherStudentSubquery})`; args.push(a.id); }
  if (classId) { sql += ` AND u.id IN (SELECT m.user_id FROM class_members m JOIN classes cl ON cl.id=m.class_id WHERE m.class_id=? AND m.member_role='STUDENT' AND cl.store_id=u.store_id)`; args.push(classId); }
  if (q) { sql += ' AND (u.display_name LIKE ? OR lower(u.login) LIKE ? OR u.pinyin_initials LIKE ?)'; args.push(`%${q}%`, `%${q}%`, `${q}%`); }
  sql += ' ORDER BY u.display_name LIMIT 200';
  const rows = await all<any>(c.env.DB, sql, ...args);
  return c.json({ items: rows });
});

people.get('/classes', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const rows = await listStoreClasses(c.env.DB, a.storeId, a.id, isAdminRole(a.role));
  return c.json({ items: rows });
});

// ---------- 钱包与流水（S-02）----------
people.get('/wallet', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const sid = c.req.query('studentId');
  if (!sid) throw bad('请指定学生');
  await assertCanActOnStudent(c.env.DB, a, sid);
  const w = await one<any>(c.env.DB, 'SELECT balance, held FROM wallets WHERE user_id=?', sid);
  const items = await walletPointHistory(c.env.DB, a.storeId, sid);
  return c.json({ balance: w?.balance ?? 0, held: w?.held ?? 0, available: (w?.balance ?? 0) - (w?.held ?? 0), items });
});

people.get('/reason-templates', async (c) => c.json({ items: await all(c.env.DB, 'SELECT id, direction, label, default_amount AS defaultAmount FROM reason_templates WHERE active=1 ORDER BY direction, sort') }));

// ---------- 登分（T-03 / A-05）----------
people.post('/points/grants', requireRole('TEACHER', 'ADMIN'), requireModule('points'), async (c) => {
  const a = c.get('actor');
  const b = GrantReq.parse(await c.req.json());
  if (b.direction === 'DEDUCT') throw unprocessable('系统不支持扣分，记错了可直接撤回');
  const db = c.env.DB;
  const ids = [...new Set(b.studentIds)];
  for (const sid of ids) await assertCanActOnStudent(db, a, sid);
  const s = await getSettings(db);
  if (a.role === 'TEACHER' && b.amount > s.teacherSingleGrantMax) throw unprocessable(`一次最多 ${s.teacherSingleGrantMax} 分`);
  const batchId = id();
  const reqKey = c.req.header('Idempotency-Key') ?? batchId;
  const total = b.amount * ids.length;
  const reason = b.note ? `${b.reason}：${b.note}` : b.reason;
  const stmts: D1PreparedStatement[] = [];
  if (a.role === 'TEACHER' && b.direction === 'ADD') {
    const d = storeDate(await storeTz(db, a.storeId)).iso;
    stmts.push(stmt(db, `INSERT INTO teacher_daily_quota (teacher_id, date, granted, limit_snapshot) VALUES (?, ?, ?, ?)
      ON CONFLICT (teacher_id, date) DO UPDATE SET granted = granted + excluded.granted, limit_snapshot = excluded.limit_snapshot`, a.id, d, total, s.teacherDailyGrantLimit));
  }
  stmts.push(stmt(db, 'INSERT INTO grant_batches (id, actor_id, direction, amount_each, student_count, total, reason_text, created_at) VALUES (?,?,?,?,?,?,?,?)', batchId, a.id, b.direction, b.amount, ids.length, total, reason, now()));
  for (const sid of ids) {
    stmts.push(...ledgerStmts(db, sid, b.direction === 'ADD' ? 'GRANT' : 'DEDUCT', b.amount, { actorId: a.id, reason, key: `grant:${a.id}:${reqKey}:${sid}`, batchId }));
    stmts.push(notifyStmt(db, sid, 'points', `${a.displayName}：${b.reason} ${b.direction === 'ADD' ? '+' : '−'}${b.amount}`, '/s/points'));
  }
  stmts.push(auditStmt(db, a.id, 'points.grant', 'grant_batch', batchId, { ...b, studentIds: ids }));
  const names = await all<{ id: string; display_name: string }>(db, `SELECT id, display_name FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
  await runBatch(db, stmts, { insufficient: '有学生的可用积分不够扣（积分不能扣成负数）', quota: '今天能发的积分不够了' });
  const after = await all<{ user_id: string; balance: number; held: number }>(db, `SELECT user_id, balance, held FROM wallets WHERE user_id IN (${ids.map(() => '?').join(',')})`, ...ids);
  invalidate(c.env, a.storeId, { users: ids, roles: ['ADMIN'], keys: ['wallet', 'students', 'points'] }, c.executionCtx.waitUntil.bind(c.executionCtx));
  return c.json({ batchId, total, results: after.map((w) => ({ studentId: w.user_id, name: names.find((n) => n.id === w.user_id)?.display_name, available: w.balance - w.held })) });
});

people.get('/points/quota', requireRole('TEACHER'), async (c) => {
  const a = c.get('actor');
  const s = await getSettings(c.env.DB);
  const d = storeDate(await storeTz(c.env.DB, a.storeId)).iso;
  const q = await one<{ granted: number }>(c.env.DB, 'SELECT granted FROM teacher_daily_quota WHERE teacher_id=? AND date=?', a.id, d);
  return c.json({ granted: q?.granted ?? 0, limit: s.teacherDailyGrantLimit, singleGrantMax: s.teacherSingleGrantMax });
});

// 管理员：全局流水 + 冲正
people.get('/points/ledger', requireRole('ADMIN'), async (c) => {
  const q = c.req.query();
  const args: unknown[] = [c.get('actor').storeId];
  let sql = `SELECT l.id, l.kind, l.amount, l.reason_text AS reason, l.created_at AS createdAt, s.display_name AS studentName, s.id AS studentId, a.display_name AS actorName, l.reverses_id AS reversesId, l.grant_batch_id AS batchId,
    (SELECT 1 FROM point_ledger r WHERE r.reverses_id=l.id) AS reversed
    FROM point_ledger l JOIN users s ON s.id=l.user_id LEFT JOIN users a ON a.id=l.actor_id AND a.store_id=s.store_id WHERE s.store_id=? AND l.kind IN ('GRANT','DEDUCT','REFUND','REVERSAL','CAPTURE')`;
  if (q.from) { sql += ' AND l.created_at >= ?'; args.push(q.from); }
  if (q.to) { sql += ' AND l.created_at < ?'; args.push(q.to); }
  if (q.studentId) { sql += ' AND l.user_id = ?'; args.push(q.studentId); }
  if (q.q) { const k = q.q.trim().toLowerCase(); sql += ' AND (s.display_name LIKE ? OR lower(s.login) LIKE ? OR s.pinyin_initials LIKE ?)'; args.push(`%${k}%`, `%${k}%`, `${k}%`); }
  if (q.kind === 'grant') sql += " AND l.kind IN ('GRANT','DEDUCT','REVERSAL')"; else if (q.kind === 'spend') sql += " AND l.kind IN ('CAPTURE','REFUND')";
  if (q.classId) { sql += " AND l.user_id IN (SELECT user_id FROM class_members WHERE class_id=? AND member_role='STUDENT')"; args.push(q.classId); }
  sql += ' ORDER BY l.created_at DESC LIMIT 300';
  return c.json({ items: await all(c.env.DB, sql, ...args) });
});

// ---------- 撤回登分：老师撤回自己今天登的，管理员可撤回任何一条 ----------
type LedgerRow = { id: string; user_id: string; kind: string; amount: number; reason_text: string | null; actor_id: string | null; grant_batch_id: string | null; created_at: string; actor_role: string | null };
/** 这条登分现在还能不能由 actor 撤回（只看权限与时间，余额够不够由账本约束保证） */
function undoBlock(a: Actor, l: LedgerRow, today: string, tz: string): string | null {
  if (!['GRANT', 'DEDUCT'].includes(l.kind)) return '只有登分记录可以撤回';
  if (isAdminRole(a.role)) return null;
  if (l.actor_id !== a.id) return '只能撤回你自己登的分';
  if (storeDate(tz, new Date(l.created_at)).iso !== today) return '只能撤回今天登的分，更早的请找管理员';
  return null;
}
async function reverseEntries(c: any, entries: LedgerRow[]) {
  const a: Actor = c.get('actor'); const db: D1Database = c.env.DB;
  const tz = await storeTz(db, a.storeId); const today = storeDate(tz).iso;
  const stmts: D1PreparedStatement[] = [];
  for (const l of entries) {
    const why = undoBlock(a, l, today, tz);
    if (why) throw forbidden(why);
    stmts.push(...ledgerStmts(db, l.user_id, 'REVERSAL', -l.amount, { actorId: a.id, reason: `撤回：${l.reason_text ?? ''}`, key: `reversal:${l.id}`, reversesId: l.id }));
    // 老师当天发出的加分被撤回：把今天的发分额度还给这位老师
    if (l.kind === 'GRANT' && l.actor_role === 'TEACHER' && storeDate(tz, new Date(l.created_at)).iso === today)
      stmts.push(stmt(db, 'UPDATE teacher_daily_quota SET granted = MAX(0, granted - ?) WHERE teacher_id=? AND date=?', l.amount, l.actor_id, today));
  }
  stmts.push(auditStmt(db, a.id, 'points.reversal', 'point_ledger', entries.length === 1 ? entries[0].id : entries[0].grant_batch_id, { count: entries.length }));
  await runBatch(db, stmts, { insufficient: entries.length > 1 ? '有学生已经用掉了这次的积分，撤回会变成负数，没法整批撤回' : '这个学生的积分已经用掉了，撤回会变成负数', duplicate: '已经撤回过了' });
  const users = [...new Set(entries.map((l) => l.user_id))];
  invalidate(c.env, a.storeId, { users, roles: ['ADMIN', 'TEACHER'], keys: ['wallet', 'points', 'students', 'student', 'quota'] }, c.executionCtx.waitUntil.bind(c.executionCtx));
  return users.length;
}
const LEDGER_FOR_UNDO = `SELECT l.id, l.user_id, l.kind, l.amount, l.reason_text, l.actor_id, l.grant_batch_id, l.created_at, act.role AS actor_role
  FROM point_ledger l JOIN users s ON s.id=l.user_id LEFT JOIN users act ON act.id=l.actor_id
  WHERE s.store_id=? AND NOT EXISTS (SELECT 1 FROM point_ledger r WHERE r.reverses_id=l.id)`;

people.post('/points/reversals', requireRole('TEACHER', 'ADMIN'), requireModule('points'), async (c) => {
  const a = c.get('actor');
  const { ledgerId } = await c.req.json<{ ledgerId: string }>();
  const l = await one<LedgerRow>(c.env.DB, `${LEDGER_FOR_UNDO} AND l.id=?`, a.storeId, ledgerId);
  if (!l) throw conflict('这一条已经撤回过了，或者找不到');
  await reverseEntries(c, [l]);
  return c.json({ ok: true });
});

/** 刚登完分发现点错了：整次撤回（这次点的所有学生） */
people.post('/points/grants/:batchId/undo', requireRole('TEACHER', 'ADMIN'), requireModule('points'), async (c) => {
  const a = c.get('actor');
  const rows = await all<LedgerRow>(c.env.DB, `${LEDGER_FOR_UNDO} AND l.grant_batch_id=? AND l.kind IN ('GRANT','DEDUCT')`, a.storeId, c.req.param('batchId'));
  if (!rows.length) throw conflict('这次登分已经撤回过了');
  const n = await reverseEntries(c, rows);
  return c.json({ ok: true, students: n });
});

// ---------- 学生档案：积分、每一笔记录、兑换过什么（老师看本班，管理员看全部）----------
people.get('/students/:id', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor'); const db = c.env.DB; const sid = c.req.param('id');
  await assertCanActOnStudent(db, a, sid);
  const tz = await storeTz(db, a.storeId); const today = storeDate(tz).iso;
  const u = await one<any>(db, `SELECT u.id, u.login, u.display_name AS name, w.balance, w.held, w.balance - w.held AS available,
      (SELECT GROUP_CONCAT(cl.name, '、') FROM class_members cm JOIN classes cl ON cl.id=cm.class_id WHERE cm.user_id=u.id AND cm.member_role='STUDENT') AS classes
    FROM users u JOIN wallets w ON w.user_id=u.id WHERE u.id=?`, sid);
  const ledger = await all<any>(db, `SELECT l.id, l.kind, l.amount, l.balance_after AS balanceAfter, l.reason_text AS reason, l.created_at AS createdAt, l.task_id AS taskId,
      l.grant_batch_id AS batchId, l.actor_id AS actorId, act.display_name AS actorName, act.role AS actorRole,
      (SELECT 1 FROM point_ledger r WHERE r.reverses_id=l.id) AS reversed
    FROM point_ledger l LEFT JOIN users act ON act.id=l.actor_id WHERE l.user_id=? AND l.kind IN ('GRANT','DEDUCT','CAPTURE','REFUND','REVERSAL')
    ORDER BY l.created_at DESC LIMIT 80`, sid);
  const items = ledger.map((l) => ({ ...l, reversed: !!l.reversed,
    canUndo: !l.reversed && !undoBlock(a, { ...l, kind: l.kind, actor_id: l.actorId, created_at: l.createdAt } as any, today, tz) }));
  const tasks = await all<any>(db, `SELECT t.*, u.display_name AS student_name FROM print_tasks t JOIN users u ON u.id=t.student_id WHERE t.student_id=? ORDER BY t.created_at DESC LIMIT 30`, sid);
  const st = await one<any>(db, `SELECT COUNT(DISTINCT date(created_at)) AS days30, MAX(created_at) AS lastAt FROM point_ledger l
    WHERE user_id=? AND kind IN ('GRANT','DEDUCT') AND NOT EXISTS (SELECT 1 FROM point_ledger r WHERE r.reverses_id=l.id) AND created_at >= ?`, sid, new Date(Date.now() - 30 * 86400_000).toISOString());
  const last = await one<any>(db, `SELECT MAX(created_at) AS lastAt FROM point_ledger l WHERE user_id=? AND kind IN ('GRANT','DEDUCT') AND NOT EXISTS (SELECT 1 FROM point_ledger r WHERE r.reverses_id=l.id)`, sid);
  const earned = await one<any>(db, "SELECT COALESCE(SUM(CASE WHEN kind IN ('GRANT','DEDUCT','REVERSAL') THEN amount END),0) AS net, COALESCE(-SUM(CASE WHEN kind='CAPTURE' THEN amount END),0) - COALESCE(SUM(CASE WHEN kind='REFUND' THEN amount END),0) AS spent FROM point_ledger WHERE user_id=?", sid);
  const live = tasks.filter((t) => !['CANCELLED', 'REJECTED'].includes(t.status));
  return c.json({
    student: u,
    stats: { lastClassAt: last?.lastAt ?? null, classes30: st?.days30 ?? 0, redemptions: live.length, lastRedeemAt: live[0]?.created_at ?? null, earned: earned?.net ?? 0, spent: earned?.spent ?? 0 },
    ledger: items,
    tasks: tasks.map((t) => presentTask(t, a.role, { studentName: t.student_name })),
  });
});

// ---------- 账号与班级（A-02）----------
people.get('/admin/accounts', requireRole('ADMIN'), async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const role = c.req.query('role');
  const args: unknown[] = [c.get('actor').storeId];
  let sql = `SELECT u.id, u.login, u.display_name AS name, u.role, u.status, u.last_login_at AS lastLoginAt, u.must_change_password AS mustChange,
     (SELECT GROUP_CONCAT(cl.name,'、') FROM class_members m JOIN classes cl ON cl.id=m.class_id WHERE m.user_id=u.id) AS classes,
     (SELECT GROUP_CONCAT(m.class_id) FROM class_members m WHERE m.user_id=u.id) AS classIds
     FROM users u WHERE u.store_id=? AND u.role<>'TECH'`;
  if (role === 'DISABLED') sql += " AND u.status='DISABLED'"; else if (role) { sql += ' AND u.role=?'; args.push(role); }
  if (q) { sql += ' AND (u.display_name LIKE ? OR u.login LIKE ? OR u.pinyin_initials LIKE ?)'; args.push(`%${q}%`, `%${q}%`, `${q.toLowerCase()}%`); }
  sql += ' ORDER BY u.role, u.display_name LIMIT 500';
  return c.json({ items: (await all<any>(c.env.DB, sql, ...args)).map((r) => ({ ...r, classIds: r.classIds ? String(r.classIds).split(',') : [] })) });
});

/** 学生不登录：给一个随机、不告诉任何人的密码（只为满足表结构），返回 pwd=null */
async function createUser(db: D1Database, storeId: string, actorId: string, login: string, name: string, role: string, classIds: string[]) {
  const student = role === 'STUDENT';
  const pwd = student ? null : tempPassword();
  const h = await hashPassword(pwd ?? tempPassword() + tempPassword());
  const uid = id(), t = now();
  const memberRole = role === 'TEACHER' ? 'TEACHER' : 'STUDENT';
  const stmts = [
    stmt(db, `INSERT INTO users (id, store_id, login, display_name, pinyin_initials, role, password_hash, password_salt, password_iter, must_change_password, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, uid, storeId, login, name, pinyinInitials(name), role, h.hash, h.salt, h.iter, 0, t, t),
    stmt(db, 'INSERT INTO wallets (user_id, updated_at) VALUES (?,?)', uid, t),
    ...classIds.flatMap((cid) => [
      stmt(db, 'INSERT INTO guard_fail(x) SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM classes WHERE id=? AND store_id=? AND status=\'ACTIVE\')', cid, storeId),
      stmt(db, 'INSERT INTO class_members (class_id, user_id, member_role) SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM classes WHERE id=? AND store_id=? AND status=\'ACTIVE\')', cid, uid, memberRole, cid, storeId),
      stmt(db, `INSERT INTO class_membership_history(id,store_id,class_id,user_id,member_role,valid_from,source,created_by,created_at)
        SELECT ?,?,?,?,?,?,'V2',?,? WHERE EXISTS (SELECT 1 FROM classes WHERE id=? AND store_id=? AND status='ACTIVE')`, id(), storeId, cid, uid, memberRole, t, actorId, t, cid, storeId),
    ]),
    auditStmt(db, actorId, 'account.create', 'user', uid, { login, role }),
  ];
  return { uid, pwd, stmts };
}

people.post('/admin/accounts', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const b = AccountCreateReq.parse(await c.req.json());
  if (b.role === 'ADMIN' && b.classIds.length) throw bad('管理员不用分班');
  const classIds = await validateActiveStoreClasses(c.env.DB, a.storeId, b.classIds);
  const u = await createUser(c.env.DB, a.storeId, a.id, b.login, b.displayName, b.role, classIds);
  try { await c.env.DB.batch(u.stmts); } catch (e) {
    if (isGuardFailure(e)) throw conflict('班级状态已变化，请重新选择班级', 'ACCOUNT_CLASS_CHANGED');
    if (/UNIQUE/.test(String(e))) throw unprocessable('这个账号已经有人用了');
    throw e;
  }
  return c.json({ id: u.uid, login: b.login, tempPassword: u.pwd });
});

/** CSV：学号,姓名,班级（第一行可为表头）。preview=1 只检查不写入。 */
people.post('/admin/accounts/import', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const body = await c.req.json<{ csv?: unknown; commit?: boolean }>();
  if (typeof body.csv !== 'string' || !body.csv.trim()) throw bad('请粘贴或选择学生名单', 'IMPORT_EMPTY');
  const csv = body.csv;
  if (new TextEncoder().encode(csv).byteLength > 1_000_000) return c.json({ code: 'IMPORT_TOO_LARGE', message: '名单文件不能超过 1 MB' }, 413);
  let parsed: ReturnType<typeof parseCsvRows>;
  try { parsed = parseCsvRows(csv); } catch (error) {
    if (error instanceof CsvParseError) throw bad(error.message, 'IMPORT_CSV_INVALID');
    throw error;
  }
  if (parsed[0] && /学号|login/i.test(parsed[0].cells[0] ?? '')) parsed.shift();
  if (!parsed.length) throw bad('名单里没有学生记录', 'IMPORT_EMPTY');
  if (parsed.length > 100) return c.json({ code: 'IMPORT_ROW_LIMIT', message: '每次最多导入 100 名学生，请分批处理' }, 413);
  const classes = await all<{ id: string; name: string }>(c.env.DB, "SELECT id, name FROM classes WHERE store_id=? AND status='ACTIVE'", a.storeId);
  const existing = new Set((await all<{ login: string }>(c.env.DB, 'SELECT login FROM users WHERE store_id=?', a.storeId)).map((r) => r.login));
  const seen = new Set<string>();
  const out = parsed.map(({ line, cells }) => {
    const [login = '', name = '', cls = ''] = cells;
    let error: string | null = null;
    const klass = cls ? classes.find((k) => k.name === cls) : null;
    if (cells.length < 2 || cells.length > 3) error = '每行需要学号、姓名和可选班级，共 2 或 3 列';
    else if (!login || !/^[A-Za-z0-9_.-]{2,32}$/.test(login)) error = '学号格式不对';
    else if (!name) error = '没有名字';
    else if (name.length > 80) error = '姓名不能超过 80 个字符';
    else if (existing.has(login) || seen.has(login)) error = '学号重复';
    else if (cls && !klass) error = `没有「${cls}」这个班`;
    if (login) seen.add(login);
    return { line, login, name, className: cls, classId: klass?.id ?? null, error };
  });
  if (!body.commit || out.some((r) => r.error)) return c.json({ rows: out, ok: !out.some((r) => r.error) });
  const created: { login: string; name: string }[] = [];
  const stmts: D1PreparedStatement[] = [];
  for (const r of out) {
    const u = await createUser(c.env.DB, a.storeId, a.id, r.login, r.name, 'STUDENT', r.classId ? [r.classId] : []);
    stmts.push(...u.stmts); created.push({ login: r.login, name: r.name });
  }
  stmts.push(auditStmt(c.env.DB, a.id, 'account.import', 'users', null, { rowCount: created.length }));
  try { await c.env.DB.batch(stmts); } catch (error) {
    if (isGuardFailure(error)) throw conflict('导入期间班级状态发生变化，请重新检查名单', 'IMPORT_STATE_CHANGED');
    if (/UNIQUE/i.test(String((error as any)?.message ?? error))) throw conflict('有学号刚刚被其他操作创建，请重新检查名单', 'IMPORT_DUPLICATE');
    throw error;
  }
  return c.json({ created });
});

people.patch('/admin/accounts/:id', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const b = AccountPatchReq.parse(await c.req.json());
  const db = c.env.DB;
  const u = await one<any>(db, "SELECT * FROM users WHERE id=? AND store_id=? AND role<>'TECH'", c.req.param('id'), a.storeId);
  if (!u) throw notFound();
  if ((b.status === 'DISABLED' || (b.role && b.role !== 'ADMIN')) && u.role === 'ADMIN') {
    const n = await one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM users WHERE store_id=? AND role='ADMIN' AND status='ACTIVE'", a.storeId);
    if ((n?.n ?? 0) <= 1) throw unprocessable('至少要留一个管理员');
  }
  const shouldRevoke = !!b.role || b.status === 'DISABLED';
  const revokedSessions = shouldRevoke ? await all<{ id: string }>(db, 'SELECT id FROM sessions WHERE user_id=? AND revoked_at IS NULL', u.id) : [];
  const stmts: D1PreparedStatement[] = [stmt(db, 'UPDATE users SET display_name=COALESCE(?,display_name), pinyin_initials=COALESCE(?,pinyin_initials), role=COALESCE(?,role), status=COALESCE(?,status), updated_at=? WHERE id=?',
    b.displayName ?? null, b.displayName ? pinyinInitials(b.displayName) : null, b.role ?? null, b.status ?? null, now(), u.id)];
  if (b.classIds || b.role) {
    stmts.push(...await replaceAccountMemberships(db, { storeId: a.storeId, actorId: a.id, userId: u.id,
      role: b.role ?? u.role, classIds: b.role === 'ADMIN' ? [] : b.classIds ?? [] }));
  }
  if (shouldRevoke) stmts.push(revokeUserSessions(db, u.id));
  stmts.push(auditStmt(db, a.id, 'account.update', 'user', u.id, b));
  try { await db.batch(stmts); } catch (error) {
    if (isGuardFailure(error)) throw conflict('班级状态已变化，请重新选择班级', 'ACCOUNT_CLASS_CHANGED');
    throw error;
  }
  if (revokedSessions.length) c.executionCtx.waitUntil(closeRealtimeSessions(c.env, a.storeId, revokedSessions.map((session) => session.id)));
  return c.json({ ok: true });
});

people.post('/admin/accounts/:id/reset-password', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const u = await one<any>(c.env.DB, "SELECT id, role FROM users WHERE id=? AND store_id=? AND role<>'TECH'", c.req.param('id'), a.storeId);
  if (!u) throw notFound();
  if (u.role === 'STUDENT') throw unprocessable('学生不用登录，没有密码');
  const pwd = tempPassword(); const h = await hashPassword(pwd);
  const revokedSessions = await all<{ id: string }>(c.env.DB, 'SELECT id FROM sessions WHERE user_id=? AND revoked_at IS NULL', u.id);
  await c.env.DB.batch([
    stmt(c.env.DB, 'UPDATE users SET password_hash=?, password_salt=?, password_iter=?, must_change_password=0, failed_logins=0, locked_until=NULL, updated_at=? WHERE id=?', h.hash, h.salt, h.iter, now(), u.id),
    revokeUserSessions(c.env.DB, u.id),
    auditStmt(c.env.DB, a.id, 'account.reset_password', 'user', u.id),
  ]);
  if (revokedSessions.length) c.executionCtx.waitUntil(closeRealtimeSessions(c.env, a.storeId, revokedSessions.map((session) => session.id)));
  return c.json({ tempPassword: pwd });
});

people.post('/admin/classes', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const { name } = await c.req.json<{ name: string }>();
  if (!name?.trim()) throw bad('写个班级名字');
  const cid = id();
  await c.env.DB.batch([stmt(c.env.DB, 'INSERT INTO classes (id, store_id, name) VALUES (?,?,?)', cid, a.storeId, name.trim()), auditStmt(c.env.DB, a.id, 'class.create', 'class', cid)]);
  return c.json({ id: cid });
});

export { forbidden };
