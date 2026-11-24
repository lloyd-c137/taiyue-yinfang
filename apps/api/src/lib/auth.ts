import type { MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Role } from '@taiyue/shared';
import { ApiError, Env, Actor, AppCtx, one, all, now, forbidden } from './core';
import { randomToken, sha256Hex } from './crypto';

export const COOKIE = '__Host-ty_sid';
const IDLE_MS: Record<Role, number> = { STUDENT: 7 * 86400_000, TEACHER: 7 * 86400_000, ADMIN: 8 * 3600_000 };
const ABS_MS = 30 * 86400_000;

export async function createSession(c: AppCtx, userId: string, mfaPending: boolean) {
  const token = randomToken(32);
  const sid = await sha256Hex(token);
  const t = now();
  await c.env.DB.prepare('INSERT INTO sessions (id, user_id, mfa_pending, created_at, last_seen_at, expires_at, ip, ua) VALUES (?,?,?,?,?,?,?,?)')
    .bind(sid, userId, mfaPending ? 1 : 0, t, t, new Date(Date.now() + ABS_MS).toISOString(), c.req.header('cf-connecting-ip') ?? null, (c.req.header('user-agent') ?? '').slice(0, 200)).run();
  setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: ABS_MS / 1000 });
  return sid;
}

export async function endSession(c: AppCtx) {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE id=?').bind(now(), await sha256Hex(token)).run();
  deleteCookie(c, COOKIE, { path: '/', secure: true });
}

export const revokeUserSessions = (db: D1Database, userId: string) =>
  db.prepare('UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').bind(now(), userId);

interface SessionRow { id: string; user_id: string; mfa_pending: number; last_seen_at: string; expires_at: string; role: Role; display_name: string; store_id: string; status: string; must_change_password: number }

export async function loadSession(env: Env, token: string | undefined) {
  if (!token) return null;
  const sid = await sha256Hex(token);
  const s = await one<SessionRow>(env.DB, `SELECT s.id, s.user_id, s.mfa_pending, s.last_seen_at, s.expires_at, u.role, u.display_name, u.store_id, u.status, u.must_change_password
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id=? AND s.revoked_at IS NULL`, sid);
  // 学生不登录（老师代为兑换），遗留的学生会话一律无效
  if (!s || s.status !== 'ACTIVE' || s.role === 'STUDENT') return null;
  const t = Date.now();
  if (Date.parse(s.expires_at) < t || Date.parse(s.last_seen_at) + IDLE_MS[s.role] < t) return null;
  if (t - Date.parse(s.last_seen_at) > 60_000) await env.DB.prepare('UPDATE sessions SET last_seen_at=? WHERE id=?').bind(now(), sid).run();
  return s;
}

/** 认证：要求有效会话；完成 MFA；首次登录先改密码（白名单路径除外）。 */
export function requireAuth(opts: { allowMfaPending?: boolean; allowMustChange?: boolean } = {}): MiddlewareHandler<{ Bindings: Env; Variables: { actor: Actor; requestId: string } }> {
  return async (c, next) => {
    const s = await loadSession(c.env, getCookie(c, COOKIE));
    if (!s) throw new ApiError(401, 'UNAUTHENTICATED', '请先登录');
    if (s.mfa_pending && !opts.allowMfaPending) throw new ApiError(401, 'MFA_REQUIRED', '请输入 6 位验证码');
    if (s.must_change_password && !opts.allowMustChange) throw new ApiError(403, 'MUST_CHANGE_PASSWORD', '第一次登录，请先改一个新密码');
    c.set('actor', { id: s.user_id, role: s.role, displayName: s.display_name, storeId: s.store_id, mustChangePassword: !!s.must_change_password, sessionId: s.id });
    await next();
  };
}

export function requireRole(...roles: Role[]): MiddlewareHandler<{ Bindings: Env; Variables: { actor: Actor; requestId: string } }> {
  return async (c, next) => {
    if (!roles.includes(c.get('actor').role)) throw forbidden();
    await next();
  };
}

/** 老师可见的学生 = 任课班级的学生 */
export async function teacherStudentIds(db: D1Database, teacherId: string): Promise<Set<string>> {
  const rows = await all<{ user_id: string }>(db, `SELECT DISTINCT s.user_id FROM class_members t
    JOIN class_members s ON s.class_id = t.class_id AND s.member_role='STUDENT'
    JOIN users teacher ON teacher.id=t.user_id AND teacher.role='TEACHER'
    JOIN users student ON student.id=s.user_id AND student.role='STUDENT' AND student.store_id=teacher.store_id
    JOIN classes c ON c.id=t.class_id AND c.store_id=teacher.store_id
    WHERE t.user_id=? AND t.member_role='TEACHER'`, teacherId);
  return new Set(rows.map((r) => r.user_id));
}

/** 统一的「能不能看/操作这个学生的数据」 */
export async function assertCanActOnStudent(db: D1Database, actor: Actor, studentId: string) {
  if (actor.role === 'ADMIN') {
    const u = await one(db, "SELECT id FROM users WHERE id=? AND role='STUDENT' AND store_id=?", studentId, actor.storeId);
    if (!u) throw forbidden('找不到这个学生');
    return;
  }
  if (actor.role !== 'TEACHER') throw forbidden();
  if (!(await teacherStudentIds(db, actor.id)).has(studentId)) throw forbidden('只能操作你班上的学生');
}
