import { Hono } from 'hono';
import { GrantReq, AccountCreateReq, AccountPatchReq } from '@taiyue/shared';
import { Env, Actor, one, all, stmt, now, id, bad, forbidden, notFound, conflict, unprocessable, auditStmt, notifyStmt, getSettings, storeDate, storeTz, isGuardFailure } from '../lib/core';
import { requireAuth, requireRole, teacherStudentSubquery, assertCanActOnStudent, revokeUserSessions, closeRealtimeSessions } from '../lib/auth';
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
  const rows = await listStoreClasses(c.env.DB, a.storeId, a.id, a.role === 'ADMIN');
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
people.post('/points/grants', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const b = GrantReq.parse(await c.req.json());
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
  return c.json({ granted: q?.granted ?? 0, limit: s.teacherDailyGrantLimit });
});

// 管理员：全局流水 + 冲正
people.get('/points/ledger', requireRole('ADMIN'), async (c) => {
  const q = c.req.query();
  const args: unknown[] = [c.get('actor').storeId];
  let sql = `SELECT l.id, l.kind, l.amount, l.reason_text AS reason, l.created_at AS createdAt, s.display_name AS studentName, s.id AS studentId, a.display_name AS actorName, l.reverses_id AS reversesId,
    (SELECT 1 FROM point_ledger r WHERE r.reverses_id=l.id) AS reversed
    FROM point_ledger l JOIN users s ON s.id=l.user_id LEFT JOIN users a ON a.id=l.actor_id AND a.store_id=s.store_id WHERE s.store_id=? AND l.kind IN ('GRANT','DEDUCT','REFUND','REVERSAL','CAPTURE')`;
  if (q.from) { sql += ' AND l.created_at >= ?'; args.push(q.from); }
  if (q.to) { sql += ' AND l.created_at < ?'; args.push(q.to); }
  if (q.studentId) { sql += ' AND l.user_id = ?'; args.push(q.studentId); }
  if (q.classId) { sql += " AND l.user_id IN (SELECT m.user_id FROM class_members m JOIN classes c ON c.id=m.class_id WHERE m.class_id=? AND m.member_role='STUDENT' AND c.store_id=s.store_id)"; args.push(q.classId); }
  sql += ' ORDER BY l.created_at DESC LIMIT 300';
  return c.json({ items: await all(c.env.DB, sql, ...args) });
});

people.post('/points/reversals', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const { ledgerId } = await c.req.json<{ ledgerId: string }>();
  const l = await reversiblePointLedger(c.env.DB, ledgerId, a.storeId);
  if (!l || !['GRANT', 'DEDUCT'].includes(l.kind)) throw bad('只有登分记录可以撤回');
  await runBatch(c.env.DB, [
    ...ledgerStmts(c.env.DB, l.user_id, 'REVERSAL', -l.amount, { actorId: a.id, reason: `撤回：${l.reason_text ?? ''}`, key: `reversal:${l.id}`, reversesId: l.id }),
    auditStmt(c.env.DB, a.id, 'points.reversal', 'point_ledger', l.id),
  ], { insufficient: '这个学生的积分已经用掉了，撤回会变成负数', duplicate: '这一条已经撤回过了' });
  invalidate(c.env, a.storeId, { users: [l.user_id], roles: ['ADMIN'], keys: ['wallet', 'points'] }, c.executionCtx.waitUntil.bind(c.executionCtx));
  return c.json({ ok: true });
});

// ---------- 账号与班级（A-02）----------
people.get('/admin/accounts', requireRole('ADMIN'), async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const role = c.req.query('role');
  return c.json({ items: await listAdminAccounts(c.env.DB, c.get('actor').storeId, q, role) });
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
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, uid, storeId, login, name, pinyinInitials(name), role, h.hash, h.salt, h.iter, student ? 0 : 1, t, t),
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
  const u = await one<any>(db, 'SELECT * FROM users WHERE id=? AND store_id=?', c.req.param('id'), a.storeId);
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
  const u = await one<any>(c.env.DB, 'SELECT id, role FROM users WHERE id=? AND store_id=?', c.req.param('id'), a.storeId);
  if (!u) throw notFound();
  if (u.role === 'STUDENT') throw unprocessable('学生不用登录，没有密码');
  const pwd = tempPassword(); const h = await hashPassword(pwd);
  const revokedSessions = await all<{ id: string }>(c.env.DB, 'SELECT id FROM sessions WHERE user_id=? AND revoked_at IS NULL', u.id);
  await c.env.DB.batch([
    stmt(c.env.DB, 'UPDATE users SET password_hash=?, password_salt=?, password_iter=?, must_change_password=1, failed_logins=0, locked_until=NULL, updated_at=? WHERE id=?', h.hash, h.salt, h.iter, now(), u.id),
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
