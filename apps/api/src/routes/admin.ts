import { Hono } from 'hono';
import { ResolveReq, DispatchStartReq, PrinterUpsertReq, SettingsReq, ADMIN_STATUS_LABEL, humanFailure, COLORS } from '@taiyue/shared';
import { Env, Actor, one, all, stmt, now, id, bad, notFound, conflict, unprocessable, auditStmt, notifyStmt, getSettings, storeDate, storeTz, ApiError } from '../lib/core';
import { requireAuth, requireRole } from '../lib/auth';
import { encrypt, randomToken, sha256Hex, hmacHex } from '../lib/crypto';
import { loadTask, presentTask, transition, releaseStmts, itemLabel, TaskRow } from '../services/tasks';
import { ledgerStmts, runBatch } from '../services/ledger';
import { startChecks, suggestPrinter, gatewayOnline, PrinterRow, telemetryOf } from '../services/dispatch';
import { enqueueStmt, revokeGatewayStmt } from '../services/gateway';
import { listStoreAuditEvents } from '../services/audit';
import { csvCell } from '../lib/csv';
import { hubCall, invalidate, kick } from '../lib/hub';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const admin = new Hono<H>();
// 门店管理员 + 技术员（平台开发者调试：打印机、网关、调度、设置、操作记录）
admin.use('*', requireAuth(), requireRole('ADMIN', 'TECH'));
const wu = (c: any) => c.executionCtx.waitUntil.bind(c.executionCtx);
// 打印调度、打印机、网关只属于技术员（平台 root）；门店管理员看不到也调不到。
const techOnly = requireRole('TECH');
for (const path of ['/dispatch', '/dispatch/*', '/printers', '/printers/*', '/gateways', '/gateways/*', '/tasks/:id/priority', '/tasks/:id/reprepare']) admin.use(path, techOnly);
const PRINT_SETTING_KEYS = ['printMode', 'printStartFrom', 'printStartTo'];

// ---------- 今天（管理员首页）----------
admin.get('/today', async (c) => {
  const a = c.get('actor'); const db = c.env.DB;
  const n = async (sql: string, ...args: unknown[]) => (await one<{ n: number }>(db, sql, ...args))?.n ?? 0;
  const tz = await storeTz(db, a.storeId);
  const dayStart = new Date(`${storeDate(tz).iso}T00:00:00${tz === 'Asia/Shanghai' || tz === 'Asia/Singapore' ? '+08:00' : 'Z'}`).toISOString();
  const printMode = (await getSettings(db)).printMode;
  const body: any = {
    timezone: tz,
    printMode,
    todo: {
      ready: printMode === 'MANUAL' ? 0 : await n("SELECT COUNT(*) AS n FROM print_tasks WHERE store_id=? AND status='READY'", a.storeId),
      newOrders: printMode === 'MANUAL' ? await n("SELECT COUNT(*) AS n FROM print_tasks WHERE store_id=? AND status IN ('QUEUED','PREPARING','READY')", a.storeId) : 0,
      printingOrders: printMode === 'MANUAL' ? await n("SELECT COUNT(*) AS n FROM print_tasks WHERE store_id=? AND status IN ('STARTING','PRINTING','PAUSED')", a.storeId) : 0,
      problems: await n("SELECT COUNT(*) AS n FROM print_tasks WHERE store_id=? AND (status='EXCEPTION' OR cancel_requested_at IS NOT NULL AND status IN ('STARTING','PRINTING','PAUSED') OR id IN (SELECT task_id FROM issues WHERE status='OPEN'))", a.storeId),
      bedClear: printMode === 'MANUAL' ? 0 : await n('SELECT COUNT(*) AS n FROM printers WHERE store_id=? AND needs_bed_clear=1', a.storeId),
      pickup: await n("SELECT COUNT(*) AS n FROM print_tasks WHERE store_id=? AND status='COMPLETED'", a.storeId),
      needFile: await n("SELECT COUNT(*) AS n FROM models m JOIN users u ON u.id=m.created_by WHERE m.status='NEEDS_FILE' AND u.store_id=?", a.storeId),
      absent: await n(`SELECT COUNT(*) AS n FROM (SELECT l.user_id, MAX(l.created_at) AS last FROM point_ledger l JOIN users u ON u.id=l.user_id
        WHERE u.store_id=? AND u.role='STUDENT' AND u.status='ACTIVE' AND l.kind IN ('GRANT','DEDUCT') AND NOT EXISTS (SELECT 1 FROM point_ledger r WHERE r.reverses_id=l.id)
        GROUP BY l.user_id HAVING last < ?)`, a.storeId, new Date(Date.now() - (await getSettings(db)).absentAlertDays * 86400_000).toISOString()),
      absentDays: (await getSettings(db)).absentAlertDays,
    },
    stats: {
      created: await n('SELECT COUNT(*) AS n FROM print_tasks WHERE store_id=? AND created_at >= ?', a.storeId, dayStart),
      finished: await n('SELECT COUNT(*) AS n FROM print_tasks WHERE store_id=? AND finished_at >= ?', a.storeId, dayStart),
      granted: await n("SELECT COALESCE(SUM(l.amount),0) AS n FROM point_ledger l JOIN users u ON u.id=l.user_id WHERE u.store_id=? AND l.kind='GRANT' AND l.created_at >= ?", a.storeId, dayStart),
      printersBusy: await n("SELECT COUNT(*) AS n FROM printers WHERE store_id=? AND status IN ('PRINTING','RESERVED','PAUSED')", a.storeId),
      printersTotal: await n('SELECT COUNT(*) AS n FROM printers WHERE store_id=? AND maintenance=0', a.storeId),
    },
    gatewayOnline: await gatewayOnline(db, a.storeId),
  };
  // 今天的课：管理员一眼看到几点哪个班、点完名没有
  const dayEnd = new Date(Date.parse(dayStart) + 86400_000).toISOString();
  body.lessons = await all<any>(db, `SELECT s.id,s.starts_at AS startsAt,s.ends_at AS endsAt,s.status,COALESCE(c.name,u.display_name) AS name,
      (SELECT COUNT(*) FROM lesson_roster r WHERE r.lesson_session_id=s.id AND r.store_id=s.store_id) AS roster,
      (SELECT COUNT(*) FROM lesson_roster r WHERE r.lesson_session_id=s.id AND r.store_id=s.store_id AND r.attendance_status IN ('PRESENT','MAKEUP')) AS present
    FROM lesson_sessions s LEFT JOIN classes c ON c.id=s.class_id AND c.store_id=s.store_id LEFT JOIN users u ON u.id=s.student_id AND u.store_id=s.store_id
    WHERE s.store_id=? AND s.status<>'CANCELLED' AND s.starts_at>=? AND s.starts_at<? ORDER BY s.starts_at LIMIT 50`, a.storeId, dayStart, dayEnd);
  if (a.role !== 'TECH') { // 门店管理员看不到任何打印/设备信息
    delete body.printMode; delete body.gatewayOnline; delete body.todo.ready; delete body.todo.bedClear; delete body.todo.newOrders; delete body.todo.printingOrders;
    delete body.stats.printersBusy; delete body.stats.printersTotal;
  }
  return c.json(body);
});

// ---------- 开店清单：新店第一次用，按真实数据判断每一步做没做 ----------
admin.get('/setup', async (c) => {
  const a = c.get('actor'); const db = c.env.DB;
  const n = async (sql: string, ...args: unknown[]) => (await one<{ n: number }>(db, sql, ...args))?.n ?? 0;
  const classes = await n("SELECT COUNT(*) AS n FROM classes WHERE store_id=? AND status='ACTIVE'", a.storeId);
  const teachers = await n("SELECT COUNT(DISTINCT m.user_id) AS n FROM class_members m JOIN users u ON u.id=m.user_id WHERE u.store_id=? AND m.member_role='TEACHER' AND u.status='ACTIVE'", a.storeId);
  const students = await n("SELECT COUNT(*) AS n FROM users WHERE store_id=? AND role='STUDENT' AND status='ACTIVE'", a.storeId);
  const fonts = await n('SELECT COUNT(*) AS n FROM fonts');
  const handles = await n("SELECT COUNT(*) AS n FROM models WHERE kind='HANDLE' AND status='LISTED'");
  const gateway = await n('SELECT COUNT(*) AS n FROM gateways WHERE store_id=? AND revoked_at IS NULL AND last_seen_at IS NOT NULL', a.storeId);
  const printers = await n('SELECT COUNT(*) AS n FROM printers WHERE store_id=?', a.storeId);
  // 人工打印不连打印机，不用装网关和加打印机
  const manual = (await getSettings(db)).printMode === 'MANUAL';
  const steps = [
    { id: 'classes', done: classes > 0, count: classes },
    { id: 'teachers', done: teachers > 0, count: teachers },
    { id: 'students', done: students > 0, count: students },
    { id: 'handles', done: handles > 0, count: handles },
    { id: 'fonts', done: fonts > 0, count: fonts },
    { id: 'gateway', done: gateway > 0, count: gateway },
    { id: 'printers', done: printers > 0, count: printers },
  ].filter((x) => !['gateway', 'printers'].includes(x.id));   // 网关、打印机是技术员（平台）的事，门店开店清单不出现
  return c.json({ steps, done: steps.filter((x) => x.done).length, total: steps.length, printMode: manual ? 'MANUAL' : 'AUTO' });
});

// ---------- 打印 · 调度（A-06）----------
admin.get('/dispatch', async (c) => {
  const a = c.get('actor'); const db = c.env.DB;
  const tab = c.req.query('tab') ?? 'ready';
  const printers = await all<PrinterRow>(db, 'SELECT * FROM printers WHERE store_id=? ORDER BY name', a.storeId);
  const online = await gatewayOnline(db, a.storeId);
  const statuses: Record<string, string> = { ready: "'QUEUED','PREPARING','READY'", printing: "'STARTING','PRINTING','PAUSED'", done: "'COMPLETED'", all: "'PENDING_REVIEW','QUEUED','PREPARING','READY','STARTING','PRINTING','PAUSED','COMPLETED','PICKED_UP','EXCEPTION','CANCELLED','REJECTED','CLOSED'" };
  let rows: (TaskRow & { student_name: string })[];
  if (tab === 'problem') {
    rows = await all(db, `SELECT t.*, u.display_name AS student_name FROM print_tasks t JOIN users u ON u.id=t.student_id AND u.store_id=t.store_id WHERE t.store_id=? AND (t.status='EXCEPTION'
      OR (t.cancel_requested_at IS NOT NULL AND t.status IN ('STARTING','PRINTING','PAUSED')) OR t.id IN (SELECT task_id FROM issues WHERE status='OPEN')) ORDER BY t.status_changed_at DESC`, a.storeId);
  } else {
    rows = await all(db, `SELECT t.*, u.display_name AS student_name FROM print_tasks t JOIN users u ON u.id=t.student_id AND u.store_id=t.store_id WHERE t.store_id=? AND t.status IN (${statuses[tab] ?? statuses.ready})
      ORDER BY t.queue_priority DESC, t.created_at ${tab === 'all' || tab === 'done' ? 'DESC' : 'ASC'} LIMIT 200`, a.storeId);
  }
  const items = [];
  for (const t of rows) {
    let suggestion = null;
    if (t.status === 'READY') {
      const s = await suggestPrinter(c.env, t, printers, online);
      if (s) suggestion = { printerId: s.printer.id, printerName: s.printer.name, ok: s.checks.every((x) => x.ok), problem: s.checks.find((x) => !x.ok) ?? null };
    }
    const issues = tab === 'problem' ? await all(db, "SELECT i.id, i.type, i.description, u.display_name AS reporter, i.created_at AS createdAt FROM issues i JOIN users u ON u.id=i.reporter_id AND u.store_id=? WHERE i.task_id=? AND i.status='OPEN'", t.store_id, t.id) : [];
    items.push(presentTask(t, a.role, { studentName: t.student_name, suggestion, issues, failureText: t.failure_code ? humanFailure(t.failure_code) : null, adminStatus: ADMIN_STATUS_LABEL[t.status] }));
  }
  const counts = await one<any>(db, `SELECT SUM(status IN ('QUEUED','PREPARING','READY')) AS ready, SUM(status IN ('STARTING','PRINTING','PAUSED')) AS printing,
     SUM(status='EXCEPTION' OR (cancel_requested_at IS NOT NULL AND status IN ('STARTING','PRINTING','PAUSED')) OR id IN (SELECT task_id FROM issues WHERE status='OPEN')) AS problem,
     SUM(status='COMPLETED') AS done FROM print_tasks WHERE store_id=?`, a.storeId);
  return c.json({ items, counts, gatewayOnline: online, printers: printers.map(presentPrinter) });
});

admin.post('/dispatch/check', async (c) => {
  const a = c.get('actor');
  const { taskId, printerId } = await c.req.json<{ taskId: string; printerId: string }>();
  const t = await loadTask(c.env.DB, taskId, a.storeId);
  const p = await one<PrinterRow>(c.env.DB, 'SELECT * FROM printers WHERE id=? AND store_id=?', printerId, a.storeId);
  if (!p) throw notFound();
  return c.json(await startChecks(c.env, t, p, await gatewayOnline(c.env.DB, a.storeId)));
});

admin.post('/dispatch/start', async (c) => {
  const a = c.get('actor');
  const b = DispatchStartReq.parse(await c.req.json());
  const r = await hubCall(c.env, a.storeId, '/start', { taskId: b.taskId, printerId: b.printerId, actorId: a.id });
  const body = await r.json<any>();
  if (!r.ok) throw new ApiError(r.status, body.code ?? 'START_FAILED', body.message ?? '没能开始', body.details);
  return c.json(body);
});

admin.post('/tasks/:id/priority', async (c) => {
  const a = c.get('actor'), taskId = c.req.param('id');
  const { priority } = await c.req.json<{ priority: number }>();
  await loadTask(c.env.DB, taskId, a.storeId);
  await c.env.DB.batch([stmt(c.env.DB, 'UPDATE print_tasks SET queue_priority=?, updated_at=? WHERE id=? AND store_id=?', Math.round(priority), now(), taskId, a.storeId),
    auditStmt(c.env.DB, a.id, 'task.priority', 'print_task', taskId, { priority })]);
  return c.json({ ok: true });
});

admin.post('/tasks/:id/reprepare', async (c) => {
  const a = c.get('actor');
  const t = await loadTask(c.env.DB, c.req.param('id'), a.storeId);
  if (t.status !== 'READY') throw conflict('只有待开始的打印可以重新准备');
  const { preparePayload } = await import('../services/gateway');
  await transition(c.env.DB, t, 'prepare', { type: 'USER', id: a.id }, { note: '重新准备打印文件', extra: [enqueueStmt(c.env.DB, 'task.prepare', await preparePayload(c.env, t), { storeId: a.storeId, taskId: t.id, dedupe: `prepare:${t.id}:${t.revision + 1}` })] });
  kick(c.env, a.storeId, wu(c));
  return c.json({ ok: true });
});

// ---------- 有问题（A-08）----------
admin.post('/tasks/:id/resolve', async (c) => {
  const a = c.get('actor'); const db = c.env.DB;
  const b = ResolveReq.parse(await c.req.json());
  const t = await loadTask(db, c.req.param('id'), a.storeId);
  const openIssues = await all<{ id: string }>(db, "SELECT id FROM issues WHERE task_id=? AND status='OPEN'", t.id);
  const closeIssues = openIssues.map((i) => stmt(db, "UPDATE issues SET status='RESOLVED', resolution_note=?, resolved_by=?, resolved_at=? WHERE id=?", `${b.action}${b.note ? `：${b.note}` : ''}`, a.id, now(), i.id));
  const label = itemLabel(t);
  const reprintStmts = () => {
    const nid = id(), ts = now();
    return [stmt(db, `INSERT INTO print_tasks (id, task_no, store_id, student_id, created_by, created_by_role, handle_model_id, handle_color, base_design_id, base_color, snapshot_json, quantity, handle_points, base_points, points_total, rule_version, status, reprint_of, queue_priority, status_changed_at, created_at, updated_at)
      SELECT ?, task_no || '-R' || (SELECT COUNT(*) + 1 FROM print_tasks WHERE reprint_of = ?), store_id, student_id, ?, 'ADMIN', handle_model_id, handle_color, base_design_id, base_color, snapshot_json, quantity, 0, 0, 0, rule_version, 'QUEUED', id, 10, ?, ?, ? FROM print_tasks WHERE id=?`,
      nid, t.id, a.id, ts, ts, ts, t.id),
      stmt(db, 'INSERT INTO task_events (id, task_id, from_status, to_status, actor_type, actor_id, note, created_at) VALUES (?,?,?,?,?,?,?,?)', id(), nid, null, 'QUEUED', 'USER', a.id, `重新打印（${t.task_no}），不再扣分`, ts)];
  };
  const note = b.note ? `：${b.note}` : '';
  if (t.status === 'EXCEPTION') {
    let extra: D1PreparedStatement[] = []; let resolution = 'CLOSED';
    if (b.action === 'reprint') { extra = [...(t.captured ? [] : releaseStmts(db, t, a.id)), ...reprintStmts()]; resolution = 'REPRINTED'; }
    else if (b.action === 'refund') { extra = t.captured ? ledgerStmts(db, t.student_id, 'REFUND', t.points_total, { taskId: t.id, actorId: a.id, reason: label, key: `task:${t.id}:refund` }) : releaseStmts(db, t, a.id); resolution = 'REFUNDED'; }
    else { if (!b.note) throw bad('写一句原因'); extra = t.captured ? [] : releaseStmts(db, t, a.id); }
    await transition(db, t, 'resolve', { type: 'USER', id: a.id }, { set: { resolution }, note: `管理员处理：${{ reprint: '重新打印', refund: '退回积分', close: '就这样结束' }[b.action]}${note}`,
      extra: [...extra, ...closeIssues, auditStmt(db, a.id, `task.resolve.${b.action}`, 'print_task', t.id, b)] });
  } else if (t.status === 'COMPLETED' || t.status === 'PICKED_UP') {
    if (!openIssues.length) throw conflict('这个打印没有待处理的问题');
    let extra: D1PreparedStatement[] = [];
    if (b.action === 'reprint') extra = reprintStmts();
    if (b.action === 'refund') { if (!t.captured) throw conflict('这个打印没有扣过分'); extra = ledgerStmts(db, t.student_id, 'REFUND', t.points_total, { taskId: t.id, actorId: a.id, reason: label, key: `task:${t.id}:refund` }); }
    if (b.action === 'close' && !b.note) throw bad('写一句原因');
    await runBatch(db, [...extra, ...closeIssues, stmt(db, 'INSERT INTO task_events (id, task_id, from_status, to_status, actor_type, actor_id, note, created_at) VALUES (?,?,?,?,?,?,?,?)', id(), t.id, t.status, t.status, 'USER', a.id, `处理问题：${b.action}${note}`, now()),
      auditStmt(db, a.id, `issue.resolve.${b.action}`, 'print_task', t.id, b)], { duplicate: '这个打印已经退过分了' });
  } else throw conflict('现在不能这样处理');
  invalidate(c.env, a.storeId, { users: [t.student_id], roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'wallet', 'dispatch', 'today'] }, wu(c));
  if (b.action === 'reprint') kick(c.env, a.storeId, wu(c));
  return c.json({ ok: true });
});

/** 打印中的取消申请：stop = 停止打印（之后在「有问题」里退分）；continue = 继续打印并告诉学生 */
admin.post('/tasks/:id/cancel-request', async (c) => {
  const a = c.get('actor'); const db = c.env.DB;
  const { decision } = await c.req.json<{ decision: 'stop' | 'continue' }>();
  const t = await loadTask(db, c.req.param('id'), a.storeId);
  if (!t.cancel_requested_at) throw conflict('没有取消申请');
  if (decision === 'continue') {
    await db.batch([stmt(db, 'UPDATE print_tasks SET cancel_requested_at=NULL, updated_at=? WHERE id=?', now(), t.id),
      auditStmt(db, a.id, 'task.cancel_request.continue', 'print_task', t.id)]);
  } else {
    if (!t.printer_id) {
      // 人工打印没有打印机：直接转到「有问题」，再选退分
      await transition(db, t, 'fail', { type: 'USER', id: a.id }, { set: { failure_code: 'STOPPED_BY_ADMIN', failure_detail: '老师申请取消，技术员停下了' }, note: '按老师的取消申请停下了', extra: [auditStmt(db, a.id, 'task.cancel_request.stop', 'print_task', t.id)] });
      invalidate(c.env, a.storeId, { users: [t.student_id], roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'orders', 'today'] }, wu(c));
      return c.json({ ok: true });
    }
    await db.batch([enqueueStmt(db, 'printer.stop', { printerId: t.printer_id, taskId: t.id, code: 'STOPPED_BY_ADMIN' }, { storeId: a.storeId, taskId: t.id, printerId: t.printer_id, dedupe: `stop:${t.id}:${Date.now()}` }),
      auditStmt(db, a.id, 'task.cancel_request.stop', 'print_task', t.id)]);
    kick(c.env, a.storeId, wu(c));
  }
  invalidate(c.env, a.storeId, { users: [t.student_id], roles: ['ADMIN'], keys: ['tasks', 'dispatch'] }, wu(c));
  return c.json({ ok: true });
});

// ---------- 打印机（A-07）----------
function presentPrinter(p: PrinterRow) {
  const tel = telemetryOf(p);
  return { id: p.id, name: p.name, model: p.model, serial: p.serial, lanIp: p.lan_ip, driver: p.driver, gatewayId: p.gateway_id ?? null, status: p.status, maintenance: !!p.maintenance, maintenanceNote: p.maintenance_note,
    needsBedClear: !!p.needs_bed_clear, currentTaskId: p.current_task_id, lastTelemetryAt: p.last_telemetry_at, hasAccessCode: !!p.access_code_enc,
    telemetry: { progress: tel.progress, remainingMin: tel.remainingMin, nozzle: tel.nozzle, bed: tel.bed, ams: tel.ams ?? [], hms: tel.hms ?? [], gcodeState: tel.gcodeState, firmware: tel.firmware } };
}
admin.get('/printers', async (c) => {
  const a = c.get('actor');
  const settings = await getSettings(c.env.DB);
  const ps = await all<PrinterRow & { task_label?: string }>(c.env.DB, 'SELECT * FROM printers WHERE store_id=? ORDER BY name', a.storeId);
  const out = [];
  for (const p of ps) {
    let job = null;
    if (p.current_task_id) { const t = await one<TaskRow & { student_name: string }>(c.env.DB, 'SELECT t.*, u.display_name AS student_name FROM print_tasks t JOIN users u ON u.id=t.student_id AND u.store_id=t.store_id WHERE t.id=? AND t.store_id=?', p.current_task_id, a.storeId); if (t) job = { id: t.id, label: `${t.student_name}的${itemLabel(t)}`, progress: t.progress, remainingMin: t.remaining_min, status: t.status }; }
    const last = p.needs_bed_clear ? await one<TaskRow>(c.env.DB, 'SELECT * FROM print_tasks WHERE printer_id=? AND store_id=? AND finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1', p.id, a.storeId) : null;
    out.push({ ...presentPrinter(p), job, lastJobLabel: last ? itemLabel(last) : null });
  }
  const gatewayRows = await all<{ id: string; name: string; version: string | null; lastSeenAt: string | null; revokedAt: string | null }>(c.env.DB,
    'SELECT id, name, version, last_seen_at AS lastSeenAt, revoked_at AS revokedAt FROM gateways WHERE store_id=?', a.storeId);
  const gateways = gatewayRows.map((gateway) => ({ ...gateway,
    online: !gateway.revokedAt && !!gateway.lastSeenAt && Date.now() - Date.parse(gateway.lastSeenAt) < 30_000 }));
  return c.json({ items: out, gatewayOnline: gateways.some((gateway) => gateway.online), telemetryFreshSeconds: settings.telemetryFreshSeconds, timezone: await storeTz(c.env.DB, a.storeId),
    gateways, colors: COLORS });
});

admin.post('/printers', async (c) => {
  const a = c.get('actor');
  const b = PrinterUpsertReq.parse(await c.req.json());
  const gateway = await one<{ id: string }>(c.env.DB, 'SELECT id FROM gateways WHERE id=? AND store_id=? AND revoked_at IS NULL', b.gatewayId, a.storeId);
  if (!gateway) throw bad('请先选择当前门店的有效网关', 'GATEWAY_NOT_FOUND');
  const pid = id();
  try {
    await c.env.DB.batch([stmt(c.env.DB, 'INSERT INTO printers (id, store_id, name, serial, lan_ip, access_code_enc, driver, gateway_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      pid, a.storeId, b.name, b.serial, b.lanIp, b.accessCode ? await encrypt(c.env.DATA_KEY, b.accessCode) : null, b.driver, gateway.id, now(), now()),
      enqueueStmt(c.env.DB, 'config.reload', {}, { storeId: a.storeId, printerId: pid, dedupe: `reload:${pid}` }), auditStmt(c.env.DB, a.id, 'printer.create', 'printer', pid, { ...b, accessCode: b.accessCode ? '***' : null })]);
  } catch (e) { if (/UNIQUE/.test(String(e))) throw unprocessable('这个序列号已经加过了'); throw e; }
  kick(c.env, a.storeId, wu(c));
  return c.json({ id: pid });
});

admin.patch('/printers/:id', async (c) => {
  const a = c.get('actor');
  const b = PrinterUpsertReq.partial().parse(await c.req.json());
  const p = await one<PrinterRow>(c.env.DB, 'SELECT * FROM printers WHERE id=? AND store_id=?', c.req.param('id'), a.storeId);
  if (!p) throw notFound();
  if (b.gatewayId && !await one(c.env.DB, 'SELECT id FROM gateways WHERE id=? AND store_id=? AND revoked_at IS NULL', b.gatewayId, a.storeId)) throw bad('请先选择当前门店的有效网关', 'GATEWAY_NOT_FOUND');
  await c.env.DB.batch([stmt(c.env.DB, 'UPDATE printers SET name=COALESCE(?,name), serial=COALESCE(?,serial), lan_ip=COALESCE(?,lan_ip), driver=COALESCE(?,driver), gateway_id=COALESCE(?,gateway_id), access_code_enc=COALESCE(?,access_code_enc), updated_at=? WHERE id=? AND store_id=?',
    b.name ?? null, b.serial ?? null, b.lanIp ?? null, b.driver ?? null, b.gatewayId ?? null, b.accessCode ? await encrypt(c.env.DATA_KEY, b.accessCode) : null, now(), p.id, a.storeId),
    enqueueStmt(c.env.DB, 'config.reload', {}, { storeId: a.storeId, printerId: p.id, dedupe: `reload:${p.id}:${Date.now()}` }), auditStmt(c.env.DB, a.id, 'printer.update', 'printer', p.id, { ...b, accessCode: b.accessCode ? '***' : undefined })]);
  kick(c.env, a.storeId, wu(c));
  return c.json({ ok: true });
});

admin.post('/printers/:id/:action{maintenance|available|bed-clear|pause|resume|stop}', async (c) => {
  const a = c.get('actor'); const db = c.env.DB;
  const action = c.req.param('action');
  const p = await one<PrinterRow>(db, 'SELECT * FROM printers WHERE id=? AND store_id=?', c.req.param('id'), a.storeId);
  if (!p) throw notFound();
  const stmts: D1PreparedStatement[] = [];
  if (action === 'maintenance') {
    if (p.current_task_id) throw conflict('正在打印，先停止或等打完');
    const { note } = await c.req.json<{ note?: string }>().catch(() => ({ note: undefined }));
    stmts.push(stmt(db, "UPDATE printers SET maintenance=1, maintenance_note=?, status='MAINTENANCE', updated_at=? WHERE id=? AND store_id=?", note ?? null, now(), p.id, a.storeId));
  } else if (action === 'available') {
    stmts.push(stmt(db, "UPDATE printers SET maintenance=0, maintenance_note=NULL, status=CASE WHEN needs_bed_clear=1 THEN 'NEEDS_BED_CLEAR' ELSE 'IDLE' END, updated_at=? WHERE id=? AND store_id=?", now(), p.id, a.storeId));
  } else if (action === 'bed-clear') {
    if (p.current_task_id) throw conflict('正在打印，不能清台');
    stmts.push(stmt(db, "UPDATE printers SET needs_bed_clear=0, status=CASE WHEN maintenance=1 THEN 'MAINTENANCE' WHEN status IN ('NEEDS_BED_CLEAR','ERROR') THEN 'IDLE' ELSE status END, bed_clear_confirmed_at=?, bed_clear_confirmed_by=?, updated_at=? WHERE id=? AND store_id=?", now(), a.id, now(), p.id, a.storeId));
  } else {
    if (!p.current_task_id) throw conflict('现在没有在打印');
    stmts.push(enqueueStmt(db, `printer.${action}`, { printerId: p.id, taskId: p.current_task_id, code: action === 'stop' ? 'STOPPED_BY_ADMIN' : undefined }, { storeId: a.storeId, printerId: p.id, taskId: p.current_task_id, dedupe: `${action}:${p.id}:${Date.now()}` }));
  }
  stmts.push(auditStmt(db, a.id, `printer.${action}`, 'printer', p.id));
  await db.batch(stmts);
  kick(c.env, a.storeId, wu(c));
  invalidate(c.env, a.storeId, { roles: ['ADMIN'], keys: ['printers', 'dispatch', 'today'] }, wu(c));
  return c.json({ ok: true });
});

// ---------- 网关 ----------
admin.post('/gateways', async (c) => {
  const a = c.get('actor');
  const { name } = await c.req.json<{ name: string }>();
  const token = `tyg_${randomToken(32)}`;
  const gid = id();
  const signKey = await hmacHex(token, 'taiyue-cmd');
  await c.env.DB.batch([stmt(c.env.DB, 'INSERT INTO gateways (id, store_id, name, token_hash, sign_key_enc, created_at) VALUES (?,?,?,?,?,?)', gid, a.storeId, name || '门店网关', await sha256Hex(token), await encrypt(c.env.DATA_KEY, signKey), now()),
    auditStmt(c.env.DB, a.id, 'gateway.create', 'gateway', gid)]);
  return c.json({ id: gid, token, note: '令牌只显示这一次，请写到网关的 /etc/taiyue-gateway/token' });
});
admin.post('/gateways/:id/revoke', async (c) => {
  const a = c.get('actor'), gatewayId = c.req.param('id'), db = c.env.DB;
  if (!await one(db, 'SELECT id FROM gateways WHERE id=? AND store_id=?', gatewayId, a.storeId)) throw notFound();
  await db.batch([revokeGatewayStmt(db, gatewayId, a.storeId), auditStmt(db, a.id, 'gateway.revoke', 'gateway', gatewayId)]);
  return c.json({ ok: true });
});

// ---------- 设置 ----------
const visibleSettings = (role: string, all: Record<string, unknown>) => role === 'TECH' ? all : Object.fromEntries(Object.entries(all).filter(([k]) => !PRINT_SETTING_KEYS.includes(k)));
admin.get('/settings', async (c) => c.json(visibleSettings(c.get('actor').role, await getSettings(c.env.DB) as any)));
admin.put('/settings', async (c) => {
  const a = c.get('actor');
  const b = SettingsReq.parse(await c.req.json());
  const current = await getSettings(c.env.DB);
  const stmts = Object.entries(b).filter(([k, v]) => v !== undefined && (a.role === 'TECH' || !PRINT_SETTING_KEYS.includes(k))).map(([k, v]) => stmt(c.env.DB, 'INSERT INTO settings (key, value_json, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at', k, JSON.stringify(v), a.id, now()));
  if (a.role === 'TECH' && b.printMode !== undefined) {
    const nextModules = { ...current.modules, autoPrint: b.printMode === 'AUTO' };
    stmts.push(stmt(c.env.DB, 'INSERT INTO settings (key, value_json, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=excluded.updated_at', 'modules', JSON.stringify(nextModules), a.id, now()));
  }
  stmts.push(auditStmt(c.env.DB, a.id, 'settings.update', 'settings', null, b));
  await c.env.DB.batch(stmts);
  return c.json(visibleSettings(a.role, await getSettings(c.env.DB) as any));
});

// ---------- 数据（A-10）----------
function filters(q: Record<string, string>, storeId: string) {
  const from = q.from ?? new Date(Date.now() - 30 * 86400_000).toISOString();
  const to = q.to ?? new Date(Date.now() + 86400_000).toISOString();
  let where = 't.store_id=? AND t.created_at >= ? AND t.created_at < ?'; const args: unknown[] = [storeId, from, to];
  if (q.classId) { where += " AND t.student_id IN (SELECT m.user_id FROM class_members m JOIN classes c ON c.id=m.class_id WHERE m.class_id=? AND m.member_role='STUDENT' AND c.store_id=t.store_id)"; args.push(q.classId); }
  if (q.studentId) { where += ' AND t.student_id=?'; args.push(q.studentId); }
  if (q.printerId) { where += ' AND t.printer_id=?'; args.push(q.printerId); }
  return { where, args, from, to };
}
admin.get('/reports/summary', async (c) => {
  const a = c.get('actor'); const db = c.env.DB; const q = c.req.query();
  const f = filters(q, a.storeId);
  const k = await one<any>(db, `SELECT COUNT(*) AS tasks, SUM(status IN ('COMPLETED','PICKED_UP')) AS finished, SUM(status='EXCEPTION' OR resolution IS NOT NULL) AS problems FROM print_tasks t WHERE ${f.where}`, ...f.args);
  let lw = "u.store_id=? AND l.created_at >= ? AND l.created_at < ?"; const la: unknown[] = [a.storeId, f.from, f.to];
  if (q.classId) { lw += " AND l.user_id IN (SELECT m.user_id FROM class_members m JOIN classes c ON c.id=m.class_id WHERE m.class_id=? AND m.member_role='STUDENT' AND c.store_id=u.store_id)"; la.push(q.classId); }
  if (q.studentId) { lw += ' AND l.user_id=?'; la.push(q.studentId); }
  const pts = await one<any>(db, `SELECT COALESCE(SUM(CASE WHEN l.kind='GRANT' THEN l.amount END),0) AS granted, COALESCE(-SUM(CASE WHEN l.kind='CAPTURE' THEN l.amount END),0) - COALESCE(SUM(CASE WHEN l.kind='REFUND' THEN l.amount END),0) AS spent
    FROM point_ledger l JOIN users u ON u.id=l.user_id WHERE ${lw}`, ...la);
  const daily = await all(db, `SELECT substr(t.created_at,1,10) AS day, COUNT(*) AS n FROM print_tasks t WHERE ${f.where} GROUP BY day ORDER BY day`, ...f.args);
  const hot = await all(db, `SELECT m.title, COUNT(*) AS n FROM print_tasks t JOIN models m ON m.id=t.handle_model_id WHERE ${f.where} GROUP BY m.id ORDER BY n DESC LIMIT 5`, ...f.args);
  const util = await all(db, `SELECT p.name, COALESCE(SUM((julianday(COALESCE(t.finished_at, datetime('now'))) - julianday(t.started_at)) * 24), 0) AS hours FROM printers p
    LEFT JOIN print_tasks t ON t.printer_id=p.id AND t.store_id=p.store_id AND t.started_at IS NOT NULL AND t.started_at >= ? AND t.started_at < ? WHERE p.store_id=? GROUP BY p.id ORDER BY p.name`, f.from, f.to, a.storeId);
  const days = Math.max(1, (Date.parse(f.to) - Date.parse(f.from)) / 86400_000);
  return c.json({ kpi: { tasks: k?.tasks ?? 0, finished: k?.finished ?? 0, problems: k?.problems ?? 0, granted: pts?.granted ?? 0, spent: pts?.spent ?? 0 }, daily, hot,
    utilization: util.map((u: any) => ({ name: u.name, hours: Math.round(u.hours * 10) / 10, pct: Math.min(100, Math.round((u.hours / (days * 11)) * 100)) })) });
});
admin.get('/reports/export', async (c) => {
  const a = c.get('actor'); const f = filters(c.req.query(), a.storeId);
  if (!Number.isFinite(Date.parse(f.from)) || !Number.isFinite(Date.parse(f.to)) || Date.parse(f.from) >= Date.parse(f.to)) {
    return c.json({ code: 'INVALID_RANGE', message: '导出时间范围无效' }, 400);
  }
  const rows = await all<any>(c.env.DB, `SELECT t.task_no, u.display_name, u.login, t.status, t.quantity, t.points_total, t.created_at, t.started_at, t.finished_at, t.picked_up_at, p.name AS printer, t.snapshot_json
    FROM print_tasks t JOIN users u ON u.id=t.student_id AND u.store_id=t.store_id LEFT JOIN printers p ON p.id=t.printer_id AND p.store_id=t.store_id WHERE ${f.where} ORDER BY t.created_at LIMIT 50001`, ...f.args);
  if (rows.length > 50_000) return c.json({ code: 'EXPORT_TOO_LARGE', message: '记录超过导出上限，请缩短时间范围后重试' }, 413);
  const lines = ['任务号,学生,学号,状态,物品,套数,积分,提交时间,开始时间,完成时间,取件时间,打印机'];
  for (const r of rows) { const s = JSON.parse(r.snapshot_json); lines.push([r.task_no, r.display_name, r.login, ADMIN_STATUS_LABEL[r.status as keyof typeof ADMIN_STATUS_LABEL], `${s.handle.title}${s.base ? '+底座' : ''}`, r.quantity, r.points_total, r.created_at, r.started_at, r.finished_at, r.picked_up_at, r.printer].map(csvCell).join(',')); }
  await c.env.DB.batch([auditStmt(c.env.DB, a.id, 'data.export', 'print_tasks', null, { from: f.from, to: f.to, rowCount: rows.length }, c.req.header('cf-connecting-ip'))]);
  return new Response('﻿' + lines.join('\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="taiyue-tasks.csv"` } });
});

// 门店管理员只看门店自己的操作；打印机、网关、订单处理、技术员账号这些只给技术员看
admin.get('/audit', async (c) => {
  const store = c.get('actor').role !== 'TECH'
    ? ` WHERE a.entity_type NOT IN ('printer','gateway') AND a.action NOT LIKE 'order.%' AND a.action NOT LIKE 'tech.%' AND a.action NOT LIKE 'dispatch%' AND a.action NOT IN ('task.priority','task.reprepare','task.cancel_request.stop','task.cancel_request.continue','setup.tech')
       AND COALESCE(u.role,'') <> 'TECH'` : '';
  return c.json({ items: await all(c.env.DB, `SELECT a.action, a.entity_type AS entityType, a.entity_id AS entityId, a.detail_json AS detail, a.created_at AS createdAt, u.display_name AS actor FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id${store} ORDER BY a.created_at DESC LIMIT 200`) });
});

export { presentPrinter };
