import { Hono } from 'hono';
import { GrantReq, AccountCreateReq, AccountPatchReq } from '@taiyue/shared';
import { Env, Actor, one, all, stmt, now, id, bad, forbidden, notFound, unprocessable, auditStmt, notifyStmt, getSettings, storeDate, storeTz } from '../lib/core';
import { requireAuth, requireRole, teacherStudentIds, assertCanActOnStudent, revokeUserSessions } from '../lib/auth';
import { hashPassword, tempPassword } from '../lib/crypto';
import { pinyinInitials } from '../lib/pinyin';
import { ledgerStmts, reversiblePointLedger, runBatch } from '../services/ledger';
import { invalidate } from '../lib/hub';
import { walletPointHistory } from '../services/profile';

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
  if (classId) { sql += ` AND u.id IN (SELECT m.user_id FROM class_members m JOIN classes cl ON cl.id=m.class_id WHERE m.class_id=? AND m.member_role='STUDENT' AND cl.store_id=u.store_id)`; args.push(classId); }
  if (q) { sql += ' AND (u.display_name LIKE ? OR lower(u.login) LIKE ? OR u.pinyin_initials LIKE ?)'; args.push(`%${q}%`, `%${q}%`, `${q}%`); }
  sql += ' ORDER BY u.display_name LIMIT 200';
  let rows = await all<any>(c.env.DB, sql, ...args);
  if (a.role === 'TEACHER') { const mine = await teacherStudentIds(c.env.DB, a.id); rows = rows.filter((r) => mine.has(r.id)); }
  return c.json({ items: rows });
});

people.get('/classes', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const rows = a.role === 'ADMIN'
    ? await all(c.env.DB, `SELECT c.id, c.name, (SELECT COUNT(*) FROM class_members m WHERE m.class_id=c.id AND m.member_role='STUDENT') AS students,
        (SELECT GROUP_CONCAT(u.display_name,'、') FROM class_members m JOIN users u ON u.id=m.user_id WHERE m.class_id=c.id AND m.member_role='TEACHER') AS teachers FROM classes c WHERE c.store_id=? AND c.status='ACTIVE' ORDER BY c.name`, a.storeId)
    : await all(c.env.DB, `SELECT c.id, c.name, (SELECT COUNT(*) FROM class_members m JOIN users s ON s.id=m.user_id AND s.store_id=c.store_id WHERE m.class_id=c.id AND m.member_role='STUDENT') AS students FROM classes c
        JOIN class_members t ON t.class_id=c.id AND t.user_id=? AND t.member_role='TEACHER' WHERE c.store_id=? AND c.status='ACTIVE' ORDER BY c.name`, a.id, a.storeId);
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
  const args: unknown[] = [c.get('actor').storeId];
  let sql = `SELECT u.id, u.login, u.display_name AS name, u.role, u.status, u.last_login_at AS lastLoginAt, u.must_change_password AS mustChange,
     (SELECT GROUP_CONCAT(cl.name,'、') FROM class_members m JOIN classes cl ON cl.id=m.class_id WHERE m.user_id=u.id) AS classes,
     (SELECT GROUP_CONCAT(m.class_id) FROM class_members m WHERE m.user_id=u.id) AS classIds
     FROM users u WHERE u.store_id=?`;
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
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, uid, storeId, login, name, pinyinInitials(name), role, h.hash, h.salt, h.iter, student ? 0 : 1, t, t),
    stmt(db, 'INSERT INTO wallets (user_id, updated_at) VALUES (?,?)', uid, t),
    ...classIds.flatMap((cid) => [
      stmt(db, 'INSERT INTO class_members (class_id, user_id, member_role) SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM classes WHERE id=? AND store_id=?)', cid, uid, memberRole, cid, storeId),
      stmt(db, `INSERT INTO class_membership_history(id,store_id,class_id,user_id,member_role,valid_from,source,created_by,created_at)
        SELECT ?,?,?,?,?,?,'V2',?,? WHERE EXISTS (SELECT 1 FROM classes WHERE id=? AND store_id=?)`, id(), storeId, cid, uid, memberRole, t, actorId, t, cid, storeId),
    ]),
    auditStmt(db, actorId, 'account.create', 'user', uid, { login, role }),
  ];
  return { uid, pwd, stmts };
}

people.post('/admin/accounts', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const b = AccountCreateReq.parse(await c.req.json());
  if (b.role === 'ADMIN' && b.classIds.length) throw bad('管理员不用分班');
  const u = await createUser(c.env.DB, a.storeId, a.id, b.login, b.displayName, b.role, b.classIds);
  try { await c.env.DB.batch(u.stmts); } catch (e) { if (/UNIQUE/.test(String(e))) throw unprocessable('这个账号已经有人用了'); throw e; }
  return c.json({ id: u.uid, login: b.login, tempPassword: u.pwd });
});

/** CSV：学号,姓名,班级（第一行可为表头）。preview=1 只检查不写入。 */
people.post('/admin/accounts/import', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const { csv, commit } = await c.req.json<{ csv: string; commit?: boolean }>();
  const classes = await all<{ id: string; name: string }>(c.env.DB, "SELECT id, name FROM classes WHERE store_id=? AND status='ACTIVE'", a.storeId);
  const existing = new Set((await all<{ login: string }>(c.env.DB, 'SELECT login FROM users WHERE store_id=?', a.storeId)).map((r) => r.login));
  const rows = csv.split(/\r?\n/).map((l) => l.split(/[,，\t]/).map((x) => x.trim())).filter((r) => r.some(Boolean));
  if (rows[0] && /学号|login/i.test(rows[0][0])) rows.shift();
  const seen = new Set<string>();
  const out = rows.map((r, i) => {
    const [login, name, cls] = r;
    let error: string | null = null;
    const klass = cls ? classes.find((k) => k.name === cls) : null;
    if (!login || !/^[A-Za-z0-9_.-]{2,32}$/.test(login)) error = '学号格式不对';
    else if (!name) error = '没有名字';
    else if (existing.has(login) || seen.has(login)) error = '学号重复';
    else if (cls && !klass) error = `没有「${cls}」这个班`;
    if (login) seen.add(login);
    return { line: i + 1, login, name, className: cls ?? '', classId: klass?.id ?? null, error };
  });
  if (!commit || out.some((r) => r.error)) return c.json({ rows: out, ok: !out.some((r) => r.error) });
  const created: { login: string; name: string }[] = [];
  const stmts: D1PreparedStatement[] = [];
  for (const r of out) {
    const u = await createUser(c.env.DB, a.storeId, a.id, r.login, r.name, 'STUDENT', r.classId ? [r.classId] : []);
    stmts.push(...u.stmts); created.push({ login: r.login, name: r.name });
  }
  for (let i = 0; i < stmts.length; i += 400) await c.env.DB.batch(stmts.slice(i, i + 400));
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
  const stmts: D1PreparedStatement[] = [stmt(db, 'UPDATE users SET display_name=COALESCE(?,display_name), pinyin_initials=COALESCE(?,pinyin_initials), role=COALESCE(?,role), status=COALESCE(?,status), updated_at=? WHERE id=?',
    b.displayName ?? null, b.displayName ? pinyinInitials(b.displayName) : null, b.role ?? null, b.status ?? null, now(), u.id)];
  if (b.classIds) {
    const role = (b.role ?? u.role) === 'TEACHER' ? 'TEACHER' : 'STUDENT';
    const timestamp = now();
    const oldMemberships = await all<any>(db, 'SELECT class_id,member_role FROM class_members WHERE user_id=?', u.id);
    stmts.push(stmt(db, 'DELETE FROM class_members WHERE user_id=?', u.id));
    for (const old of oldMemberships) if (!b.classIds.includes(old.class_id) || old.member_role !== role) {
      stmts.push(stmt(db, `UPDATE class_membership_history SET valid_until=? WHERE class_id=? AND user_id=? AND member_role=? AND valid_until IS NULL`, timestamp, old.class_id, u.id, old.member_role));
    }
    if ((b.role ?? u.role) !== 'ADMIN') for (const cid of b.classIds) {
      stmts.push(stmt(db, 'INSERT INTO class_members (class_id, user_id, member_role) SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM classes WHERE id=? AND store_id=?)', cid, u.id, role, cid, a.storeId));
      stmts.push(stmt(db, `INSERT INTO class_membership_history(id,store_id,class_id,user_id,member_role,valid_from,source,created_by,created_at)
        SELECT ?,?,?,?,?,?,'V2',?,? WHERE EXISTS (SELECT 1 FROM classes WHERE id=? AND store_id=?)
        AND NOT EXISTS (SELECT 1 FROM class_membership_history WHERE class_id=? AND user_id=? AND member_role=? AND valid_until IS NULL)`,
        id(), a.storeId, cid, u.id, role, timestamp, a.id, timestamp, cid, a.storeId, cid, u.id, role));
    }
  }
  if (b.role || b.status === 'DISABLED') stmts.push(revokeUserSessions(db, u.id));
  stmts.push(auditStmt(db, a.id, 'account.update', 'user', u.id, b));
  await db.batch(stmts);
  return c.json({ ok: true });
});

people.post('/admin/accounts/:id/reset-password', requireRole('ADMIN'), async (c) => {
  const a = c.get('actor');
  const u = await one<any>(c.env.DB, 'SELECT id, role FROM users WHERE id=? AND store_id=?', c.req.param('id'), a.storeId);
  if (!u) throw notFound();
  if (u.role === 'STUDENT') throw unprocessable('学生不用登录，没有密码');
  const pwd = tempPassword(); const h = await hashPassword(pwd);
  await c.env.DB.batch([
    stmt(c.env.DB, 'UPDATE users SET password_hash=?, password_salt=?, password_iter=?, must_change_password=1, failed_logins=0, locked_until=NULL, updated_at=? WHERE id=?', h.hash, h.salt, h.iter, now(), u.id),
    revokeUserSessions(c.env.DB, u.id),
    auditStmt(c.env.DB, a.id, 'account.reset_password', 'user', u.id),
  ]);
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
