import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { Env, ApiError, all, auditStmt, id, now, one } from '../lib/core';
import { randomToken, sha256Hex, verifyPassword } from '../lib/crypto';
import { gatewayOnline } from '../services/dispatch';
import { hubCall, kick } from '../lib/hub';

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

function jsonError(status: number, code: string, message: string) { return new Response(JSON.stringify({ code, message }), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } }); }
function sameOrigin(c: any) { const origin = c.req.header('origin'); return !!origin && new URL(origin).origin === new URL(c.req.url).origin; }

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
    return c.json({ user: session ? { id: session.tech_owner_id, login: session.login, displayName: session.display_name, role: 'TECH_OWNER', expiresAt: session.expires_at } : null });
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
  return c.json({ user: { id: owner.id, login: owner.login, displayName: owner.display_name, role: 'TECH_OWNER', expiresAt } });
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
      FROM printers p WHERE p.maintenance=0`, new Date(Date.now() - MAX_AGE_MS).toISOString(), new Date(Date.now() - 30_000).toISOString()),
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
    status: row.driver === 'LAN' ? (fresh && gateway ? row.status : 'OFFLINE') : 'SIMULATED', connection: row.driver === 'LAN' && fresh && gateway ? 'ONLINE' : 'OFFLINE', stale: !fresh,
    lastTelemetryAt: row.last_telemetry_at, gatewayOnline: gateway, taskOccupied: !!row.current_task_id,
    telemetry: fresh ? { deviceState: telemetry.gcodeState ?? null, progress: telemetry.progress ?? null, nozzle: telemetry.nozzle ?? null,
      bed: telemetry.bed ?? null, remainingMin: telemetry.remainingMin ?? null, firmware: telemetry.firmware ?? null,
      chamberLight: telemetry.chamberLight ?? null, hms: telemetry.hms ?? [] } : null,
  };
}

tech.get('/devices', async (c) => {
  const [rows, gateways] = await Promise.all([
    all<any>(c.env.DB, 'SELECT * FROM printers ORDER BY name'),
    all<any>(c.env.DB, 'SELECT store_id,last_seen_at FROM gateways WHERE revoked_at IS NULL'),
  ]);
  const liveByStore = new Map<string, boolean>();
  for (const gateway of gateways) liveByStore.set(gateway.store_id, (liveByStore.get(gateway.store_id) ?? false) || Date.now() - Date.parse(gateway.last_seen_at || '') < 30_000);
  const items = rows.map((row) => ({ ...printerView(row, liveByStore.get(row.store_id) ?? false), storeId: row.store_id }));
  return c.json({ items, total: items.length });
});

tech.get('/devices/:id', async (c) => {
  const row = await one<any>(c.env.DB, 'SELECT * FROM printers WHERE id=?', c.req.param('id'));
  if (!row) throw new ApiError(404, 'NOT_FOUND', '找不到这台打印机');
  const gateway = await gatewayOnline(c.env.DB, row.store_id);
  const device = { ...printerView(row, gateway), storeId: row.store_id };
  const diagnostics = {
    network: { status: 'NOT TESTED', detail: 'Cloudflare cannot probe the store LAN directly' },
    tlsIdentity: { status: 'NOT TESTED', detail: 'No live certificate diagnostic is exposed by the Gateway' },
    mqttAuth: { status: device.connection === 'ONLINE' ? 'PASS' : 'NOT TESTED', detail: device.connection === 'ONLINE' ? 'Fresh report received through the configured MQTT connection' : 'No fresh report' },
    subscribe: { status: device.connection === 'ONLINE' ? 'PASS' : 'NOT TESTED', detail: device.connection === 'ONLINE' ? 'Fresh printer telemetry is stored' : 'No fresh telemetry' },
    heartbeat: { status: gateway ? 'PASS' : 'FAIL', detail: gateway ? 'Gateway heartbeat within 30 seconds' : 'Gateway heartbeat unavailable' },
    ftps: { status: 'NOT TESTED', detail: 'No live FTPS probe is exposed by the Gateway' },
  };
  const commands = await all<any>(c.env.DB, `SELECT id,type,status,error,created_at,acked_at FROM gateway_commands
    WHERE printer_id=? ORDER BY created_at DESC LIMIT 8`, row.id);
  const events = await all<any>(c.env.DB, `SELECT 'command' AS kind, type AS event, status, COALESCE(acked_at,created_at) AS time, COALESCE(error, payload_json) AS message
    FROM gateway_commands WHERE printer_id=? ORDER BY created_at DESC LIMIT 20`, row.id);
  const safeEvents = events.map((event) => ({ ...event, message: event.kind === 'command' ? `${event.event} · ${event.status}` : event.message }));
  return c.json({ device, diagnostics, commands, events: safeEvents });
});

tech.get('/commands/:id', async (c) => {
  const command = await one<any>(c.env.DB, "SELECT id,type,status,error,created_at,acked_at,printer_id FROM gateway_commands WHERE id=? AND type='printer.light'", c.req.param('id'));
  if (!command) throw new ApiError(404, 'NOT_FOUND', '找不到设备指令');
  const printer = await one<any>(c.env.DB, 'SELECT telemetry_json,last_telemetry_at FROM printers WHERE id=?', command.printer_id);
  const telemetry = printer?.telemetry_json ? JSON.parse(printer.telemetry_json) : {};
  const requested = await one<any>(c.env.DB, 'SELECT payload_json FROM gateway_commands WHERE id=?', command.id);
  const value = JSON.parse(requested?.payload_json ?? '{}').value;
  const telemetryConfirmed = !!command.acked_at && !!printer?.last_telemetry_at && Date.parse(printer.last_telemetry_at) >= Date.parse(command.acked_at) && telemetry.chamberLight === value;
  return c.json({ ...command, telemetryConfirmed, currentLight: telemetry.chamberLight ?? null });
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
  const online = await gatewayOnline(c.env.DB, row.store_id);
  const tel = row.telemetry_json ? JSON.parse(row.telemetry_json) : {};
  if (!online || !seen) throw new ApiError(409, 'DEVICE_OFFLINE', '设备或遥测已离线/过期');
  if (row.current_task_id || !['IDLE', 'FINISH'].includes(String(tel.gcodeState ?? '').toUpperCase())) throw new ApiError(409, 'PRINTER_BUSY', '打印机正在工作，灯光控制已拒绝');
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
