import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { LoginReq, ChangePasswordReq } from '@taiyue/shared';
import { Env, Actor, ApiError, one, all, stmt, now, id, bad, auditStmt, unprocessable } from '../lib/core';
import { hashPassword, verifyPassword, PBKDF2_ITER, timingSafeEqual } from '../lib/crypto';
import { createSession, endSession, requireAuth, revokeUserSessions, closeRealtimeSessions, loadSession, COOKIE } from '../lib/auth';
import { pinyinInitials } from '../lib/pinyin';
import { currentStoreClasses } from '../services/profile';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const auth = new Hono<H>();

/** 首次部署：在没有任何管理员时，凭 SETUP_TOKEN 创建第一个管理员 */
auth.post('/setup', async (c) => {
  const b = await c.req.json<{ token: string; login: string; displayName: string; password: string }>();
  if (!c.env.SETUP_TOKEN || !b.token || !timingSafeEqual(b.token, c.env.SETUP_TOKEN)) throw new ApiError(403, 'FORBIDDEN', '口令不对');
  const n = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM users WHERE role='ADMIN'");
  if (n && n.n > 0) throw new ApiError(409, 'ALREADY_SETUP', '已经有管理员了');
  if (!b.login || !b.password || b.password.length < 10) throw bad('管理员密码至少 10 位');
  const h = await hashPassword(b.password);
  const uid = id(), t = now();
  await c.env.DB.batch([
    stmt(c.env.DB, `INSERT INTO users (id, store_id, login, display_name, pinyin_initials, role, password_hash, password_salt, password_iter, must_change_password, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'ADMIN', ?, ?, ?, 0, ?, ?)`, uid, c.env.STORE_ID, b.login, b.displayName || b.login, pinyinInitials(b.displayName || b.login), h.hash, h.salt, h.iter, t, t),
    stmt(c.env.DB, 'INSERT INTO wallets (user_id, updated_at) VALUES (?, ?)', uid, t),
    auditStmt(c.env.DB, uid, 'setup.admin', 'user', uid),
  ]);
  return c.json({ id: uid });
});

/** 第一个技术员（平台开发者）：用部署时的 SETUP_TOKEN 建；之后技术员在技术员后台互相添加 */
auth.post('/setup-tech', async (c) => {
  const b = await c.req.json<{ token: string; login: string; displayName: string; password: string }>();
  if (!c.env.SETUP_TOKEN || !b.token || !timingSafeEqual(b.token, c.env.SETUP_TOKEN)) throw new ApiError(403, 'FORBIDDEN', '口令不对');
  if (!b.login || !/^[A-Za-z0-9_.-]{2,32}$/.test(b.login) || !b.password || b.password.length < 10) throw bad('账号只能是字母数字，密码至少 10 位');
  const exists = await one(c.env.DB, 'SELECT id FROM users WHERE store_id=? AND login=?', c.env.STORE_ID, b.login);
  if (exists) throw new ApiError(409, 'ALREADY_EXISTS', '这个账号已经有了');
  const h = await hashPassword(b.password);
  const uid = id(), t = now();
  await c.env.DB.batch([
    stmt(c.env.DB, `INSERT INTO users (id, store_id, login, display_name, pinyin_initials, role, password_hash, password_salt, password_iter, must_change_password, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'TECH', ?, ?, ?, 0, ?, ?)`, uid, c.env.STORE_ID, b.login, b.displayName || b.login, pinyinInitials(b.displayName || b.login), h.hash, h.salt, h.iter, t, t),
    stmt(c.env.DB, 'INSERT INTO wallets (user_id, updated_at) VALUES (?, ?)', uid, t),
    auditStmt(c.env.DB, uid, 'setup.tech', 'user', uid),
  ]);
  return c.json({ id: uid });
});

auth.post('/login', async (c) => {
  const b = LoginReq.parse(await c.req.json());
  const db = c.env.DB;
  const u = await one<any>(db, 'SELECT * FROM users WHERE store_id=? AND login=?', c.env.STORE_ID, b.login);
  const fail = () => new ApiError(401, 'BAD_CREDENTIALS', '学号/账号或密码不对');
  if (!u || u.status !== 'ACTIVE') { await hashPassword(b.password); throw fail(); }
  if (u.role === 'STUDENT') { await hashPassword(b.password); throw new ApiError(403, 'STUDENT_NO_LOGIN', '学生不用登录。想兑换模型，请找老师帮你'); }
  if (u.locked_until && Date.parse(u.locked_until) > Date.now()) {
    const mins = Math.ceil((Date.parse(u.locked_until) - Date.now()) / 60000);
    throw new ApiError(423, 'LOCKED', `输错太多次了，${mins} 分钟后再试，或找老师重置密码`);
  }
  if (!(await verifyPassword(b.password, u.password_hash, u.password_salt, u.password_iter))) {
    const failed = u.failed_logins + 1;
    await db.prepare('UPDATE users SET failed_logins=?, locked_until=? WHERE id=?').bind(failed >= 5 ? 0 : failed, failed >= 5 ? new Date(Date.now() + 15 * 60000).toISOString() : null, u.id).run();
    const left = 5 - failed;
    throw new ApiError(401, 'BAD_CREDENTIALS', left > 0 ? `学号/账号或密码不对，还可以再试 ${left} 次` : '输错 5 次了，15 分钟后再试', { left: Math.max(0, left) });
  }
  const upd: D1PreparedStatement[] = [stmt(db, 'UPDATE users SET failed_logins=0, locked_until=NULL, last_login_at=? WHERE id=?', now(), u.id)];
  if (u.password_iter < PBKDF2_ITER) {
    const h = await hashPassword(b.password);
    upd.push(stmt(db, 'UPDATE users SET password_hash=?, password_salt=?, password_iter=? WHERE id=?', h.hash, h.salt, h.iter, u.id));
  }
  upd.push(auditStmt(db, u.id, 'auth.login', 'user', u.id, undefined, c.req.header('cf-connecting-ip')));
  await db.batch(upd);
  const mfa = u.role === 'ADMIN' || u.role === 'TECH';
  await createSession(c as any, u.id, mfa);
  return c.json({ role: u.role, displayName: u.display_name, mfa: mfa ? (u.totp_secret_enc ? 'verify' : 'setup') : null, mustChangePassword: !!u.must_change_password });
});

auth.get('/mfa/setup', requireAuth({ allowMfaPending: true, allowMustChange: true }), async (c) => {
  const u = await one<any>(c.env.DB, 'SELECT login, totp_secret_enc FROM users WHERE id=?', c.get('actor').id);
  if (u.totp_secret_enc) throw bad('已经设置过验证器');
  const secret = newTotpSecret();
  await c.env.DB.prepare('UPDATE sessions SET ua=? WHERE id=?').bind(`totp-setup:${await encrypt(c.env.DATA_KEY, secret)}`, c.get('actor').sessionId).run();
  return c.json({ secret, uri: `otpauth://totp/${encodeURIComponent('太悦印坊:' + u.login)}?secret=${secret}&issuer=${encodeURIComponent('太悦印坊')}` });
});

auth.post('/mfa', requireAuth({ allowMfaPending: true, allowMustChange: true }), async (c) => {
  const { code } = MfaReq.parse(await c.req.json());
  const a = c.get('actor');
  const u = await one<any>(c.env.DB, 'SELECT totp_secret_enc FROM users WHERE id=?', a.id);
  let secret: string | null = null; let enabling = false;
  if (u.totp_secret_enc) secret = await decrypt(c.env.DATA_KEY, u.totp_secret_enc);
  else {
    const s = await one<{ ua: string }>(c.env.DB, 'SELECT ua FROM sessions WHERE id=?', a.sessionId);
    if (!s?.ua?.startsWith('totp-setup:')) throw bad('请先打开验证器设置');
    secret = await decrypt(c.env.DATA_KEY, s.ua.slice('totp-setup:'.length)); enabling = true;
  }
  if (!(await verifyTotp(secret, code))) throw new ApiError(401, 'BAD_CODE', '验证码不对，请看手机上最新的 6 位数');
  const stmts = [stmt(c.env.DB, 'UPDATE sessions SET mfa_pending=0, ua=NULL WHERE id=?', a.sessionId)];
  if (enabling) stmts.push(stmt(c.env.DB, 'UPDATE users SET totp_secret_enc=? WHERE id=?', await encrypt(c.env.DATA_KEY, secret), a.id), auditStmt(c.env.DB, a.id, 'auth.mfa_enabled', 'user', a.id));
  await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});

auth.post('/logout', async (c) => { await endSession(c as any); return c.json({ ok: true }); });

auth.post('/password', requireAuth({ allowMustChange: true }), async (c) => {
  const b = ChangePasswordReq.parse(await c.req.json());
  const a = c.get('actor');
  const u = await one<any>(c.env.DB, 'SELECT * FROM users WHERE id=?', a.id);
  if (!(await verifyPassword(b.oldPassword, u.password_hash, u.password_salt, u.password_iter))) throw new ApiError(401, 'BAD_CREDENTIALS', '原来的密码不对');
  if (b.newPassword === b.oldPassword) throw unprocessable('新密码要和原来的不一样');
  if ((u.role === 'ADMIN' || u.role === 'TECH') && b.newPassword.length < 10) throw unprocessable('管理员和技术员密码至少 10 位');
  const h = await hashPassword(b.newPassword);
  const revoked = await all<{ id: string }>(c.env.DB, 'SELECT id FROM sessions WHERE user_id=? AND id<>? AND revoked_at IS NULL', a.id, a.sessionId);
  await c.env.DB.batch([
    stmt(c.env.DB, 'UPDATE users SET password_hash=?, password_salt=?, password_iter=?, must_change_password=0, updated_at=? WHERE id=?', h.hash, h.salt, h.iter, now(), a.id),
    stmt(c.env.DB, 'UPDATE sessions SET revoked_at=? WHERE user_id=? AND id<>? AND revoked_at IS NULL', now(), a.id, a.sessionId),
    auditStmt(c.env.DB, a.id, 'auth.password_changed', 'user', a.id),
  ]);
  if (revoked.length) c.executionCtx.waitUntil(closeRealtimeSessions(c.env, a.storeId, revoked.map((session) => session.id)));
  return c.json({ ok: true });
});

auth.get('/me', async (c) => {
  const s = await loadSession(c.env, getCookie(c, COOKIE));
  if (!s) return c.json({ user: null });
  const db = c.env.DB;
  const classes = await currentStoreClasses(db, s.store_id, s.user_id);
  const w = await one<{ balance: number; held: number }>(db, 'SELECT balance, held FROM wallets WHERE user_id=?', s.user_id);
  const unread = await one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND read_at IS NULL', s.user_id);
  const u = await one<any>(db, 'SELECT login, totp_secret_enc, onboarding_json FROM users WHERE id=?', s.user_id);
  let onboarding: Record<string, string> = {};
  try { onboarding = JSON.parse(u.onboarding_json || '{}'); } catch { /* 坏数据当成没看过 */ }
  return c.json({ user: { id: s.user_id, login: u.login, role: s.role, displayName: s.display_name, mustChangePassword: !!s.must_change_password,
    mfa: s.mfa_pending ? (u.totp_secret_enc ? 'verify' : 'setup') : null, classes, wallet: w ? { balance: w.balance, held: w.held, available: w.balance - w.held } : null, unread: unread?.n ?? 0, onboarding } });
});

// 新手教程：记下看过哪一段；reset=true 时全部清空（「再看一遍教程」）
auth.post('/onboarding', requireAuth(), async (c) => {
  const b = await c.req.json<{ key?: string; reset?: boolean }>();
  const uid = c.get('actor').id;
  if (b.reset) { await c.env.DB.prepare("UPDATE users SET onboarding_json='{}' WHERE id=?").bind(uid).run(); return c.json({ onboarding: {} }); }
  if (!b.key || !/^[a-z0-9-]{1,32}$/.test(b.key)) throw bad('教程名不对');
  const u = await one<{ onboarding_json: string }>(c.env.DB, 'SELECT onboarding_json FROM users WHERE id=?', uid);
  let cur: Record<string, string> = {};
  try { cur = JSON.parse(u?.onboarding_json || '{}'); } catch { /* 忽略 */ }
  if (Object.keys(cur).length < 50) cur[b.key] = now();
  await c.env.DB.prepare('UPDATE users SET onboarding_json=? WHERE id=?').bind(JSON.stringify(cur), uid).run();
  return c.json({ onboarding: cur });
});

auth.get('/notifications', requireAuth(), async (c) => {
  return c.json({ items: await all(c.env.DB, 'SELECT id, type, title, link, read_at AS readAt, created_at AS createdAt FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 50', c.get('actor').id) });
});
auth.post('/notifications/read', requireAuth(), async (c) => {
  await c.env.DB.prepare('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL').bind(now(), c.get('actor').id).run();
  return c.json({ ok: true });
});

export { revokeUserSessions };
