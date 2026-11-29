import type { Context } from 'hono';
import { DEFAULT_MODULES, normalizeModules, type Role, type StoreModules } from '@taiyue/shared';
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
  P2S_ALLOWED_PUBLIC_IPS?: string;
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
export const isGuardFailure = (error: unknown) => /x\s*=\s*1/i.test(String((error as any)?.message ?? error));
export const idempotencyRecordKey = (method: string, path: string, key: string) => `${method.toUpperCase()}:${path}:${key}`;
export function boundedListLimit(raw: string | undefined, fallback = 100, maximum = 200) {
  if (raw == null || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? Math.max(1, Math.min(maximum, parsed)) : fallback;
}

export const now = () => new Date().toISOString();

export function sameOriginRequest(request: Request, appEnv?: string) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    const source = new URL(origin), target = new URL(request.url);
    if (source.origin === target.origin) return true;
    const loopbacks = new Set(['localhost', '127.0.0.1', '::1']);
    return appEnv === 'dev' && source.protocol === target.protocol && loopbacks.has(source.hostname) && loopbacks.has(target.hostname);
  } catch { return false; }
}
export const id = () => ulid();

type DiagnosticLog = {
  level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR'; service: string; event: string; storeId?: string | null;
  requestId?: string | null; actorId?: string | null; method?: string | null;
  path?: string | null; status?: number | null; durationMs?: number | null;
  errorCode?: string | null; message?: string | null; context?: unknown;
};

const SECRET_KEY = /(password|passwd|access.?code|authorization|cookie|token|secret|private.?key|credential)/i;
function redactDiagnostic(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[truncated]';
  if (typeof value === 'string') return value
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1[REDACTED]')
    .replace(/(Basic\s+)[A-Za-z0-9+/=]+/gi, '$1[REDACTED]')
    .replace(/(https?:\/\/)[^/@:\s]+:[^/@\s]+@/gi, '$1[REDACTED]@')
    .replace(/(["']?(?:password|passwd|access[_ -]?code|authorization|cookie|token|secret)["']?\s*[:=]\s*["']?)[^\s,;&"'}]+/gi, '$1[REDACTED]')
    .slice(0, 6000);
  if (Array.isArray(value)) return value.slice(0, 30).map((item) => redactDiagnostic(item, depth + 1));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value as Record<string, unknown>).slice(0, 40).map(([key, item]) => [key, SECRET_KEY.test(key) ? '[REDACTED]' : redactDiagnostic(item, depth + 1)]));
  return value;
}

/** Best-effort searchable diagnostics. Never pass request bodies or credentials here. */
export async function writeDiagnosticLog(db: D1Database, entry: DiagnosticLog) {
  const safe = { ...entry, message: redactDiagnostic(String(entry.message ?? '').slice(0, 6000)) as string, context: redactDiagnostic(entry.context ?? {}) };
  const row = { id: id(), ...safe, contextJson: JSON.stringify(safe.context), createdAt: now() };
  try {
    await db.prepare(`INSERT INTO app_logs
      (id, store_id, level, service, event, request_id, actor_id, method, path, status, duration_ms, error_code, message, context_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(row.id, row.storeId ?? null, row.level, row.service, row.event, row.requestId ?? null, row.actorId ?? null,
        row.method ?? null, row.path ?? null, row.status ?? null, row.durationMs ?? null,
        row.errorCode ?? null, row.message || null, row.contextJson, row.createdAt).run();
  } catch {
    // Keep a safe copy in the platform log if searchable storage is temporarily unavailable.
    console.error(JSON.stringify({ ...row, event: 'diagnostic_storage_failed', context: row.context }));
  }
}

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

/** Versioned, minimal domain fact. Keep free text and sensitive fields out of payloads. */
export const domainEventStmt = (db: D1Database, input: {
  actor: Actor; type: string; entityType: string; entityId: string; payload?: Record<string, unknown>;
  studentId?: string | null; teacherId?: string | null; occurredAt?: string; correlationId?: string; source?: 'API' | 'SYSTEM' | 'IMPORT';
}) => {
  const recordedAt = now();
  return stmt(db, `INSERT INTO domain_events
    (id,type,schema_version,store_id,actor_id,actor_role,entity_type,entity_id,student_id,teacher_id,occurred_at,recorded_at,correlation_id,source,payload_json)
    VALUES(?,?,1,?,?,?,?,?,?,?,?,?,?,?,?)`, id(), input.type, input.actor.storeId, input.actor.id,
    input.actor.role === 'TEACHER' ? 'TEACHER' : 'ADMIN', input.entityType, input.entityId, input.studentId ?? null, input.teacherId ?? null,
    input.occurredAt ?? recordedAt, recordedAt, input.correlationId ?? id(), input.source ?? 'API', JSON.stringify(input.payload ?? {}));
};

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
  /** 到课仍扣课；补课、请假和缺课按门店明确配置。 */
  chargeMakeupLessonCredits: true,
  chargeExcusedLessonCredits: false,
  chargeAbsentLessonCredits: false,
  /** 超过这么多天没上课（没被登分）就在「今天」提醒 */
  absentAlertDays: 14,
  /** TECH 后台可控功能模块开关 */
  modules: { ...DEFAULT_MODULES } as StoreModules,
};
export type Settings = typeof DEFAULT_SETTINGS;
export async function getSettings(db: D1Database): Promise<Settings> {
  const rows = await all<{ key: string; value_json: string }>(db, 'SELECT key, value_json FROM settings');
  const s: any = { ...DEFAULT_SETTINGS, modules: { ...DEFAULT_MODULES } };
  let rawModules: Partial<StoreModules> | undefined;
  for (const r of rows) {
    if (r.key === 'modules') {
      try { rawModules = JSON.parse(r.value_json); } catch { rawModules = undefined; }
    } else if (r.key in s) {
      s[r.key] = JSON.parse(r.value_json);
    }
  }
  s.modules = normalizeModules(rawModules, s.printMode);
  s.printMode = s.modules.autoPrint ? 'AUTO' : 'MANUAL';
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
