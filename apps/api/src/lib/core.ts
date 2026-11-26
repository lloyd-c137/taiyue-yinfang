import type { Context } from 'hono';
import type { Role } from '@taiyue/shared';
import { ulid } from './crypto';

export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  HUB: DurableObjectNamespace;
  ASSETS?: Fetcher;
  APP_ENV: string;
  STORE_ID: string;
  DATA_KEY: string;
  SETUP_TOKEN?: string;
}

export interface Actor { id: string; role: Role; displayName: string; storeId: string; mustChangePassword: boolean; sessionId: string }
export type AppCtx = Context<{ Bindings: Env; Variables: { actor: Actor; requestId: string } }>;

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}
export const bad = (msg: string, code = 'BAD_REQUEST', details?: unknown) => new ApiError(400, code, msg, details);
export const forbidden = (msg = '没有权限做这件事') => new ApiError(403, 'FORBIDDEN', msg);
export const notFound = (msg = '找不到') => new ApiError(404, 'NOT_FOUND', msg);
export const conflict = (msg: string, code = 'CONFLICT', details?: unknown) => new ApiError(409, code, msg, details);
export const unprocessable = (msg: string, code = 'UNPROCESSABLE', details?: unknown) => new ApiError(422, code, msg, details);

export const now = () => new Date().toISOString();
export const id = () => ulid();

/** 门店时区的日期 YYYY-MM-DD 与 YYMMDD */
export function storeDate(tz = 'Asia/Shanghai', d = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return { iso: p, short: p.slice(2).replace(/-/g, '') };
}
export function storeTime(tz = 'Asia/Shanghai', d = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

export async function one<T = any>(db: D1Database, sql: string, ...args: unknown[]): Promise<T | null> {
  return (await db.prepare(sql).bind(...args).first<T>()) ?? null;
}
export async function all<T = any>(db: D1Database, sql: string, ...args: unknown[]): Promise<T[]> {
  return (await db.prepare(sql).bind(...args).all<T>()).results ?? [];
}
export const stmt = (db: D1Database, sql: string, ...args: unknown[]) => db.prepare(sql).bind(...args);

/** 把 D1 约束错误翻译成业务错误（CHECK → 积分不足等；UNIQUE → 重复提交）。 */
export function constraintKind(e: unknown): 'check' | 'unique' | null {
  const m = String((e as any)?.message ?? e);
  if (/CHECK constraint failed/i.test(m)) return 'check';
  if (/UNIQUE constraint failed/i.test(m)) return 'unique';
  return null;
}

export const auditStmt = (db: D1Database, actorId: string | null, action: string, entityType: string | null, entityId: string | null, detail?: unknown, ip?: string | null) =>
  stmt(db, 'INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, detail_json, ip, created_at) VALUES (?,?,?,?,?,?,?,?)',
    id(), actorId, action, entityType, entityId, detail === undefined ? null : JSON.stringify(detail), ip ?? null, now());

export const notifyStmt = (db: D1Database, userId: string, type: string, title: string, link?: string) =>
  stmt(db, 'INSERT INTO notifications (id, user_id, type, title, link, created_at) VALUES (?,?,?,?,?,?)', id(), userId, type, title, link ?? null, now());

// ---- settings ----
export const DEFAULT_SETTINGS = {
  /** MANUAL：不连打印机，老师下单后技术员在后台「订单」里看详情、手动打印；AUTO：门店网关直连 P2S 自动下发 */
  printMode: 'MANUAL' as 'MANUAL' | 'AUTO',
  reviewMode: 'THRESHOLD' as 'NONE' | 'ALL' | 'THRESHOLD',
  reviewThresholdPoints: 300,
  teacherDailyGrantLimit: 2000,
  teacherSingleGrantMax: 500,
  pickupLocation: '前台取件柜',
  pickupHours: '周二到周日 9:00–20:00',
  printStartFrom: '09:00',
  printStartTo: '20:00',
  startTimeoutSeconds: 120,
  prepareTimeoutMinutes: 15,
  telemetryFreshSeconds: 15,
  qd18Clearance: 0.3,
  allowBaseOnlyTasks: false,
  /** 超过这么多天没上课（没被登分）就在「今天」提醒 */
  absentAlertDays: 14,
};
export type Settings = typeof DEFAULT_SETTINGS;
export async function getSettings(db: D1Database): Promise<Settings> {
  const rows = await all<{ key: string; value_json: string }>(db, 'SELECT key, value_json FROM settings');
  const s: any = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in s) s[r.key] = JSON.parse(r.value_json);
  return s;
}

/** 时区相对 UTC 的分钟数，给 SQLite date(x, '+480 minutes') 用 */
export function tzOffsetMinutes(tz: string, d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return Math.round((asUtc - Math.floor(d.getTime() / 60000) * 60000) / 60000);
}
export async function storeTz(db: D1Database, storeId: string) {
  return (await one<{ timezone: string }>(db, 'SELECT timezone FROM stores WHERE id=?', storeId))?.timezone ?? 'Asia/Shanghai';
}
