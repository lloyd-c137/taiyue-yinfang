import type { MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { MODULE_META, type ModuleKey, type Role } from '@taiyue/shared';
import { ApiError, Env, Actor, AppCtx, one, all, now, forbidden, getSettings } from './core';
import { randomToken, sha256Hex } from './crypto';
import { hubCall } from './hub';

export const COOKIE = '__Host-ty_sid';
const IDLE_MS: Record<Role, number> = { STUDENT: 7 * 86400_000, TEACHER: 7 * 86400_000, ADMIN: 8 * 3600_000, TECH: 8 * 3600_000 };
const ABS_MS = 30 * 86400_000;

export async function createSession(c: AppCtx, userId: string) {
  const token = randomToken(32);
  const sid = await sha256Hex(token);
  const t = now();
  await c.env.DB.prepare('INSERT INTO sessions (id, user_id, mfa_pending, created_at, last_seen_at, expires_at, ip, ua) VALUES (?,?,0,?,?,?,?,?)')
    .bind(sid, userId, t, t, new Date(Date.now() + ABS_MS).toISOString(), c.req.header('cf-connecting-ip') ?? null, (c.req.header('user-agent') ?? '').slice(0, 200)).run();
  setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: ABS_MS / 1000 });
  return sid;
}

export async function createBearerSession(c: AppCtx, userId: string) {
  const token = randomToken(32);
  const sid = await sha256Hex(token);
  const t = now();
  await c.env.DB.prepare('INSERT INTO sessions (id, user_id, mfa_pending, created_at, last_seen_at, expires_at, ip, ua) VALUES (?,?,0,?,?,?,?,?)')
    .bind(sid, userId, t, t, new Date(Date.now() + 7 * 86400_000).toISOString(), c.req.header('cf-connecting-ip') ?? null, (c.req.header('user-agent') ?? '').slice(0, 200)).run();
  return token;
}

export function getRequestToken(c: AppCtx) {
  const bearer = c.req.header('authorization')?.match(/^Bearer\s+([A-Za-z0-9_-]+)$/i)?.[1];
  return bearer ?? getCookie(c, COOKIE);
}

export async function endSession(c: AppCtx) {
  const token = getRequestToken(c);
  if (token) {
    const sid = await sha256Hex(token);
    const session = await one<{ store_id: string }>(c.env.DB, 'SELECT u.store_id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=? AND u.store_id=?', sid, c.env.STORE_ID);
    if (session) {
      await c.env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE id=? AND revoked_at IS NULL AND user_id IN (SELECT id FROM users WHERE store_id=?)')
        .bind(now(), sid, c.env.STORE_ID).run();
      c.executionCtx.waitUntil(hubCall(c.env, session.store_id, '/kick-sessions', { sessionIds: [sid] }).catch(() => undefined));
    }
  }
  deleteCookie(c, COOKIE, { path: '/', secure: true });
}

export async function closeRealtimeSessions(env: Env, storeId: string, sessionIds: string[]) {
  for (let i = 0; i < sessionIds.length; i += 200) {
    await hubCall(env, storeId, '/kick-sessions', { sessionIds: sessionIds.slice(i, i + 200) }).catch(() => undefined);
  }
}

export const revokeUserSessions = (db: D1Database, userId: string) =>
  db.prepare('UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').bind(now(), userId);

interface SessionRow { id: string; user_id: string; last_seen_at: string; expires_at: string; role: Role; display_name: string; store_id: string; status: string; must_change_password: number }

export async function loadSession(env: Env, token: string | undefined) {
  if (!token) return null;
  const sid = await sha256Hex(token);
  const s = await one<SessionRow>(env.DB, `SELECT s.id, s.user_id, s.last_seen_at, s.expires_at, u.role, u.display_name, u.store_id, u.status, u.must_change_password
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id=? AND s.revoked_at IS NULL AND u.store_id=?`, sid, env.STORE_ID);
  // 学生不登录（老师代为兑换），遗留的学生会话一律无效
  if (!s || s.status !== 'ACTIVE' || s.role === 'STUDENT') return null;
  const t = Date.now();
  if (Date.parse(s.expires_at) < t || Date.parse(s.last_seen_at) + IDLE_MS[s.role] < t) return null;
  if (t - Date.parse(s.last_seen_at) > 60_000) await env.DB.prepare('UPDATE sessions SET last_seen_at=? WHERE id=?').bind(now(), sid).run();
  return s;
}

/** 认证：要求有效会话。 */
export function requireAuth(_opts: { allowMustChange?: boolean } = {}): MiddlewareHandler<{ Bindings: Env; Variables: { actor: Actor; requestId: string } }> {
  return async (c, next) => {
    const s = await loadSession(c.env, getRequestToken(c));
    if (!s) throw new ApiError(401, 'UNAUTHENTICATED', '请先登录');
    c.set('actor', { id: s.user_id, role: s.role, displayName: s.display_name, storeId: s.store_id, mustChangePassword: false, sessionId: s.id });
    await next();
  };
}

export function requireRole(...roles: Role[]): MiddlewareHandler<{ Bindings: Env; Variables: { actor: Actor; requestId: string } }> {
  return async (c, next) => {
    if (!roleCanAccess(c.get('actor').role, roles)) throw forbidden();
    await next();
  };
}

/** 模块开关守卫：关闭后拦截非 TECH 访问与写入，TECH 的只读历史查账始终放行 */
export function requireModule(key: ModuleKey, opts: { allowTechRead?: boolean } = { allowTechRead: true }): MiddlewareHandler<{ Bindings: Env; Variables: { actor: Actor; requestId: string } }> {
  const label = MODULE_META.find((m) => m.key === key)?.name ?? key;
  return async (c, next) => {
    const actor = c.get('actor');
    const isRead = c.req.method === 'GET' || c.req.method === 'HEAD';
    if (opts.allowTechRead !== false && actor?.role === 'TECH' && isRead) {
      await next();
      return;
    }
    const settings = await getSettings(c.env.DB);
    if (!settings.modules[key]) {
      throw new ApiError(403, 'MODULE_DISABLED', `「${label}」当前未开启，可在技术控制台的功能开关中启用`);
    }
    await next();
  };
}

export const isAdminRole = (role: Role) => role === 'ADMIN' || role === 'TECH';
export const roleCanAccess = (actorRole: Role, allowed: Role[]) => allowed.includes(actorRole) || (allowed.includes('ADMIN') && actorRole === 'TECH');

/** 老师可见的学生 = 任课班级的学生 */
export const teacherStudentSubquery = `SELECT DISTINCT student.id AS user_id FROM class_members t
  JOIN users teacher ON teacher.id=t.user_id AND teacher.role='TEACHER'
  JOIN classes c ON c.id=t.class_id AND c.store_id=teacher.store_id
  JOIN class_members s ON s.class_id=c.id AND s.member_role='STUDENT'
  JOIN users student ON student.id=s.user_id AND student.role='STUDENT' AND student.store_id=c.store_id
  WHERE t.user_id=? AND t.member_role='TEACHER'`;

export async function teacherStudentIds(db: D1Database, teacherId: string): Promise<Set<string>> {
  const rows = await all<{ user_id: string }>(db, teacherStudentSubquery, teacherId);
  return new Set(rows.map((r) => r.user_id));
}

/** 统一的「能不能看/操作这个学生的数据」 */
export async function assertCanActOnStudent(db: D1Database, actor: Actor, studentId: string) {
  if (isAdminRole(actor.role)) {
    const u = await one(db, "SELECT id FROM users WHERE id=? AND role='STUDENT' AND store_id=?", studentId, actor.storeId);
    if (!u) throw forbidden('找不到这个学生');
    return;
  }
  if (actor.role !== 'TEACHER') throw forbidden();
  if (!(await teacherStudentIds(db, actor.id)).has(studentId)) throw forbidden('只能操作你班上的学生');
}
