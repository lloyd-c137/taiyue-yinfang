import { Hono } from 'hono';
import { z } from 'zod';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { Env, ApiError, all, auditStmt, getSettings, id, now, one, stmt, sameOriginRequest, writeDiagnosticLog } from '../lib/core';
import { b64, randomToken, sha256Hex, verifyPassword, encrypt, hmacHex, unb64 } from '../lib/crypto';
import { hubCall, kick } from '../lib/hub';
import { inspectSliced3MF } from '../lib/p2s-3mf';
import { resolveAmsMapping } from '../lib/p2s-3mf';

type H = { Bindings: Env; Variables: { techOwner: { id: string; login: string; displayName: string; sessionId: string } } };
type TechSessionRow = { id: string; tech_owner_id: string; login: string; display_name: string; last_seen_at: string; expires_at: string; status: string };
const COOKIE = '__Host-ty_tech_sid';
const SESSION_MS = 12 * 60 * 60_000;
const MAX_AGE_MS = 20_000;
const dummySalt = 'A/f7unZ7AUVynp27rxaodg==';
const tableSpec: Record<string, { label: string; columns: string[]; search: string[]; order: string[]; pk: string }> = {
  users: { label: 'users', columns: ['id', 'login', 'display_name', 'role', 'status', 'last_login_at', 'created_at'], search: ['id', 'login', 'display_name', 'role'], order: ['created_at', 'login', 'role'], pk: 'id' },
  print_tasks: { label: 'print_tasks', columns: ['id', 'task_no', 'student_id', 'printer_id', 'status', 'progress', 'points_total', 'created_at', 'started_at', 'finished_at'], search: ['id', 'task_no', 'student_id', 'printer_id', 'status'], order: ['created_at', 'status', 'task_no'], pk: 'id' },
  point_ledger: { label: 'point_ledger', columns: ['id', 'user_id', 'task_id', 'kind', 'amount', 'balance_after', 'held_after', 'reason_text', 'created_at'], search: ['id', 'user_id', 'task_id', 'kind', 'reason_text'], order: ['created_at', 'kind', 'amount'], pk: 'id' },
  printers: { label: 'printers', columns: ['id', 'name', 'model', 'serial', 'lan_ip', 'driver', 'status', 'last_telemetry_at', 'created_at', 'updated_at'], search: ['id', 'name', 'serial', 'model', 'status'], order: ['name', 'status', 'last_telemetry_at'], pk: 'id' },
  task_events: { label: 'task_events', columns: ['id', 'task_id', 'from_status', 'to_status', 'actor_type', 'actor_id', 'note', 'created_at'], search: ['id', 'task_id', 'from_status', 'to_status', 'note'], order: ['created_at', 'to_status'], pk: 'id' },
  audit_logs: { label: 'audit_logs', columns: ['id', 'actor_id', 'action', 'entity_type', 'entity_id', 'created_at'], search: ['id', 'actor_id', 'action', 'entity_type', 'entity_id'], order: ['created_at', 'action'], pk: 'id' },
  sessions: { label: 'sessions', columns: ['user_id', 'created_at', 'last_seen_at', 'expires_at', 'ip', 'ua', 'mfa_pending', 'revoked_at'], search: ['user_id', 'ip', 'ua'], order: ['created_at', 'expires_at'], pk: 'user_id' },
  models: { label: 'models', columns: ['id', 'title', 'category', 'status', 'points', 'license_note', 'created_at', 'updated_at'], search: ['id', 'title', 'category', 'status'], order: ['created_at', 'title', 'status'], pk: 'id' },
  files: { label: 'files', columns: ['key', 'kind', 'content_type', 'size', 'sha256', 'created_at'], search: ['key', 'kind', 'content_type', 'sha256'], order: ['created_at', 'size', 'kind'], pk: 'key' },
};

function jsonError(status: number, code: string, message: string) { return new Response(JSON.stringify({ code, messageKey: `errors.${code}`, message }), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } }); }
function sameOrigin(c: any) { return sameOriginRequest(c.req.raw, c.env.APP_ENV); }

async function currentSession(c: any): Promise<TechSessionRow | null> {
  const token = getCookie(c, COOKIE);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const session = await one<TechSessionRow>(c.env.DB, `SELECT s.id, s.tech_owner_id, s.last_seen_at, s.expires_at,
    o.login, o.display_name, o.status FROM tech_sessions s JOIN tech_owners o ON o.id=s.tech_owner_id
    WHERE s.id=? AND s.revoked_at IS NULL`, await sha256Hex(token));
  if (!session || session.status !== 'ACTIVE' || Date.parse(session.expires_at) <= Date.now()) return null;
  if (Date.now() - Date.parse(session.last_seen_at) > 60_000) await c.env.DB.prepare('UPDATE tech_sessions SET last_seen_at=? WHERE id=?').bind(now(), session.id).run();
  return session;
}

async function requireTech(c: any, next: () => Promise<void>) {
  let session: TechSessionRow | null;
  try { session = await currentSession(c); }
  catch { return c.json({ code: 'AUTH_STORE_UNAVAILABLE', message: '身份验证暂时不可用' }, 503); }
  if (!session) return c.json({ code: 'UNAUTHENTICATED', message: '请先登录技术控制台' }, 401);
  c.set('techOwner', { id: session.tech_owner_id, login: session.login, displayName: session.display_name, sessionId: session.id });
  await next();
}

export const tech = new Hono<H>();
tech.get('/auth/me', async (c) => {
  try {
    const session = await currentSession(c);
    return c.json({ user: session ? { id: session.tech_owner_id, login: session.login, displayName: session.display_name, role: 'TECH_OWNER', preferredLocale: 'zh-CN', expiresAt: session.expires_at } : null });
  } catch { return jsonError(503, 'AUTH_STORE_UNAVAILABLE', '身份验证暂时不可用'); }
});
tech.post('/auth/login', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  let body: any;
  try { body = await c.req.json(); } catch { return jsonError(400, 'BAD_JSON', '登录信息格式不正确'); }
  if (!body || Object.keys(body).some((k) => !['login', 'password'].includes(k)) || typeof body.login !== 'string' || typeof body.password !== 'string' || body.login.length > 64 || body.password.length < 1 || body.password.length > 200) {
    return jsonError(400, 'BAD_CREDENTIALS', '登录信息格式不正确');
  }
  const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
  const windowStart = Date.now() - 60_000;
  let attempts: { request_count: number } | null;
  let owner: any;
  try {
    attempts = await c.env.DB.prepare(`INSERT INTO tech_auth_limits(actor_key, window_started_at, request_count) VALUES (?, ?, 1)
      ON CONFLICT(actor_key) DO UPDATE SET request_count=CASE WHEN tech_auth_limits.window_started_at <= ? THEN 1 ELSE tech_auth_limits.request_count+1 END,
      window_started_at=CASE WHEN tech_auth_limits.window_started_at <= ? THEN excluded.window_started_at ELSE tech_auth_limits.window_started_at END
      RETURNING request_count`).bind(ip, Date.now(), windowStart, windowStart).first();
    if (Number(attempts?.request_count ?? 0) > 60) return jsonError(429, 'RATE_LIMITED', '登录请求过多，请稍后再试');
    owner = await one<any>(c.env.DB, 'SELECT * FROM tech_owners WHERE login=?', body.login.trim());
  } catch { return jsonError(503, 'AUTH_STORE_UNAVAILABLE', '身份验证暂时不可用'); }
  if (owner?.locked_until && Date.parse(owner.locked_until) > Date.now()) return jsonError(429, 'RATE_LIMITED', '登录失败次数过多，请 15 分钟后再试');
  const passwordOk = await verifyPassword(body.password, owner?.password_hash ?? 'invalid', owner?.password_salt ?? dummySalt, owner?.password_iter ?? 210_000).catch(() => false);
  if (!owner || owner.status !== 'ACTIVE' || !passwordOk) {
    if (owner) {
      const failed = Number(owner.failed_logins || 0) + 1;
      try { await c.env.DB.prepare('UPDATE tech_owners SET failed_logins=?, locked_until=?, updated_at=? WHERE id=?').bind(failed >= 5 ? 0 : failed, failed >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : null, now(), owner.id).run(); }
      catch { return jsonError(503, 'AUTH_STORE_UNAVAILABLE', '身份验证暂时不可用'); }
    }
    return jsonError(401, 'BAD_CREDENTIALS', '账号或密码不正确');
  }
  const token = randomToken(32), tokenHash = await sha256Hex(token), timestamp = now();
  const expiresAt = new Date(Date.now() + SESSION_MS).toISOString();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE tech_owners SET failed_logins=0, locked_until=NULL, last_login_at=?, updated_at=? WHERE id=?').bind(timestamp, timestamp, owner.id),
      c.env.DB.prepare('INSERT INTO tech_sessions(id, tech_owner_id, created_at, last_seen_at, expires_at, ip, ua) VALUES (?,?,?,?,?,?,?)').bind(tokenHash, owner.id, timestamp, timestamp, expiresAt, ip, (c.req.header('user-agent') ?? '').slice(0, 200)),
      auditStmt(c.env.DB, `tech:${owner.id}`, 'tech.auth.login', 'tech_owner', owner.id, undefined, ip),
    ]);
  } catch { return jsonError(503, 'AUTH_STORE_UNAVAILABLE', '身份验证暂时不可用'); }
  setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: SESSION_MS / 1000 });
  return c.json({ user: { id: owner.id, login: owner.login, displayName: owner.display_name, role: 'TECH_OWNER', preferredLocale: 'zh-CN', expiresAt } });
});
tech.post('/auth/logout', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const token = getCookie(c, COOKIE);
  try { if (token) await c.env.DB.prepare('UPDATE tech_sessions SET revoked_at=? WHERE id=?').bind(now(), await sha256Hex(token)).run(); }
  catch { return jsonError(503, 'AUTH_STORE_UNAVAILABLE', '无法安全结束会话，请稍后重试'); }
  deleteCookie(c, COOKIE, { path: '/', secure: true, httpOnly: true, sameSite: 'Strict' });
  return c.json({ ok: true });
});
tech.use('*', requireTech);

const ReadyStampSettingsReq = z.object({
  enabled: z.boolean(),
  extraPoints: z.number().int().min(0).max(100_000),
}).refine((settings) => !settings.enabled || settings.extraPoints > 0);

tech.get('/settings/redemption', async (c) => {
  const settings = await getSettings(c.env.DB);
  return c.json({ enabled: settings.readyStampRedeemEnabled, extraPoints: settings.readyStampExtraPoints });
});

tech.put('/settings/redemption', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const body = ReadyStampSettingsReq.parse(await c.req.json());
  const owner = c.get('techOwner');
  await c.env.DB.batch([
    stmt(c.env.DB, 'INSERT INTO settings (key,value_json,updated_by,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_by=excluded.updated_by,updated_at=excluded.updated_at', 'readyStampRedeemEnabled', JSON.stringify(body.enabled), `tech:${owner.id}`, now()),
    stmt(c.env.DB, 'INSERT INTO settings (key,value_json,updated_by,updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_by=excluded.updated_by,updated_at=excluded.updated_at', 'readyStampExtraPoints', JSON.stringify(body.extraPoints), `tech:${owner.id}`, now()),
    auditStmt(c.env.DB, `tech:${owner.id}`, 'settings.ready_stamp_redemption', 'settings', null, body),
  ]);
  return c.json(body);
});

tech.get('/logs', async (c) => {
  const level = c.req.query('level') ?? 'WARN';
  const service = (c.req.query('service') ?? '').slice(0, 40);
  const query = (c.req.query('q') ?? '').trim().slice(0, 120);
  const page = Math.max(1, Math.min(10_000, Number(c.req.query('page') ?? 1) || 1));
  const perPage = Math.max(10, Math.min(100, Number(c.req.query('perPage') ?? 50) || 50));
  if (!['ALL', 'DEBUG', 'INFO', 'WARN', 'ERROR'].includes(level)) return jsonError(400, 'BAD_LOG_FILTER', '日志级别筛选无效');
  const conditions: string[] = [];
  const args: unknown[] = [];
  if (level !== 'ALL') { conditions.push("level IN ('ERROR','WARN')"); if (level === 'ERROR') conditions[0] = "level='ERROR'"; else if (level === 'INFO') conditions[0] = "level IN ('ERROR','WARN','INFO')"; else if (level === 'DEBUG') conditions[0] = '1=1'; }
  if (service) { conditions.push('service=?'); args.push(service); }
  if (query) {
    const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
    conditions.push("(event LIKE ? ESCAPE '\\' OR path LIKE ? ESCAPE '\\' OR request_id LIKE ? ESCAPE '\\' OR error_code LIKE ? ESCAPE '\\' OR message LIKE ? ESCAPE '\\' OR context_json LIKE ? ESCAPE '\\')");
    args.push(pattern, pattern, pattern, pattern, pattern, pattern);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [total, rows] = await Promise.all([
    one<{ total: number }>(c.env.DB, `SELECT COUNT(*) AS total FROM app_logs ${where}`, ...args),
    all<any>(c.env.DB, `SELECT id,level,service,event,request_id AS requestId,actor_id AS actorId,method,path,status,duration_ms AS durationMs,error_code AS errorCode,message,context_json AS contextJson,created_at AS createdAt FROM app_logs ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`, ...args, perPage, (page - 1) * perPage),
  ]);
  return c.json({ rows: rows.map((row) => { let context = {}; try { context = JSON.parse(row.contextJson || '{}'); } catch { context = {}; } return { ...row, context }; }), total: Number(total?.total ?? 0), page, perPage });
});

tech.post('/logs/client', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  let body: any;
  try { body = await c.req.json(); } catch { return jsonError(400, 'BAD_JSON', '日志格式不正确'); }
  if (!body || !['error', 'rejection'].includes(body.kind) || typeof body.message !== 'string' || body.message.length > 1500 || typeof body.stack !== 'string' || body.stack.length > 5000 || typeof body.source !== 'string' || body.source.length > 240) return jsonError(400, 'BAD_CLIENT_LOG', '客户端日志格式不正确');
  const actor = c.get('techOwner');
  const recent = await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM app_logs WHERE actor_id=? AND event LIKE 'client.%' AND created_at >= ?", actor.id, new Date(Date.now() - 5 * 60_000).toISOString());
  if (Number(recent?.n ?? 0) >= 30) return c.json({ ok: false, code: 'RATE_LIMITED' }, 429);
  await writeDiagnosticLog(c.env.DB, { level: 'ERROR', service: 'web', event: `client.unhandled_${body.kind}`, actorId: `tech:${actor.id}`, message: body.message, context: { stack: body.stack, source: body.source, line: Number.isInteger(body.line) ? body.line : null, column: Number.isInteger(body.column) ? body.column : null } });
  return c.json({ ok: true });
});

async function sealGatewayCredential(publicKeyB64Url: string, bundle: unknown) {
  if (!/^[A-Za-z0-9_-]{300,1000}$/.test(publicKeyB64Url)) throw new ApiError(400, 'CONNECTOR_KEY_INVALID', '本机 Connector 密钥无效');
  const standard = publicKeyB64Url.replace(/-/g, '+').replace(/_/g, '/');
  const spki = unb64(standard + '='.repeat((4 - standard.length % 4) % 4));
  const key = await crypto.subtle.importKey('spki', spki, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const sealed = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, key, new TextEncoder().encode(JSON.stringify(bundle)));
  return b64(sealed);
}

tech.get('/overview', async (c) => {
  const db = c.env.DB, started = performance.now(), timestamp = now();
  const period = ['24h', '7d', '30d'].includes(c.req.query('period') ?? '') ? c.req.query('period')! : '24h';
  const windowMs = period === '7d' ? 7 * 24 * 3600_000 : period === '30d' ? 30 * 24 * 3600_000 : 24 * 3600_000;
  const since = new Date(Date.now() - windowMs).toISOString();
  await db.prepare('SELECT 1 AS ok').first();
  const d1LatencyMs = Math.max(0, Math.round(performance.now() - started));
  const [printers, users, jobs, queue, events, failures, glance] = await Promise.all([
    one<{ total: number; online: number }>(db, `SELECT COUNT(*) AS total, SUM(CASE WHEN p.driver='LAN' AND p.last_telemetry_at >= ? AND EXISTS
      (SELECT 1 FROM gateways g WHERE g.store_id=p.store_id AND g.revoked_at IS NULL AND g.last_seen_at >= ?) THEN 1 ELSE 0 END) AS online
      FROM printers p WHERE p.maintenance=0 AND p.status <> 'OFFLINE'`, new Date(Date.now() - MAX_AGE_MS).toISOString(), new Date(Date.now() - 30_000).toISOString()),
    one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM users'),
    one<{ n: number; completed: number }>(db, "SELECT SUM(status IN ('STARTING','PRINTING','PAUSED')) AS n, SUM(status='COMPLETED') AS completed FROM print_tasks"),
    one<{ n: number; failed: number }>(db, "SELECT SUM(status IN ('PENDING','SENT','ACKED')) AS n, SUM(status='FAILED') AS failed FROM gateway_commands"),
    all<any>(db, `SELECT strftime('%Y-%m-%dT%H:00:00Z', started_at) AS hour, COUNT(*) AS jobs
      FROM print_tasks WHERE started_at >= ? GROUP BY hour ORDER BY hour`, since),
    all<any>(db, `SELECT 'task' AS source, e.to_status AS type, t.task_no AS resource, COALESCE(e.note, e.to_status) AS message, e.created_at AS time
      FROM task_events e JOIN print_tasks t ON t.id=e.task_id WHERE e.to_status='EXCEPTION'
      UNION ALL SELECT 'gateway', 'FAILED', COALESCE(p.name, g.type), COALESCE(g.error, 'Gateway command failed'), COALESCE(g.acked_at,g.created_at)
      FROM gateway_commands g LEFT JOIN printers p ON p.id=g.printer_id WHERE g.status='FAILED'
      ORDER BY time DESC LIMIT 3`),
    one<any>(db, `SELECT (SELECT COUNT(*) FROM printers) AS printers, (SELECT COUNT(*) FROM print_tasks) AS tasks,
      (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM files) AS files`),
  ]);
  const onlineGateways = (await all<any>(db, 'SELECT last_seen_at FROM gateways WHERE revoked_at IS NULL')).filter((g) => Date.now() - Date.parse(g.last_seen_at || '') < 30_000).length;
  const printingTime = await all<any>(db, `SELECT strftime('%Y-%m-%dT%H:00:00Z', finished_at) AS hour,
    SUM(CAST(strftime('%s', finished_at) AS INTEGER) - CAST(strftime('%s', started_at) AS INTEGER)) AS seconds
    FROM print_tasks WHERE finished_at >= ? AND started_at IS NOT NULL GROUP BY hour ORDER BY hour`, since);
  const recentEvents = await all<any>(db, `SELECT 'task' AS source, e.created_at AS time, COALESCE(e.to_status,'EVENT') AS type,
    t.task_no AS resource, COALESCE(e.note,e.to_status,'Task event') AS message
    FROM task_events e JOIN print_tasks t ON t.id=e.task_id
    UNION ALL SELECT 'audit', created_at, action, COALESCE(entity_type || ':' || entity_id, 'platform'), action
    FROM audit_logs ORDER BY time DESC LIMIT 5`);
  const traces = events.map((row) => ({ ...row, count: Number(row.events ?? 0), jobs: Number(row.jobs ?? 0) }));
  return c.json({
    generatedAt: timestamp,
    metrics: [
      { id: 'api', label: 'API Health', state: 'Healthy', value: 'Healthy', detail: 'This request completed', series: [] },
      { id: 'gateway', label: 'Gateway', state: onlineGateways ? 'Online' : 'Offline', value: onlineGateways ? `${onlineGateways} Online` : 'Offline', detail: 'Heartbeat within 30 seconds', series: [] },
      { id: 'printers', label: 'Printers', state: printers?.online ? 'Online' : 'Offline', value: `${printers?.online ?? 0} / ${printers?.total ?? 0}`, detail: 'Fresh telemetry within 20 seconds', series: [] },
      { id: 'jobs', label: 'Active Jobs', state: (jobs?.n ?? 0) ? 'Active' : 'Idle', value: Number(jobs?.n ?? 0), detail: `${Number(jobs?.completed ?? 0)} completed`, series: traces.map((x) => x.jobs) },
      { id: 'd1', label: 'D1 Database', state: 'Healthy', value: `${d1LatencyMs} ms`, detail: 'SELECT 1 round trip', series: [] },
      { id: 'queue', label: 'Queue Health', state: (queue?.failed ?? 0) ? 'Warning' : 'Healthy', value: Number(queue?.n ?? 0), detail: `${Number(queue?.failed ?? 0)} failed commands`, series: [] },
    ],
    activity: { jobs: traces.map((row) => ({ hour: row.hour, value: row.jobs })), printingSeconds: printingTime.map((row) => ({ hour: row.hour, value: Number(row.seconds ?? 0) })), requests: null, queueSize: null },
    period,
    incidents: failures,
    events: recentEvents,
    glance: { printers: glance?.printers ?? 0, tasks: glance?.tasks ?? 0, users: glance?.users ?? 0, files: glance?.files ?? 0, d1Storage: null, regions: null },
  });
});

tech.get('/trace/:taskId', async (c) => {
  const key = c.req.param('taskId').slice(0, 80);
  const task = await one<any>(c.env.DB, `SELECT id, task_no, status, points_total, created_at, started_at, finished_at, picked_up_at, progress, remaining_min, failure_code, failure_detail
    FROM print_tasks WHERE id=? OR task_no=?`, key, key);
  if (!task) return c.json({ task: null });
  const [events, held] = await Promise.all([
    all<any>(c.env.DB, 'SELECT from_status, to_status, note, created_at FROM task_events WHERE task_id=? ORDER BY created_at', task.id),
    one<any>(c.env.DB, "SELECT created_at FROM point_ledger WHERE task_id=? AND kind='HOLD' ORDER BY created_at LIMIT 1", task.id),
  ]);
  const generated = events.find((e) => e.to_status === 'MODEL_GENERATED');
  const sliced = events.find((e) => e.to_status === 'SLICED');
  const uploaded = events.find((e) => e.to_status === 'READY');
  const steps = [
    { label: 'Order Created', time: task.created_at, done: !!task.created_at },
    { label: 'Points Held', time: held?.created_at ?? null, done: !!held },
    { label: 'Model Generated', time: generated?.created_at ?? null, done: !!generated },
    { label: 'Sliced', time: sliced?.created_at ?? null, done: !!sliced },
    { label: 'Uploaded', time: uploaded?.created_at ?? null, done: !!uploaded },
    { label: 'Started', time: task.started_at, done: !!task.started_at },
    { label: 'Completed', time: task.finished_at, done: !!task.finished_at },
    { label: 'Picked Up', time: task.picked_up_at, done: !!task.picked_up_at },
  ];
  return c.json({ task, steps, events, failure: task.failure_code ? { code: task.failure_code, detail: task.failure_detail } : null });
});

function printerView(row: any, gateway: boolean) {
  const telemetry = row.telemetry_json ? JSON.parse(row.telemetry_json) : {};
  const age = row.last_telemetry_at ? Date.now() - Date.parse(row.last_telemetry_at) : Infinity;
  const fresh = age <= MAX_AGE_MS;
  return {
    id: row.id, name: row.name, model: row.model, serial: row.serial, lanIp: row.lan_ip, driver: row.driver,
    status: row.driver === 'LAN' ? (fresh && gateway && row.status !== 'OFFLINE' ? row.status : 'OFFLINE') : 'SIMULATED', connection: row.driver === 'LAN' && fresh && gateway && row.status !== 'OFFLINE' ? 'ONLINE' : 'OFFLINE', stale: !fresh,
    lastTelemetryAt: row.last_telemetry_at, gatewayOnline: gateway, taskOccupied: !!row.current_task_id,
    gatewayId: row.gateway_id, connectionStatus: row.connection_status ?? 'NOT_TESTED', activationLevel: row.activation_level ?? 'UNVERIFIED',
    lastConnectionTestAt: row.last_connection_test_at, lastConnectionError: row.last_connection_error,
    telemetry: fresh && gateway && row.status !== 'OFFLINE' ? { deviceState: telemetry.gcodeState ?? null, jobName: telemetry.jobName ?? null, gcodeFile: telemetry.gcodeFile ?? null,
      progress: telemetry.progress ?? null, layer: telemetry.layer ?? null, totalLayers: telemetry.totalLayers ?? null,
      currentStage: telemetry.currentStage ?? null, nozzle: telemetry.nozzle ?? null, nozzleTarget: telemetry.nozzleTarget ?? null,
      bed: telemetry.bed ?? null, bedTarget: telemetry.bedTarget ?? null, chamberTemperature: telemetry.chamberTemperature ?? null,
      remainingMin: telemetry.remainingMin ?? null, firmware: telemetry.firmware ?? null, speedLevel: telemetry.speedLevel ?? null,
      speedMultiplier: telemetry.speedMultiplier ?? null, partFanSpeed: telemetry.partFanSpeed ?? null,
      auxiliaryFanSpeed: telemetry.auxiliaryFanSpeed ?? null, chamberFanSpeed: telemetry.chamberFanSpeed ?? null,
      airduct: telemetry.airduct ?? null, chamberLight: telemetry.chamberLight ?? null,
      ams: Array.isArray(telemetry.ams) && telemetry.ams.length ? telemetry.ams : null,
      amsDevices: Array.isArray(telemetry.amsDevices) ? telemetry.amsDevices : [], externalSpool: telemetry.externalSpool ?? null,
      wifiSignal: telemetry.wifiSignal ?? null, cameraAvailable: telemetry.cameraAvailable === true, functions: telemetry.functions ?? null,
      sdcard: telemetry.sdcard ?? null, fieldMeta: telemetry.fieldMeta ?? {}, source: telemetry.source ?? null,
      connectionDiagnostics: telemetry.connectionDiagnostics ?? null, hms: telemetry.hms ?? [] } : null,
  };
}

function validP2SIp(ip: unknown, allowedPublic: string | undefined): ip is string {
  if (typeof ip !== 'string') return false;
  const a = ip.split('.').map(Number);
  if (a.length !== 4 || a.some((n, i) => !/^\d{1,3}$/.test(ip.split('.')[i]) || n < 0 || n > 255)) return false;
  return (allowedPublic ?? '').split(',').map((x) => x.trim()).includes(ip);
}
async function assignedGatewayOnline(db: D1Database, gatewayId: string | null | undefined) {
  if (!gatewayId) return false;
  const gateway = await one<{ last_seen_at: string | null }>(db, 'SELECT last_seen_at FROM gateways WHERE id=? AND revoked_at IS NULL', gatewayId);
  return !!gateway?.last_seen_at && Date.now() - Date.parse(gateway.last_seen_at) < 30_000;
}
const gatewayReloadStmt = (db: D1Database, printerId: string) => {
  const commandId = id();
  return stmt(db, "INSERT OR IGNORE INTO gateway_commands(id,type,payload_json,dedupe_key,created_at) VALUES(?,'config.reload','{}',?,?)",
    commandId, `printer-config:${printerId}:${commandId}`, now());
};

tech.get('/gateways', async (c) => {
  const items = await all<any>(c.env.DB, "SELECT id,name,store_id,version,last_seen_at FROM gateways WHERE store_id=? AND revoked_at IS NULL ORDER BY created_at", c.env.STORE_ID);
  return c.json({ items: items.map((item) => ({ ...item, nodeCompatible: String(item.version ?? '').startsWith('node-p2s-connector/'), online: !!item.last_seen_at && Date.now() - Date.parse(item.last_seen_at) < 30_000 })) });
});

tech.post('/devices/connect', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const b = await c.req.json<any>().catch(() => null);
  const fields = ['lanIp', 'serial', 'connectorId', 'connectorChallenge', 'connectorPublicKey'];
  const allowedFields = [...fields, 'printerId', 'accessCode'];
  if (!b || Object.keys(b).some((key) => !allowedFields.includes(key)) || fields.some((key) => typeof b[key] !== 'string') ||
      !/^[A-Za-z0-9]{10,32}$/.test(b.serial) || !validP2SIp(b.lanIp, c.env.P2S_ALLOWED_PUBLIC_IPS) ||
      !/^[0-9a-f-]{36}$/i.test(b.connectorId) || !/^[A-Za-z0-9_-]{32,64}$/.test(b.connectorChallenge)) {
    return jsonError(400, 'INVALID_PRINTER_CONFIG', 'P2S 地址、序列号或访问码格式不正确；目标 IP 必须在服务端允许列表中');
  }
  if (b.accessCode !== undefined && (typeof b.accessCode !== 'string' || b.accessCode.length < 1 || b.accessCode.length > 64)) {
    return jsonError(400, 'INVALID_CREDENTIAL', '访问码格式不正确');
  }
  if (b.printerId !== undefined && (typeof b.printerId !== 'string' || b.printerId.length > 80)) {
    return jsonError(400, 'INVALID_PRINTER_CONFIG', 'P2S 配置格式不正确');
  }
  const owner = c.get('techOwner'), timestamp = now();
  const existing = b.printerId
    ? await one<any>(c.env.DB, 'SELECT p.id,p.serial,p.access_code_enc,g.connector_id FROM printers p LEFT JOIN gateways g ON g.id=p.gateway_id WHERE p.id=? AND p.store_id=?', b.printerId, c.env.STORE_ID)
    : await one<any>(c.env.DB, 'SELECT p.id,p.serial,p.access_code_enc,g.connector_id FROM printers p LEFT JOIN gateways g ON g.id=p.gateway_id WHERE p.serial=? AND p.store_id=?', b.serial.trim(), c.env.STORE_ID);
  if (b.printerId && (!existing || existing.serial !== b.serial.trim())) return jsonError(404, 'PRINTER_NOT_FOUND', '待连接设备不存在或序列号已变化');
  if (existing && existing.connector_id !== b.connectorId) return jsonError(409, 'PRINTER_EXISTS', '该序列号已关联到其他网关');
  if (b.accessCode === undefined && !existing?.access_code_enc) return jsonError(400, 'ACCESS_CODE_REQUIRED', '首次连接请输入 P2S LAN 访问码');
  const printerId = existing?.id ?? id();
  const duplicate = await one<any>(c.env.DB, 'SELECT id FROM printers WHERE serial=? AND id<>?', b.serial.trim(), printerId);
  if (duplicate) return jsonError(409, 'PRINTER_EXISTS', '该序列号已登记');
  const gatewayId = await one<{ id: string }>(c.env.DB, 'SELECT id FROM gateways WHERE store_id=? AND connector_id=? AND revoked_at IS NULL LIMIT 1', c.env.STORE_ID, b.connectorId).then((x) => x?.id ?? id());
  const token = `tyg_${randomToken(32)}`;
  const signKey = await hmacHex(token, 'taiyue-cmd');
  const [accessCodeEnc, signKeyEnc, credentialEnvelope] = await Promise.all([
    b.accessCode === undefined ? Promise.resolve(existing.access_code_enc) : encrypt(c.env.DATA_KEY, b.accessCode), encrypt(c.env.DATA_KEY, signKey),
    sealGatewayCredential(b.connectorPublicKey, { challenge: b.connectorChallenge, gatewayId, token }),
  ]);
  const isNewGateway = !(await one(c.env.DB, 'SELECT id FROM gateways WHERE id=?', gatewayId));
  const generatedName = `P2S-${b.serial.trim().slice(-6)}`;
  await c.env.DB.batch([
    isNewGateway
      ? c.env.DB.prepare('INSERT INTO gateways(id,store_id,name,token_hash,sign_key_enc,connector_id,created_at) VALUES(?,?,?,?,?,?,?)').bind(gatewayId, c.env.STORE_ID, 'Local Node P2S Connector', await sha256Hex(token), signKeyEnc, b.connectorId, timestamp)
      : c.env.DB.prepare('UPDATE gateways SET token_hash=?,sign_key_enc=?,last_seen_at=NULL WHERE id=? AND store_id=? AND connector_id=? AND revoked_at IS NULL').bind(await sha256Hex(token), signKeyEnc, gatewayId, c.env.STORE_ID, b.connectorId),
    existing
      ? c.env.DB.prepare(`UPDATE printers SET name=?,model='Bambu Lab P2S',serial=?,lan_ip=?,access_code_enc=?,driver='LAN',status='OFFLINE',gateway_id=?,connection_status='NOT_TESTED',activation_level='UNVERIFIED',updated_at=? WHERE id=? AND store_id=?`)
        .bind(generatedName, b.serial.trim(), b.lanIp, accessCodeEnc, gatewayId, timestamp, printerId, c.env.STORE_ID)
      : c.env.DB.prepare(`INSERT INTO printers(id,store_id,name,model,serial,lan_ip,access_code_enc,driver,status,gateway_id,connection_status,activation_level,created_at,updated_at)
        VALUES(?,?,?,'Bambu Lab P2S',?,?,?,'LAN','OFFLINE',?,'NOT_TESTED','UNVERIFIED',?,?)`)
        .bind(printerId, c.env.STORE_ID, generatedName, b.serial.trim(), b.lanIp, accessCodeEnc, gatewayId, timestamp, timestamp),
    auditStmt(c.env.DB, `tech:${owner.id}`, existing ? 'printer.connection.bootstrap_renewed' : 'printer.config.created', 'printer', printerId, { model: 'Bambu Lab P2S', serial: b.serial.trim(), gatewayId }),
    auditStmt(c.env.DB, `tech:${owner.id}`, 'gateway.local_bootstrap', 'gateway', gatewayId, { connectorId: b.connectorId }),
  ]);
  return c.json({ printerId, gatewayId, generatedName, credentialEnvelope }, 201);
});

tech.post('/devices', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const b = await c.req.json<any>().catch(() => null);
  const fields = ['name', 'model', 'gatewayId', 'lanIp', 'serial', 'accessCode'];
  if (!b || Object.keys(b).some((key) => !fields.includes(key)) || fields.some((key) => typeof b[key] !== 'string') ||
      !b.name.trim() || b.name.length > 80 || b.model !== 'Bambu Lab P2S' || !/^[A-Za-z0-9]{10,32}$/.test(b.serial) ||
      !validP2SIp(b.lanIp, c.env.P2S_ALLOWED_PUBLIC_IPS) || b.accessCode.length < 1 || b.accessCode.length > 64) {
    return jsonError(400, 'INVALID_PRINTER_CONFIG', '仅支持有效的 Bambu Lab P2S 配置；非私有 IP 必须由服务端显式加入允许列表');
  }
  const key = c.req.header('idempotency-key') ?? '';
  if (!/^[0-9A-Za-z_-]{16,80}$/.test(key)) return jsonError(400, 'IDEMPOTENCY_REQUIRED', '缺少有效的请求去重键');
  const gateway = await one<any>(c.env.DB, "SELECT id FROM gateways WHERE id=? AND store_id=? AND revoked_at IS NULL", b.gatewayId, c.env.STORE_ID);
  if (!gateway) return jsonError(400, 'GATEWAY_NOT_FOUND', '请选择当前门店的有效 Gateway');
  const saved = await one<any>(c.env.DB, 'SELECT body,status FROM idempotency WHERE user_id=? AND key=?', `tech:${c.get('techOwner').id}`, key);
  if (saved) return new Response(saved.body, { status: saved.status, headers: { 'content-type': 'application/json' } });
  const prior = await one<any>(c.env.DB, 'SELECT id FROM printers WHERE serial=?', b.serial.trim());
  if (prior) return jsonError(409, 'PRINTER_EXISTS', '该序列号已登记，请在设备详情中修改配置');
  const printerId = id(), timestamp = now();
  const encrypted = await encrypt(c.env.DATA_KEY, b.accessCode);
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO printers(id,store_id,name,model,serial,lan_ip,access_code_enc,driver,status,gateway_id,connection_status,activation_level,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,'LAN','OFFLINE',?,'NOT_TESTED','UNVERIFIED',?,?)`).bind(printerId, c.env.STORE_ID, b.name.trim(), b.model, b.serial.trim(), b.lanIp, encrypted, gateway.id, timestamp, timestamp),
      auditStmt(c.env.DB, `tech:${c.get('techOwner').id}`, 'printer.config.created', 'printer', printerId, { model: b.model, serial: b.serial.trim(), gatewayId: gateway.id }),
      gatewayReloadStmt(c.env.DB, printerId),
      c.env.DB.prepare('INSERT INTO idempotency(user_id,key,status,body,created_at) VALUES(?,?,?,?,?)').bind(`tech:${c.get('techOwner').id}`, key, 201, JSON.stringify({ id: printerId, connectionStatus: 'NOT_TESTED', activationLevel: 'UNVERIFIED' }), timestamp),
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String((e as any)?.message))) return jsonError(409, 'PRINTER_EXISTS', '该序列号已登记');
    throw e;
  }
  c.executionCtx.waitUntil(kick(c.env, c.env.STORE_ID));
  return c.json({ id: printerId, connectionStatus: 'NOT_TESTED', activationLevel: 'UNVERIFIED' }, 201);
});

tech.patch('/devices/:id', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const b = await c.req.json<any>().catch(() => null), id_ = c.req.param('id');
  const fields = ['name', 'lanIp', 'serial', 'gatewayId'];
  if (!b || Object.keys(b).length === 0 || Object.keys(b).some((key) => !fields.includes(key))) return jsonError(400, 'INVALID_PRINTER_CONFIG', '设备配置格式不正确');
  const row = await one<any>(c.env.DB, 'SELECT * FROM printers WHERE id=? AND store_id=?', id_, c.env.STORE_ID);
  if (!row) return jsonError(404, 'NOT_FOUND', '找不到这台打印机');
  const name = b.name ?? row.name, ip = b.lanIp ?? row.lan_ip, serial = b.serial ?? row.serial, gatewayId = b.gatewayId ?? row.gateway_id;
  if (typeof name !== 'string' || !name.trim() || name.length > 80 || !/^[A-Za-z0-9]{10,32}$/.test(serial) || !validP2SIp(ip, c.env.P2S_ALLOWED_PUBLIC_IPS)) return jsonError(400, 'INVALID_PRINTER_CONFIG', '设备名称、序列号或 IP 不合法');
  const gateway = await one<any>(c.env.DB, "SELECT id FROM gateways WHERE id=? AND store_id=? AND revoked_at IS NULL", gatewayId, c.env.STORE_ID);
  if (!gateway) return jsonError(400, 'GATEWAY_NOT_FOUND', '请选择当前门店的有效 Gateway');
  const identityChanged = ip !== row.lan_ip || serial !== row.serial || gatewayId !== row.gateway_id;
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE printers SET name=?,lan_ip=?,serial=?,gateway_id=?,
      connection_status=CASE WHEN ? THEN 'NOT_TESTED' ELSE connection_status END,
      activation_level=CASE WHEN ? THEN 'UNVERIFIED' ELSE activation_level END,
      last_connection_test_at=CASE WHEN ? THEN NULL ELSE last_connection_test_at END,
      last_connection_error=CASE WHEN ? THEN NULL ELSE last_connection_error END,updated_at=? WHERE id=?`)
      .bind(name.trim(), ip, serial, gatewayId, identityChanged ? 1 : 0, identityChanged ? 1 : 0, identityChanged ? 1 : 0, identityChanged ? 1 : 0, now(), id_),
    auditStmt(c.env.DB, `tech:${c.get('techOwner').id}`, 'printer.config.updated', 'printer', id_, { identityChanged }),
    ...(identityChanged ? [gatewayReloadStmt(c.env.DB, id_)] : []),
  ]);
  if (identityChanged) c.executionCtx.waitUntil(kick(c.env, c.env.STORE_ID));
  return c.json({ id: id_, identityRevalidationRequired: identityChanged });
});

tech.put('/devices/:id/credentials', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const b = await c.req.json<any>().catch(() => null), id_ = c.req.param('id');
  if (!b || Object.keys(b).length !== 1 || typeof b.accessCode !== 'string' || b.accessCode.length < 1 || b.accessCode.length > 64) return jsonError(400, 'INVALID_CREDENTIAL', '访问码格式不正确');
  const row = await one<any>(c.env.DB, 'SELECT id FROM printers WHERE id=? AND store_id=?', id_, c.env.STORE_ID);
  if (!row) return jsonError(404, 'NOT_FOUND', '找不到这台打印机');
  const encrypted = await encrypt(c.env.DATA_KEY, b.accessCode);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE printers SET access_code_enc=?,connection_status='NOT_TESTED',activation_level='UNVERIFIED',last_connection_test_at=NULL,last_connection_error=NULL,updated_at=? WHERE id=?").bind(encrypted, now(), id_),
    auditStmt(c.env.DB, `tech:${c.get('techOwner').id}`, 'printer.credentials.replaced', 'printer', id_),
    gatewayReloadStmt(c.env.DB, id_),
  ]);
  c.executionCtx.waitUntil(kick(c.env, c.env.STORE_ID));
  return c.json({ id: id_, credentialStored: true, requiresConnectionTest: true });
});

tech.post('/devices/:id/test-connection', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const id_ = c.req.param('id'), key = c.req.header('idempotency-key') ?? '';
  if (!/^[0-9A-Za-z_-]{16,80}$/.test(key)) return jsonError(400, 'IDEMPOTENCY_REQUIRED', '缺少有效的请求去重键');
  const row = await one<any>(c.env.DB, 'SELECT id,store_id,gateway_id,driver,access_code_enc FROM printers WHERE id=? AND store_id=?', id_, c.env.STORE_ID);
  if (!row) return jsonError(404, 'NOT_FOUND', '找不到这台打印机');
  if (row.driver !== 'LAN' || !row.access_code_enc || !row.gateway_id) return jsonError(409, 'PRINTER_NOT_CONFIGURED', '请先保存 P2S 凭据并分配 Gateway');
  const online = await assignedGatewayOnline(c.env.DB, row.gateway_id);
  if (!online) return jsonError(409, 'GATEWAY_OFFLINE', '分配的 Gateway 当前离线');
  const dedupe = `printer-probe:${c.get('techOwner').id}:${key}`;
  const existing = await one<any>(c.env.DB, 'SELECT id,status FROM gateway_commands WHERE dedupe_key=?', dedupe);
  if (existing) return c.json({ id: existing.id, status: existing.status, duplicate: true });
  const testId = id(), timestamp = now(), expires = new Date(Date.now() + 60_000).toISOString();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO printer_connection_tests(id,printer_id,gateway_id,status,requested_by,started_at,expires_at) VALUES(?,?,?,'QUEUED',?,?,?)`).bind(testId, row.id, row.gateway_id, c.get('techOwner').id, timestamp, expires),
      c.env.DB.prepare("INSERT INTO gateway_commands(id,type,payload_json,printer_id,dedupe_key,created_at) VALUES(?,'printer.probe',?,?,?,?)").bind(testId, JSON.stringify({ testId, printerId: row.id }), row.id, dedupe, timestamp),
      auditStmt(c.env.DB, `tech:${c.get('techOwner').id}`, 'printer.connection_test.requested', 'printer', row.id, { testId }),
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String((e as any)?.message))) return jsonError(409, 'CONNECTION_TEST_ACTIVE', '该设备已有连接测试正在执行');
    throw e;
  }
  c.executionCtx.waitUntil(kick(c.env, row.store_id));
  return c.json({ id: testId, status: 'QUEUED', expiresAt: expires }, 202);
});

tech.get('/connection-tests/:testId', async (c) => {
  const test = await one<any>(c.env.DB, `SELECT t.* FROM printer_connection_tests t JOIN printers p ON p.id=t.printer_id
    WHERE t.id=? AND p.store_id=?`, c.req.param('testId'), c.env.STORE_ID);
  if (!test) return jsonError(404, 'NOT_FOUND', '找不到连接测试记录');
  if (['QUEUED', 'RUNNING'].includes(test.status) && Date.parse(test.expires_at) <= Date.now()) {
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE printer_connection_tests SET status='TIMEOUT',completed_at=?,error_code='P2S_TELEMETRY_TIMEOUT' WHERE id=? AND status IN ('QUEUED','RUNNING')").bind(now(), test.id),
      c.env.DB.prepare("UPDATE gateway_commands SET status='EXPIRED',error='P2S_TELEMETRY_TIMEOUT' WHERE id=? AND type='printer.probe' AND status='PENDING'").bind(test.id),
      c.env.DB.prepare("UPDATE printers SET connection_status='FAILED',last_connection_error='P2S_TELEMETRY_TIMEOUT' WHERE id=? AND connection_status='NOT_TESTED'").bind(test.printer_id),
    ]);
    test.status = 'TIMEOUT'; test.error_code = 'P2S_TELEMETRY_TIMEOUT';
  }
  return c.json(test);
});

tech.get('/devices/:id/telemetry', async (c) => {
  const row = await one<any>(c.env.DB, 'SELECT * FROM printers WHERE id=? AND store_id=?', c.req.param('id'), c.env.STORE_ID);
  if (!row) return jsonError(404, 'NOT_FOUND', '找不到这台打印机');
  const gateway = await assignedGatewayOnline(c.env.DB, row.gateway_id), device = printerView(row, gateway);
  return c.json({ printerId: row.id, online: device.connection === 'ONLINE', stale: device.stale, lastSeenAt: row.last_telemetry_at,
    telemetry: device.telemetry ?? { deviceState: null, progress: null, nozzle: null, bed: null, remainingMin: null, firmware: null, chamberLight: null } });
});

tech.post('/devices/:id/activate', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const row = await one<any>(c.env.DB, 'SELECT * FROM printers WHERE id=? AND store_id=?', c.req.param('id'), c.env.STORE_ID);
  if (!row) return jsonError(404, 'NOT_FOUND', '找不到这台打印机');
  const test = await one<any>(c.env.DB, `SELECT * FROM printer_connection_tests WHERE printer_id=? AND status='PASS' ORDER BY completed_at DESC LIMIT 1`, row.id);
  const required = test && Date.now() - Date.parse(test.completed_at ?? '') <= 60_000 &&
    ['network_result','tls_result','identity_result','mqtt_auth_result','subscribe_result','telemetry_result'].every((key) => test[key] === 'PASS');
  const live = row.status !== 'OFFLINE' && await assignedGatewayOnline(c.env.DB, row.gateway_id) && !!row.last_telemetry_at && Date.now() - Date.parse(row.last_telemetry_at) <= MAX_AGE_MS;
  if (!required || !live || test.gateway_id !== row.gateway_id) return jsonError(409, 'P2S_NOT_CONNECTED', '需要当前 Gateway 分配下的最新真实连接测试与新鲜遥测');
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE printers SET activation_level='CONNECTED',connection_status='CONNECTED',updated_at=? WHERE id=?").bind(now(), row.id),
    auditStmt(c.env.DB, `tech:${c.get('techOwner').id}`, 'printer.activated.connected', 'printer', row.id, { testId: test.id }),
  ]);
  return c.json({ id: row.id, activationLevel: 'CONNECTED', printSchedulingEnabled: false });
});

tech.get('/devices', async (c) => {
  const [rows, gateways] = await Promise.all([
    all<any>(c.env.DB, 'SELECT * FROM printers ORDER BY name'),
    all<any>(c.env.DB, 'SELECT id,last_seen_at FROM gateways WHERE revoked_at IS NULL'),
  ]);
  const liveById = new Map(gateways.map((gateway) => [gateway.id, Date.now() - Date.parse(gateway.last_seen_at || '') < 30_000]));
  const items = rows.map((row) => ({ ...printerView(row, liveById.get(row.gateway_id) ?? false), storeId: row.store_id }));
  return c.json({ items, total: items.length });
});

tech.get('/devices/:id', async (c) => {
  const row = await one<any>(c.env.DB, 'SELECT * FROM printers WHERE id=?', c.req.param('id'));
  if (!row) throw new ApiError(404, 'NOT_FOUND', '找不到这台打印机');
  const gateway = await assignedGatewayOnline(c.env.DB, row.gateway_id);
  const device = { ...printerView(row, gateway), storeId: row.store_id };
  const latestTest = await one<any>(c.env.DB, `SELECT id,status,network_result,tls_result,identity_result,mqtt_auth_result,subscribe_result,telemetry_result,ftps_result,error_code,started_at,completed_at
    FROM printer_connection_tests WHERE printer_id=? ORDER BY started_at DESC LIMIT 1`, row.id);
  const diagnostics = {
    testId: latestTest?.id ?? null, testedAt: latestTest?.completed_at ?? null,
    network: { status: latestTest?.network_result ?? 'NOT TESTED', detail: latestTest?.network_result ? 'Result from the latest Gateway probe' : 'No active network probe has completed' },
    tlsIdentity: { status: latestTest?.tls_result ?? 'NOT TESTED', identity: latestTest?.identity_result ?? 'NOT TESTED', detail: latestTest?.identity_result ? 'Bambu CA chain and printer serial identity checked by Gateway' : 'No live certificate diagnostic is available' },
    mqttAuth: { status: latestTest?.mqtt_auth_result ?? 'NOT TESTED', detail: latestTest?.mqtt_auth_result ? 'Result from the latest authenticated MQTT session' : 'No authenticated MQTT probe has completed' },
    subscribe: { status: latestTest?.subscribe_result ?? 'NOT TESTED', detail: latestTest?.subscribe_result ? 'Result from the latest report subscription' : 'No report subscription probe has completed' },
    heartbeat: { status: gateway ? 'PASS' : 'FAIL', detail: gateway ? 'Gateway heartbeat within 30 seconds' : 'Gateway heartbeat unavailable' },
    ftps: { status: latestTest?.ftps_result ?? 'NOT TESTED', detail: latestTest?.ftps_result ? 'Read-only authenticated FTPS probe result' : 'No read-only FTPS probe has completed' },
    telemetry: { status: latestTest?.telemetry_result ?? 'NOT TESTED', detail: latestTest?.telemetry_result ? 'Fresh pushall report required for this test' : 'No fresh telemetry probe has completed' },
    errorCode: latestTest?.error_code ?? row.last_connection_error ?? null,
  };
  const commands = await all<any>(c.env.DB, `SELECT id,type,status,error,created_at,acked_at FROM gateway_commands
    WHERE printer_id=? ORDER BY created_at DESC LIMIT 8`, row.id);
  const events = await all<any>(c.env.DB, `SELECT 'command' AS kind, type AS event, status, COALESCE(acked_at,created_at) AS time, COALESCE(error, payload_json) AS message
    FROM gateway_commands WHERE printer_id=? ORDER BY created_at DESC LIMIT 20`, row.id);
  const safeEvents = events.map((event) => ({ ...event, message: event.kind === 'command' ? `${event.event} · ${event.status}` : event.message }));
  return c.json({ device, diagnostics, latestTest, commands, events: safeEvents });
});

tech.get('/commands/:id', async (c) => {
  const command = await one<any>(c.env.DB, "SELECT id,type,status,error,created_at,acked_at,printer_id FROM gateway_commands WHERE id=? AND type='printer.light'", c.req.param('id'));
  if (!command) throw new ApiError(404, 'NOT_FOUND', '找不到设备指令');
  const printer = await one<any>(c.env.DB, 'SELECT telemetry_json,last_telemetry_at FROM printers WHERE id=?', command.printer_id);
  const telemetry = printer?.telemetry_json ? JSON.parse(printer.telemetry_json) : {};
  const requested = await one<any>(c.env.DB, 'SELECT payload_json FROM gateway_commands WHERE id=?', command.id);
  const value = JSON.parse(requested?.payload_json ?? '{}').value;
  const gatewayResponded = !!command.acked_at;
  const deviceAcknowledged = ['ACKED', 'DONE'].includes(command.status);
  const deviceRejected = command.error === 'DEVICE_REJECTED_COMMAND';
  const telemetryConfirmed = deviceAcknowledged && gatewayResponded && !!printer?.last_telemetry_at && Date.parse(printer.last_telemetry_at) >= Date.parse(command.acked_at) && telemetry.chamberLight === value;
  return c.json({ ...command, gatewayResponded, deviceAcknowledged, deviceRejected, telemetryConfirmed, currentLight: telemetry.chamberLight ?? null });
});

tech.post('/devices/:id/light', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const body = await c.req.json<any>().catch(() => null);
  if (!body || Object.keys(body).length !== 1 || !['on', 'off'].includes(body.value)) return c.json({ code: 'INVALID_COMMAND', message: '只支持灯光 on / off 指令' }, 400);
  const idempotency = c.req.header('idempotency-key') ?? '';
  if (!/^[0-9A-Za-z_-]{16,80}$/.test(idempotency)) return c.json({ code: 'IDEMPOTENCY_REQUIRED', message: '缺少有效的请求去重键' }, 400);
  const row = await one<any>(c.env.DB, 'SELECT * FROM printers WHERE id=?', c.req.param('id'));
  if (!row) throw new ApiError(404, 'NOT_FOUND', '找不到这台打印机');
  if (row.driver !== 'LAN') throw new ApiError(409, 'DRIVER_UNSUPPORTED', '灯光控制只对 LAN P2S 驱动开放');
  const seen = row.last_telemetry_at ? Date.now() - Date.parse(row.last_telemetry_at) <= MAX_AGE_MS : false;
  const online = await assignedGatewayOnline(c.env.DB, row.gateway_id);
  const tel = row.telemetry_json ? JSON.parse(row.telemetry_json) : {};
  if (!online || !seen || row.status === 'OFFLINE') throw new ApiError(409, 'DEVICE_OFFLINE', '设备或遥测已离线/过期');
  // FAILED is a terminal print-job state in Bambu telemetry, not a network state.
  // Keep the independent platform task lock so a failed/unknown live job cannot bypass safety.
  if (row.current_task_id || !['IDLE', 'FINISH', 'FAILED'].includes(String(tel.gcodeState ?? '').toUpperCase())) throw new ApiError(409, 'PRINTER_BUSY', '打印机正在工作，灯光控制已拒绝');
  const actor = c.get('techOwner');
  const dedupe = `tech-light:${actor.id}:${idempotency}`;
  const duplicate = await one<any>(c.env.DB, 'SELECT id,status FROM gateway_commands WHERE dedupe_key=?', dedupe);
  if (duplicate) return c.json({ id: duplicate.id, status: duplicate.status, duplicate: true }, 200);
  const outstanding = await one<any>(c.env.DB, `SELECT id,status FROM gateway_commands WHERE printer_id=? AND type='printer.light'
    AND status IN ('PENDING','SENT','ACKED') ORDER BY created_at DESC LIMIT 1`, row.id);
  if (outstanding) throw new ApiError(409, 'COMMAND_UNRESOLVED', '上一条灯光指令仍在等待回执，请先检查状态');
  const commandId = id(), timestamp = now();
  try {
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO gateway_commands (id,type,payload_json,printer_id,dedupe_key,created_at) VALUES (?,?,?,?,?,?)')
        .bind(commandId, 'printer.light', JSON.stringify({ printerId: row.id, value: body.value }), row.id, dedupe, timestamp),
      auditStmt(c.env.DB, `tech:${actor.id}`, 'printer.light.requested', 'printer', row.id, { value: body.value, commandId }, c.req.header('cf-connecting-ip')),
    ]);
  } catch { return c.json({ code: 'COMMAND_CREATE_FAILED', message: '无法创建灯光指令' }, 409); }
  c.executionCtx.waitUntil(kick(c.env, row.store_id));
  c.executionCtx.waitUntil(hubCall(c.env, row.store_id, '/notify', { roles: ['ADMIN'], keys: ['printers'] }).catch(() => undefined));
  return c.json({ id: commandId, status: 'PENDING', createdAt: timestamp }, 202);
});

const safePrinterUploadName = (value: string) => value.length <= 180 && /\.(?:gcode\.3mf|3mf|stl)$/i.test(value) && !value.includes('..') && !/[\\/:\0-\x1f\x7f]/.test(value);
function remotePrinterFileName(operationId: string, original: string) {
  const extension = original.match(/(\.gcode\.3mf|\.3mf|\.stl)$/i)?.[0].toLowerCase();
  if (!extension) throw new ApiError(400, 'INVALID_FILE_NAME', '不支持的文件扩展名');
  const stem = original.slice(0, -extension.length).normalize('NFKD').replace(/[^A-Za-z0-9._ -]/g, '_').replace(/\.{2,}/g, '_').replace(/^[-_. ]+|[-_. ]+$/g, '').slice(0, 54) || 'model';
  return `ty-${operationId.slice(-8)}-${stem}${extension}`;
}

async function queuePrinterFileOperation(c: any, printerId: string, kind: 'LIST' | 'UPLOAD', options: { fileName?: string; objectKey?: string; size?: number; sha256?: string } = {}) {
  const row = await one<any>(c.env.DB, 'SELECT * FROM printers WHERE id=? AND store_id=?', printerId, c.env.STORE_ID);
  if (!row) throw new ApiError(404, 'NOT_FOUND', '找不到这台打印机');
  if (row.driver !== 'LAN' || row.model !== 'Bambu Lab P2S') throw new ApiError(409, 'P2S_UNSUPPORTED', '文件操作只支持已接入的 Bambu Lab P2S');
  const gatewayOnline = await assignedGatewayOnline(c.env.DB, row.gateway_id);
  const telemetryFresh = !!row.last_telemetry_at && Date.now() - Date.parse(row.last_telemetry_at) <= MAX_AGE_MS;
  if (!gatewayOnline || !telemetryFresh || row.connection_status !== 'CONNECTED') throw new ApiError(409, 'P2S_NOT_CONNECTED', '需要在线 Gateway 和新鲜设备遥测');
  const ftpsTest = await one<any>(c.env.DB, `SELECT completed_at FROM printer_connection_tests WHERE printer_id=? AND gateway_id=? AND status='PASS' AND ftps_result='PASS' ORDER BY completed_at DESC LIMIT 1`, row.id, row.gateway_id);
  if (!ftpsTest?.completed_at || Date.now() - Date.parse(ftpsTest.completed_at) > 5 * 60_000) throw new ApiError(409, 'P2S_FTPS_NOT_VERIFIED', '需要在 5 分钟内完成 FTPS 只读连接验证');
  const active = await one<any>(c.env.DB, `SELECT id FROM printer_file_operations WHERE printer_id=? AND status IN ('QUEUED','RUNNING') LIMIT 1`, row.id);
  if (active) throw new ApiError(409, 'FILE_OPERATION_BUSY', '该设备已有文件操作正在执行');
  const operationId = id(), timestamp = now(), actor = c.get('techOwner');
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO printer_file_operations (id,printer_id,gateway_id,actor_id,kind,status,file_name,object_key,expected_size,expected_sha256,progress_total,created_at,updated_at)
      VALUES (?,?,?,?,?,'QUEUED',?,?,?,?,?,?,?)`).bind(operationId, row.id, row.gateway_id, actor.id, kind, options.fileName ?? null, options.objectKey ?? null, options.size ?? null, options.sha256 ?? null, options.size ?? 0, timestamp, timestamp),
    c.env.DB.prepare(`INSERT INTO gateway_commands (id,type,payload_json,printer_id,dedupe_key,created_at)
      VALUES (?,?,?,?,?,?)`).bind(operationId, kind === 'LIST' ? 'printer.files.list' : 'printer.file.upload', JSON.stringify({ operationId, printerId: row.id, ...(options.fileName ? { fileName: options.fileName } : {}), ...(options.objectKey ? { objectKey: options.objectKey } : {}), ...(options.size ? { size: options.size } : {}), ...(options.sha256 ? { sha256: options.sha256 } : {}) }), row.id, `printer-file:${row.id}:${operationId}`, timestamp),
    auditStmt(c.env.DB, `tech:${actor.id}`, kind === 'LIST' ? 'printer.files.list.requested' : 'printer.file.upload.requested', 'printer', row.id, { operationId, fileName: options.fileName ?? null, size: options.size ?? null }),
  ]);
  c.executionCtx.waitUntil(kick(c.env, row.store_id));
  c.executionCtx.waitUntil(hubCall(c.env, row.store_id, '/notify', { roles: ['ADMIN'], keys: [`printer:${row.id}`] }).catch(() => undefined));
  return { operationId, row };
}

tech.post('/devices/:id/files/list', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const queued = await queuePrinterFileOperation(c, c.req.param('id'), 'LIST');
  return c.json({ id: queued.operationId, status: 'QUEUED' }, 202);
});

tech.post('/devices/:id/files/inspect', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  let fileName = '';
  try { fileName = decodeURIComponent(c.req.header('x-file-name') ?? ''); } catch { return jsonError(400, 'INVALID_FILE_NAME', '文件名编码无效'); }
  if (!/\.(?:gcode\.3mf|3mf|stl)$/i.test(fileName) || fileName.includes('/') || fileName.includes('\\')) return jsonError(400, 'INVALID_FILE_NAME', '文件名或格式无效');
  const declaredLength = Number(c.req.header('content-length') ?? 0);
  if (!Number.isSafeInteger(declaredLength) || declaredLength < 1 || declaredLength > 90 * 1024 * 1024) return jsonError(413, 'INVALID_FILE_SIZE', '文件大小无效，单文件上限 90 MiB');
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.byteLength !== declaredLength) return jsonError(400, 'FILE_SIZE_MISMATCH', '上传字节数与声明大小不一致');
  try {
    const metadata = await inspectSliced3MF(fileName, bytes);
    const printerId = c.req.param('id');
    const printer = await one<any>(c.env.DB, 'SELECT id FROM printers WHERE id=? AND store_id=?', printerId, c.env.STORE_ID);
    if (!printer) return jsonError(404, 'NOT_FOUND', '找不到这台打印机');
    return c.json({ fileName, size: bytes.byteLength, metadata });
  } catch (error) { return jsonError(422, (error as any)?.code ?? '3MF_PARSE_FAILED', '模型文件检查失败'); }
});

tech.post('/devices/:id/files/upload', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  let fileName = '';
  try { fileName = decodeURIComponent(c.req.header('x-file-name') ?? ''); } catch { return jsonError(400, 'INVALID_FILE_NAME', '文件名编码无效'); }
  const size = Number(c.req.header('x-file-size'));
  const declaredSha256 = (c.req.header('x-file-sha256') ?? '').toLowerCase();
  const contentLengthHeader = c.req.header('content-length');
  const declaredLength = contentLengthHeader ? Number(contentLengthHeader) : size;
  if (!safePrinterUploadName(fileName)) return jsonError(400, 'INVALID_FILE_NAME', '文件名仅支持 .gcode.3mf、.3mf 或 .stl，并且不能包含路径');
  if (!Number.isSafeInteger(size) || size < 1 || size > 90 * 1024 * 1024 || declaredLength !== size) return jsonError(413, 'INVALID_FILE_SIZE', '文件大小无效，单文件上限 90 MiB');
  if (!/^[a-f0-9]{64}$/.test(declaredSha256)) return jsonError(400, 'INVALID_FILE_SHA256', '缺少有效的文件 SHA-256');
  const printerId = c.req.param('id'), operationId = id();
  const row = await one<any>(c.env.DB, 'SELECT * FROM printers WHERE id=? AND store_id=?', printerId, c.env.STORE_ID);
  if (!row) throw new ApiError(404, 'NOT_FOUND', '找不到这台打印机');
  if (row.driver !== 'LAN' || row.model !== 'Bambu Lab P2S') throw new ApiError(409, 'P2S_UNSUPPORTED', '文件操作只支持已接入的 Bambu Lab P2S');
  const gatewayOnline = await assignedGatewayOnline(c.env.DB, row.gateway_id);
  const telemetryFresh = !!row.last_telemetry_at && Date.now() - Date.parse(row.last_telemetry_at) <= MAX_AGE_MS;
  if (!gatewayOnline || !telemetryFresh || row.connection_status !== 'CONNECTED') throw new ApiError(409, 'P2S_NOT_CONNECTED', '需要在线 Gateway 和新鲜设备遥测');
  const ftpsTest = await one<any>(c.env.DB, `SELECT completed_at FROM printer_connection_tests WHERE printer_id=? AND gateway_id=? AND status='PASS' AND ftps_result='PASS' ORDER BY completed_at DESC LIMIT 1`, row.id, row.gateway_id);
  if (!ftpsTest?.completed_at || Date.now() - Date.parse(ftpsTest.completed_at) > 5 * 60_000) throw new ApiError(409, 'P2S_FTPS_NOT_VERIFIED', '需要在 5 分钟内完成 FTPS 只读连接验证');
  const active = await one<any>(c.env.DB, `SELECT id FROM printer_file_operations WHERE printer_id=? AND status IN ('QUEUED','RUNNING') LIMIT 1`, row.id);
  if (active) throw new ApiError(409, 'FILE_OPERATION_BUSY', '该设备已有文件操作正在执行');
  if (!c.req.raw.body) throw new ApiError(400, 'FILE_BODY_REQUIRED', '文件内容为空');
  const bytes = new Uint8Array(size);
  const reader = c.req.raw.body.getReader();
  let actualSize = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    actualSize += value.byteLength;
    if (actualSize > 90 * 1024 * 1024) { await reader.cancel(); throw new ApiError(413, 'INVALID_FILE_SIZE', '文件超过 90 MiB 上限'); }
    if (actualSize > size) { await reader.cancel(); return jsonError(400, 'FILE_SIZE_MISMATCH', '上传字节数与声明大小不一致'); }
    bytes.set(value, actualSize - value.byteLength);
  }
  if (actualSize !== size) return jsonError(400, 'FILE_SIZE_MISMATCH', '上传字节数与声明大小不一致');
  const sha256 = await sha256Hex(bytes.buffer as ArrayBuffer);
  if (sha256 !== declaredSha256) return jsonError(400, 'FILE_SHA256_MISMATCH', '文件 SHA-256 校验失败');
  let metadata: Awaited<ReturnType<typeof inspectSliced3MF>>;
  try { metadata = await inspectSliced3MF(fileName, bytes); }
  catch (error) { return jsonError(422, (error as any)?.code ?? '3MF_PARSE_FAILED', '切片文件结构校验失败'); }
  if (metadata.kind !== 'SLICED' || metadata.printable !== true) return jsonError(422, 'SOURCE_MODEL_NOT_SLICED', '源模型不能直接发送到打印机；请先使用 P2S 切片配置生成并检查 .gcode.3mf 文件');
  const objectKey = `printer-uploads/${row.id}/${operationId}/payload`;
  const object = await c.env.FILES.put(objectKey, bytes, { httpMetadata: { contentType: 'application/octet-stream' }, customMetadata: { sha256, originalName: fileName } });
  if (object.size !== size) { await c.env.FILES.delete(objectKey); return jsonError(400, 'FILE_SIZE_MISMATCH', '上传字节数与声明大小不一致'); }
  const remoteName = remotePrinterFileName(operationId, fileName);
  try {
    const actor = c.get('techOwner'), timestamp = now();
    await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO printer_file_operations (id,printer_id,gateway_id,actor_id,kind,status,file_name,object_key,expected_size,expected_sha256,progress_total,created_at,updated_at)
        VALUES (?,?,?,?, 'UPLOAD','QUEUED',?,?,?,?,?,?,?)`).bind(operationId, row.id, row.gateway_id, actor.id, remoteName, objectKey, size, sha256, size, timestamp, timestamp),
      c.env.DB.prepare('UPDATE printer_file_operations SET metadata_json=? WHERE id=?').bind(JSON.stringify(metadata), operationId),
      c.env.DB.prepare('INSERT INTO files (key,kind,content_type,size,sha256,created_by,created_at) VALUES (?,?,?,?,?,?,?)')
        .bind(objectKey, 'printer_upload', 'application/octet-stream', size, sha256, `tech:${actor.id}`, timestamp),
      c.env.DB.prepare(`INSERT INTO gateway_commands (id,type,payload_json,printer_id,dedupe_key,created_at)
        VALUES (?,?,?,?,?,?)`).bind(operationId, 'printer.file.upload', JSON.stringify({ operationId, printerId: row.id, fileName: remoteName, objectKey, size, sha256 }), row.id, `printer-file:${row.id}:${operationId}`, timestamp),
      auditStmt(c.env.DB, `tech:${actor.id}`, 'printer.file.upload.requested', 'printer', row.id, { operationId, fileName: remoteName, size }),
    ]);
  } catch (error) {
    await c.env.FILES.delete(objectKey);
    throw error;
  }
  c.executionCtx.waitUntil(kick(c.env, row.store_id));
  c.executionCtx.waitUntil(hubCall(c.env, row.store_id, '/notify', { roles: ['ADMIN'], keys: [`printer:${row.id}`] }).catch(() => undefined));
  return c.json({ id: operationId, status: 'QUEUED', fileName: remoteName, size }, 202);
});

tech.get('/file-operations/:id', async (c) => {
  const operation = await one<any>(c.env.DB, `SELECT o.* FROM printer_file_operations o JOIN printers p ON p.id=o.printer_id
    WHERE o.id=? AND p.store_id=?`, c.req.param('id'), c.env.STORE_ID);
  if (!operation) throw new ApiError(404, 'NOT_FOUND', '找不到文件操作');
  return c.json({ ...operation, metadata: operation.metadata_json ? JSON.parse(operation.metadata_json) : null, metadata_json: undefined, result: operation.result_json ? JSON.parse(operation.result_json) : null, result_json: undefined });
});

function color6(value: unknown) { return typeof value === 'string' ? value.replace(/^#/, '').slice(0, 6).toLowerCase() : ''; }
function availableTray(telemetry: any, slot: number) {
  if (slot === 254) return telemetry.externalSpool?.loaded ? telemetry.externalSpool : null;
  return (telemetry.ams?.trays ?? []).find((tray: any) => Number(tray.globalSlot ?? tray.slot) === slot && tray.loaded) ?? null;
}
function buildMapping(metadata: any, plateId: number, telemetry: any, requested?: unknown) {
  const file = metadata?.kind === 'SLICED' && metadata?.printable === true ? metadata : null;
  if (!file) return { ok: false, mapping: [], issues: ['FILE_NOT_SLICED'] };
  const auto = resolveAmsMapping(file, plateId, telemetry?.ams?.trays ?? [], telemetry?.externalSpool ?? null);
  const plate = file.plates.find((item: any) => item.id === plateId);
  if (!plate) return auto;
  const mapping = requested === undefined ? auto.mapping : requested;
  if (!Array.isArray(mapping) || mapping.length !== file.projectFilamentCount || mapping.some((n) => !Number.isInteger(n) || n < -1 || n > 254)) return { ok: false, mapping: auto.mapping, issues: ['AMS_MAPPING_LENGTH_OR_VALUE_INVALID'] };
  const issues: string[] = [];
  for (let index = 0; index < file.projectFilamentCount; index++) {
    const filament = plate.filaments.find((item: any) => item.id === index && item.used);
    if (!filament) { if (mapping[index] !== -1) issues.push(`FILAMENT_${index + 1}_MUST_BE_UNUSED`); continue; }
    const tray = availableTray(telemetry, mapping[index]);
    if (mapping[index] < 0 || !tray) { issues.push(`FILAMENT_${index + 1}_UNMAPPED`); continue; }
    const material = String(tray.material ?? tray.tray_type ?? '').toLowerCase();
    if (material !== String(filament.type ?? '').toLowerCase()) issues.push(`FILAMENT_${index + 1}_MATERIAL_MISMATCH`);
    const trayColor = color6(tray.color ?? tray.tray_color), fileColor = color6(filament.color);
    if (fileColor && trayColor && fileColor !== trayColor) issues.push(`FILAMENT_${index + 1}_COLOR_MISMATCH`);
    if (filament.trayInfoIdx && tray.trayInfoIdx && filament.trayInfoIdx !== tray.trayInfoIdx) issues.push(`FILAMENT_${index + 1}_IDENTITY_MISMATCH`);
  }
  return { ok: issues.length === 0, mapping: [...mapping], issues };
}

async function trialPreflight(c: any, printerId: string, fileName: string, plateId: number, mapping?: unknown) {
  const row = await one<any>(c.env.DB, 'SELECT * FROM printers WHERE id=? AND store_id=?', printerId, c.env.STORE_ID);
  if (!row) throw new ApiError(404, 'NOT_FOUND', '找不到这台打印机');
  const uploaded = await one<any>(c.env.DB, `SELECT id,file_name,metadata_json,expected_size,expected_sha256,completed_at FROM printer_file_operations
    WHERE printer_id=? AND kind='UPLOAD' AND file_name=? AND status='DONE' ORDER BY completed_at DESC LIMIT 1`, row.id, fileName);
  const metadata = uploaded?.metadata_json ? JSON.parse(uploaded.metadata_json) : null;
  const telemetry = row.telemetry_json ? JSON.parse(row.telemetry_json) : {};
  const gateway = await assignedGatewayOnline(c.env.DB, row.gateway_id);
  const telemetryFresh = !!row.last_telemetry_at && Date.now() - Date.parse(row.last_telemetry_at) <= MAX_AGE_MS;
  const lastList = await one<any>(c.env.DB, `SELECT result_json,completed_at FROM printer_file_operations WHERE printer_id=? AND gateway_id=? AND kind='LIST' AND status='DONE' ORDER BY completed_at DESC LIMIT 1`, row.id, row.gateway_id);
  let remoteFilePresent = false;
  try { remoteFilePresent = Date.now() - Date.parse(lastList?.completed_at ?? '') <= 5 * 60_000 && (JSON.parse(lastList.result_json ?? '{}').files ?? []).some((file: any) => file.name === fileName && file.type === 'file'); } catch {}
  const gcodeState = String(telemetry.deviceState ?? '').toUpperCase();
  const currentError = Number(telemetry.errorCode ?? 0) !== 0;
  const hmsBlocked = (telemetry.hms ?? []).some((item: any) => ['fatal','serious'].includes(item.severity));
  const activeTask = !!row.current_task_id || !!await one<any>(c.env.DB, `SELECT id FROM print_tasks WHERE printer_id=? AND status IN ('STARTING','PRINTING','PAUSED') LIMIT 1`, row.id);
  const activeNative = !!await one<any>(c.env.DB, `SELECT id FROM printer_native_operations WHERE printer_id=? AND status IN ('QUEUED','SENT','ACKED','PRINTING','PAUSED','UNKNOWN') LIMIT 1`, row.id);
  const selectedPlate = metadata?.plates?.find((plate: any) => plate.id === plateId);
  const resolved = buildMapping(metadata, plateId, telemetry, mapping);
  const grams = Number(selectedPlate?.filaments?.filter((f: any) => f.used).reduce((sum: number, f: any) => sum + Number(f.usedGrams ?? 0), 0) ?? 0);
  const nozzleDiameter = Number(telemetry.nozzleDiameter ?? 0);
  const printerModelMatches = typeof metadata?.printerModelId === 'string' && /P2S/i.test(metadata.printerModelId);
  const nozzleMatches = nozzleDiameter > 0 && Array.isArray(metadata?.nozzleDiameters) && metadata.nozzleDiameters.length > 0 && metadata.nozzleDiameters.some((n: number) => Math.abs(n - nozzleDiameter) < 0.001);
  const baseChecks = [
    { id: 'connected', ok: row.connection_status === 'CONNECTED' && gateway && telemetryFresh, code: 'P2S_NOT_CONNECTED' },
    { id: 'slicedFile', ok: metadata?.kind === 'SLICED' && metadata?.printable === true, code: 'FILE_NOT_SLICED' },
    { id: 'remoteFile', ok: remoteFilePresent, code: 'REMOTE_FILE_NOT_CONFIRMED' },
    { id: 'idle', ok: ['IDLE','FINISH'].includes(gcodeState) && !activeTask && !activeNative, code: 'PRINTER_NOT_IDLE' },
    { id: 'deviceHealth', ok: !currentError && !hmsBlocked && row.maintenance !== 1, code: 'DEVICE_HAS_ACTIVE_ERROR' },
    { id: 'plate', ok: !!selectedPlate && Number.isInteger(plateId), code: 'PLATE_NOT_FOUND' },
    { id: 'printerModel', ok: printerModelMatches, code: 'PRINTER_MODEL_NOT_CONFIRMED' },
    { id: 'amsMapping', ok: resolved.ok, code: resolved.issues[0] ?? 'AMS_MAPPING_INVALID', details: resolved.issues },
    { id: 'nozzle', ok: nozzleMatches, code: 'NOZZLE_MISMATCH' },
  ];
  const trialChecks = [...baseChecks, { id: 'safeTrialFile', ok: !!selectedPlate && selectedPlate.estimatedSeconds != null && selectedPlate.estimatedSeconds > 0 && selectedPlate.estimatedSeconds <= 600 && grams > 0 && grams <= 10 && selectedPlate.objects?.length === 1 && !(selectedPlate.warnings?.length), code: 'FILE_NOT_ELIGIBLE_FOR_SUPERVISED_TRIAL' }];
  const productionChecks = [...baseChecks, { id: 'printReady', ok: row.activation_level === 'PRINT_READY', code: 'PRINTER_NOT_PRINT_READY' }];
  return { row, telemetry, metadata, uploaded, selectedPlate, mapping: resolved.mapping, mappingIssues: resolved.issues, grams, checks: trialChecks, trialChecks, productionChecks,
    canStartTrial: trialChecks.every((check) => check.ok), canStartProduction: productionChecks.every((check) => check.ok), remoteFilePresent };
}

tech.post('/devices/:id/print-preflight', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const body = await c.req.json<any>().catch(() => null);
  if (!body || typeof body.fileName !== 'string' || !Number.isInteger(body.plateId)) return jsonError(400, 'INVALID_PRINT_PREFLIGHT', '打印文件或 Plate 参数无效');
  const result = await trialPreflight(c, c.req.param('id'), body.fileName, body.plateId, body.amsMapping);
  return c.json({ printerId: result.row.id, fileName: body.fileName, plateId: body.plateId, metadata: result.metadata, telemetry: result.telemetry,
    mapping: result.mapping, mappingIssues: result.mappingIssues, estimatedSeconds: result.selectedPlate?.estimatedSeconds ?? null, estimatedGrams: result.grams,
    checks: result.row.activation_level === 'PRINT_READY' ? result.productionChecks : result.trialChecks,
    canStartTrial: result.canStartTrial, canStartProduction: result.canStartProduction, productionPrintReady: result.row.activation_level === 'PRINT_READY' });
});

tech.post('/devices/:id/trial-start', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const body = await c.req.json<any>().catch(() => null);
  const idempotency = c.req.header('idempotency-key') ?? '';
  if (!body || typeof body.fileName !== 'string' || !Number.isInteger(body.plateId) || body.onsiteSupervised !== true || body.bedCleared !== true || body.testFileConfirmed !== true || typeof body.reason !== 'string' || body.reason.trim().length < 8 || body.reason.length > 300 || !/^[A-Za-z0-9_-]{12,100}$/.test(idempotency)) return jsonError(400, 'TRIAL_CONFIRMATION_REQUIRED', '需要明确确认安全测试文件、平台清空、现场监督和操作原因');
  const actor = c.get('techOwner'), dedupeKey = `p2s-trial:${actor.id}:${idempotency}`;
  const duplicate = await one<any>(c.env.DB, 'SELECT id,status FROM printer_native_operations WHERE dedupe_key=?', dedupeKey);
  if (duplicate) return c.json({ id: duplicate.id, status: duplicate.status, duplicate: true }, 200);
  const preflight = await trialPreflight(c, c.req.param('id'), body.fileName, body.plateId, body.amsMapping);
  const failed = preflight.checks.filter((check: any) => !check.ok);
  if (failed.length) return c.json({ code: 'PRINT_PREFLIGHT_FAILED', checks: preflight.checks }, 422);
  const operationId = id(), timestamp = now(), payload = { operationId, printerId: preflight.row.id, fileName: body.fileName, plateId: body.plateId, gcodePath: preflight.selectedPlate.gcodePath,
    amsMapping: preflight.mapping, useAms: preflight.mapping.some((slot: number) => slot >= 0 && slot !== 254), bedType: preflight.selectedPlate?.bedType ?? 'auto' };
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO printer_native_operations (id,printer_id,gateway_id,actor_id,dedupe_key,kind,status,file_name,plate_id,ams_mapping_json,payload_json,created_at,updated_at)
      VALUES (?,?,?, ?,?,'TRIAL_START','QUEUED',?,?,?,?,?,?)`).bind(operationId, preflight.row.id, preflight.row.gateway_id, actor.id, dedupeKey, body.fileName, body.plateId, JSON.stringify(preflight.mapping), JSON.stringify(payload), timestamp, timestamp),
    c.env.DB.prepare(`INSERT INTO gateway_commands (id,type,payload_json,printer_id,dedupe_key,created_at) VALUES (?,?,?,?,?,?)`).bind(operationId, 'printer.native.start', JSON.stringify(payload), preflight.row.id, dedupeKey, timestamp),
    auditStmt(c.env.DB, `tech:${actor.id}`, 'printer.trial_start.requested', 'printer', preflight.row.id, { operationId, fileName: body.fileName, plateId: body.plateId, mapping: preflight.mapping, onsiteSupervised: true, bedCleared: true, reason: body.reason.trim() }),
  ]);
  c.executionCtx.waitUntil(kick(c.env, preflight.row.store_id));
  c.executionCtx.waitUntil(hubCall(c.env, preflight.row.store_id, '/notify', { roles: ['ADMIN'], keys: [`printer:${preflight.row.id}`] }).catch(() => undefined));
  return c.json({ id: operationId, status: 'QUEUED', checks: preflight.checks }, 202);
});

tech.post('/devices/:id/trial-acceptance', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const body = await c.req.json<any>().catch(() => null), idempotency = c.req.header('idempotency-key') ?? '';
  if (!body || typeof body.operationId !== 'string' || body.observedOnsite !== true || typeof body.reason !== 'string' || body.reason.trim().length < 8 || body.reason.length > 300 || !/^[A-Za-z0-9_-]{12,100}$/.test(idempotency)) return jsonError(400, 'TRIAL_ACCEPTANCE_REQUIRED', '需要确认现场试印完成并填写验收说明');
  const printerId = c.req.param('id'), actor = c.get('techOwner');
  const operation = await one<any>(c.env.DB, `SELECT o.*,p.activation_level FROM printer_native_operations o JOIN printers p ON p.id=o.printer_id
    WHERE o.id=? AND o.printer_id=? AND p.store_id=?`, body.operationId, printerId, c.env.STORE_ID);
  if (!operation || operation.kind !== 'TRIAL_START') return jsonError(404, 'TRIAL_OPERATION_NOT_FOUND', '找不到此设备的监督试印记录');
  if (operation.activation_level === 'PRINT_READY') return c.json({ activationLevel: 'PRINT_READY', alreadyAccepted: true });
  if (operation.activation_level !== 'CONNECTED') return jsonError(409, 'TRIAL_ACCEPTANCE_CONFLICT', '设备必须保持 CONNECTED 才能升级验收状态');
  if (operation.status !== 'COMPLETED' || !operation.telemetry_confirmed_at) return jsonError(409, 'TRIAL_NOT_COMPLETED', '需要设备遥测确认试印已完成后才能验收');
  const dedupeKey = `p2s-trial-acceptance:${printerId}:${body.operationId}:${idempotency}`;
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE printers SET activation_level='PRINT_READY',updated_at=? WHERE id=? AND activation_level='CONNECTED'").bind(now(), printerId),
    auditStmt(c.env.DB, `tech:${actor.id}`, 'printer.trial.accepted', 'printer', printerId, { operationId: operation.id, fileName: operation.file_name, plateId: operation.plate_id, observedOnsite: true, reason: body.reason.trim(), dedupeKey }),
  ]);
  const updated = await one<any>(c.env.DB, 'SELECT activation_level FROM printers WHERE id=? AND store_id=?', printerId, c.env.STORE_ID);
  if (updated?.activation_level !== 'PRINT_READY') return jsonError(409, 'TRIAL_ACCEPTANCE_CONFLICT', '设备验收状态已变化，请刷新后重试');
  return c.json({ activationLevel: 'PRINT_READY', operationId: operation.id });
});

tech.post('/devices/:id/print-start', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const body = await c.req.json<any>().catch(() => null), idempotency = c.req.header('idempotency-key') ?? '';
  if (!body || typeof body.fileName !== 'string' || !Number.isInteger(body.plateId) || body.bedCleared !== true || typeof body.reason !== 'string' || body.reason.trim().length < 8 || body.reason.length > 300 || !/^[A-Za-z0-9_-]{12,100}$/.test(idempotency)) return jsonError(400, 'INVALID_PRINT_START', '需要确认打印平台已清空，并提供有效的文件、Plate 和操作原因');
  const actor = c.get('techOwner'), dedupeKey = `p2s-print:${actor.id}:${idempotency}`;
  const duplicate = await one<any>(c.env.DB, 'SELECT id,status FROM printer_native_operations WHERE dedupe_key=?', dedupeKey);
  if (duplicate) return c.json({ id: duplicate.id, status: duplicate.status, duplicate: true }, 200);
  const preflight = await trialPreflight(c, c.req.param('id'), body.fileName, body.plateId, body.amsMapping);
  const failed = preflight.productionChecks.filter((check: any) => !check.ok);
  if (failed.length) return c.json({ code: 'PRINT_PREFLIGHT_FAILED', checks: preflight.productionChecks }, 422);
  const operationId = id(), timestamp = now(), payload = { operationId, printerId: preflight.row.id, fileName: body.fileName, plateId: body.plateId, gcodePath: preflight.selectedPlate.gcodePath,
    amsMapping: preflight.mapping, useAms: preflight.mapping.some((slot: number) => slot >= 0 && slot !== 254), bedType: preflight.selectedPlate?.bedType ?? 'auto' };
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO printer_native_operations (id,printer_id,gateway_id,actor_id,dedupe_key,kind,status,file_name,plate_id,ams_mapping_json,payload_json,created_at,updated_at)
      VALUES (?,?,?, ?,?,'PRINT_START','QUEUED',?,?,?,?,?,?)`).bind(operationId, preflight.row.id, preflight.row.gateway_id, actor.id, dedupeKey, body.fileName, body.plateId, JSON.stringify(preflight.mapping), JSON.stringify(payload), timestamp, timestamp),
    c.env.DB.prepare(`INSERT INTO gateway_commands (id,type,payload_json,printer_id,dedupe_key,created_at) VALUES (?,?,?,?,?,?)`).bind(operationId, 'printer.native.start', JSON.stringify(payload), preflight.row.id, dedupeKey, timestamp),
    auditStmt(c.env.DB, `tech:${actor.id}`, 'printer.print_start.requested', 'printer', preflight.row.id, { operationId, fileName: body.fileName, plateId: body.plateId, mapping: preflight.mapping, bedCleared: true, reason: body.reason.trim() }),
  ]);
  c.executionCtx.waitUntil(kick(c.env, preflight.row.store_id));
  c.executionCtx.waitUntil(hubCall(c.env, preflight.row.store_id, '/notify', { roles: ['ADMIN'], keys: [`printer:${preflight.row.id}`] }).catch(() => undefined));
  return c.json({ id: operationId, status: 'QUEUED', checks: preflight.productionChecks }, 202);
});

tech.get('/devices/:id/native-operations', async (c) => {
  const items = await all<any>(c.env.DB, `SELECT id,kind,status,file_name,plate_id,ams_mapping_json,error_code,created_at,acked_at,telemetry_confirmed_at,completed_at FROM printer_native_operations WHERE printer_id=? ORDER BY created_at DESC LIMIT 30`, c.req.param('id'));
  return c.json({ items: items.map((item) => ({ ...item, amsMapping: item.ams_mapping_json ? JSON.parse(item.ams_mapping_json) : null, ams_mapping_json: undefined })) });
});

tech.post('/devices/:id/native-control', async (c) => {
  if (!sameOrigin(c)) return jsonError(403, 'CSRF', '请求来源不正确');
  const body = await c.req.json<any>().catch(() => null), idempotency = c.req.header('idempotency-key') ?? '';
  if (!body || !['pause','resume','stop','speed'].includes(body.action) || (body.action === 'speed' && ![1,2,3,4].includes(body.level)) || (body.action === 'stop' && body.confirmStop !== true) || !/^[A-Za-z0-9_-]{12,100}$/.test(idempotency)) return jsonError(400, 'INVALID_PRINT_CONTROL', '设备操作参数或二次确认无效');
  const printer = await one<any>(c.env.DB, 'SELECT * FROM printers WHERE id=? AND store_id=?', c.req.param('id'), c.env.STORE_ID);
  if (!printer) throw new ApiError(404, 'NOT_FOUND', '找不到这台打印机');
  const telemetry = printer.telemetry_json ? JSON.parse(printer.telemetry_json) : {};
  const online = printer.connection_status === 'CONNECTED' && await assignedGatewayOnline(c.env.DB, printer.gateway_id) && !!printer.last_telemetry_at && Date.now() - Date.parse(printer.last_telemetry_at) <= MAX_AGE_MS;
  if (!online) return jsonError(409, 'P2S_NOT_CONNECTED', '设备离线或遥测过期');
  const activeTrial = await one<any>(c.env.DB, `SELECT id,status FROM printer_native_operations WHERE printer_id=? AND kind IN ('TRIAL_START','PRINT_START') AND status IN ('PRINTING','PAUSED') ORDER BY created_at DESC LIMIT 1`, printer.id);
  if (!activeTrial) return jsonError(409, 'NO_MANAGED_PRINT_JOB', '仅可控制由 Tech Console 启动且已由遥测确认的任务');
  const state = String(telemetry.deviceState ?? '').toUpperCase();
  const valid = body.action === 'pause' ? state === 'RUNNING' : body.action === 'resume' ? state === 'PAUSE' : body.action === 'stop' ? ['RUNNING','PAUSE'].includes(state) : state === 'RUNNING';
  if (!valid) return jsonError(409, 'PRINTER_STATE_CONFLICT', '当前设备状态不允许此操作');
  const actor = c.get('techOwner'), dedupeKey = `p2s-control:${actor.id}:${idempotency}`;
  const duplicate = await one<any>(c.env.DB, 'SELECT id,status FROM printer_native_operations WHERE dedupe_key=?', dedupeKey);
  if (duplicate) return c.json({ id: duplicate.id, status: duplicate.status, duplicate: true });
  const kind = body.action === 'speed' ? 'SPEED' : body.action.toUpperCase();
  const operationId = id(), timestamp = now(), type = `printer.native.${body.action}`;
  const payload = { operationId, printerId: printer.id, ...(body.action === 'speed' ? { level: body.level } : {}) };
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO printer_native_operations (id,printer_id,gateway_id,actor_id,dedupe_key,kind,status,payload_json,created_at,updated_at) VALUES (?,?,?,?,?,?, 'QUEUED',?,?,?)`).bind(operationId, printer.id, printer.gateway_id, actor.id, dedupeKey, kind, JSON.stringify(payload), timestamp, timestamp),
    c.env.DB.prepare(`INSERT INTO gateway_commands (id,type,payload_json,printer_id,dedupe_key,created_at) VALUES (?,?,?,?,?,?)`).bind(operationId, type, JSON.stringify(payload), printer.id, dedupeKey, timestamp),
    auditStmt(c.env.DB, `tech:${actor.id}`, `printer.${body.action}.requested`, 'printer', printer.id, { operationId, jobOperationId: activeTrial.id, ...(body.action === 'speed' ? { level: body.level } : {}) }),
  ]);
  c.executionCtx.waitUntil(kick(c.env, printer.store_id));
  return c.json({ id: operationId, status: 'QUEUED' }, 202);
});

tech.get('/data/schema', async (c) => {
  const items = await Promise.all(Object.entries(tableSpec).map(async ([table, spec]) => {
    const count = await one<{ n: number }>(c.env.DB, `SELECT COUNT(*) AS n FROM ${table}`);
    return { name: table, label: spec.label, count: count?.n ?? 0 };
  }));
  return c.json({ items });
});

tech.get('/data/:table', async (c) => {
  const name = c.req.param('table'), spec = tableSpec[name];
  if (!spec) throw new ApiError(404, 'COLLECTION_NOT_FOUND', '这个数据集合不存在或未开放只读查询');
  const q = (c.req.query('q') ?? '').trim().slice(0, 100);
  const page = Math.max(1, Math.min(100_000, Number.parseInt(c.req.query('page') ?? '1', 10) || 1));
  const perPage = [10, 25, 50, 100].includes(Number(c.req.query('perPage'))) ? Number(c.req.query('perPage')) : 25;
  const order = spec.order.includes(c.req.query('sort') ?? '') ? c.req.query('sort')! : spec.order[0];
  const direction = c.req.query('direction') === 'asc' ? 'ASC' : 'DESC';
  const status = (c.req.query('status') ?? '').slice(0, 40);
  const conditions: string[] = [], args: unknown[] = [];
  if (q) { conditions.push(`(${spec.search.map((field) => `CAST(${field} AS TEXT) LIKE ?`).join(' OR ')})`); args.push(...spec.search.map(() => `%${q}%`)); }
  if (status && spec.columns.includes('status') && /^[A-Z_]+$/.test(status)) { conditions.push('status=?'); args.push(status); }
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
  const total = await one<{ n: number }>(c.env.DB, `SELECT COUNT(*) AS n FROM ${name}${where}`, ...args);
  const rows = await all<any>(c.env.DB, `SELECT ${spec.columns.join(',')} FROM ${name}${where} ORDER BY ${order} ${direction} LIMIT ? OFFSET ?`, ...args, perPage, (page - 1) * perPage);
  return c.json({ table: name, columns: spec.columns, rows, total: total?.n ?? 0, page, perPage, readOnly: true });
});

tech.get('/data/:table/:recordId/linked', async (c) => {
  const table = c.req.param('table'), recordId = c.req.param('recordId');
  if (!tableSpec[table]) throw new ApiError(404, 'COLLECTION_NOT_FOUND', '这个数据集合不存在或未开放只读查询');
  let links: any[] = [];
  if (table === 'print_tasks') {
    const task = await one<any>(c.env.DB, 'SELECT id,student_id,printer_id,handle_model_id FROM print_tasks WHERE id=?', recordId);
    if (task) {
      const [user, printer, model, events, ledger, audit] = await Promise.all([
        one<any>(c.env.DB, 'SELECT id,login,display_name,role,status FROM users WHERE id=?', task.student_id),
        task.printer_id ? one<any>(c.env.DB, 'SELECT id,name,model,status FROM printers WHERE id=?', task.printer_id) : null,
        task.handle_model_id ? one<any>(c.env.DB, 'SELECT id,title,status FROM models WHERE id=?', task.handle_model_id) : null,
        all<any>(c.env.DB, 'SELECT id,to_status AS status,note,created_at FROM task_events WHERE task_id=? ORDER BY created_at DESC LIMIT 10', task.id),
        all<any>(c.env.DB, 'SELECT id,kind,amount,reason_text,created_at FROM point_ledger WHERE task_id=? ORDER BY created_at DESC LIMIT 10', task.id),
        all<any>(c.env.DB, 'SELECT id,action,entity_type,created_at FROM audit_logs WHERE entity_id=? ORDER BY created_at DESC LIMIT 10', task.id),
      ]);
      if (user) links.push({ table: 'users', id: user.id, label: user.display_name, summary: `${user.role} · ${user.status}`, record: user });
      if (printer) links.push({ table: 'printers', id: printer.id, label: printer.name, summary: `${printer.model} · ${printer.status}`, record: printer });
      if (model) links.push({ table: 'models', id: model.id, label: model.title, summary: `Model · ${model.status}`, record: model });
      if (events.length) links.push({ table: 'task_events', id: task.id, label: 'Task events', summary: `${events.length} recorded transitions`, records: events });
      if (ledger.length) links.push({ table: 'point_ledger', id: task.id, label: 'Point ledger', summary: `${ledger.length} ledger rows`, records: ledger });
      if (audit.length) links.push({ table: 'audit_logs', id: task.id, label: 'Audit trail', summary: `${audit.length} audit rows`, records: audit });
    }
  } else if (table === 'users') {
    const tasks = await all<any>(c.env.DB, 'SELECT id,task_no,status,created_at FROM print_tasks WHERE student_id=? ORDER BY created_at DESC LIMIT 20', recordId);
    links = tasks.map((record) => ({ table: 'print_tasks', id: record.id, label: record.task_no, summary: `Print task · ${record.status}`, record }));
  } else if (table === 'printers') {
    const tasks = await all<any>(c.env.DB, 'SELECT id,task_no,status,created_at FROM print_tasks WHERE printer_id=? ORDER BY created_at DESC LIMIT 20', recordId);
    links = tasks.map((record) => ({ table: 'print_tasks', id: record.id, label: record.task_no, summary: `Print task · ${record.status}`, record }));
  } else if (table === 'models') {
    const tasks = await all<any>(c.env.DB, 'SELECT id,task_no,status,created_at FROM print_tasks WHERE handle_model_id=? ORDER BY created_at DESC LIMIT 20', recordId);
    links = tasks.map((record) => ({ table: 'print_tasks', id: record.id, label: record.task_no, summary: `Print task · ${record.status}`, record }));
  }
  return c.json({ links, readOnly: true });
});

tech.get('/files/preview', async (c) => {
  const key = c.req.query('key') ?? '';
  const row = await one<any>(c.env.DB, 'SELECT key,content_type,size FROM files WHERE key=?', key);
  if (!row) throw new ApiError(404, 'NOT_FOUND', '找不到文件记录');
  const contentType = String(row.content_type ?? '');
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(contentType) || row.size > 12 * 1024 * 1024) throw new ApiError(415, 'PREVIEW_UNAVAILABLE', '此文件类型不支持安全预览');
  const file = await c.env.FILES.get(row.key);
  if (!file) throw new ApiError(404, 'NOT_FOUND', '对象存储中没有这个文件');
  return new Response(file.body, { headers: { 'content-type': contentType, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline' } });
});

tech.get('/files/:key', async (c) => {
  const key = c.req.param('key');
  const meta = await one<any>(c.env.DB, 'SELECT key,kind,content_type,size,sha256,created_at FROM files WHERE key=?', key);
  return meta ? c.json(meta) : c.json({ code: 'NOT_FOUND', message: '找不到文件记录' }, 404);
});
