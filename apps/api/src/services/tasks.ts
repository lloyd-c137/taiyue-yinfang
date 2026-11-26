import { nextStatus, TaskEvent, TaskStatus, PricingRule, DEFAULT_RULE, handlePointsFor, basePointsFor, quote, SealDesign, colorById, sealText, FRIENDLY_LABEL, friendlyStatus } from '@taiyue/shared';
import { Env, one, all, stmt, id, now, conflict, unprocessable, notFound, bad, auditStmt, notifyStmt, getSettings, storeDate, storeTz, Actor } from '../lib/core';
import { ledgerStmts, guard, runBatch } from './ledger';

export interface TaskRow {
  id: string; task_no: string; store_id: string; student_id: string; created_by: string; created_by_role: string;
  handle_model_id: string; handle_color: string; base_design_id: string | null; base_color: string | null;
  snapshot_json: string; quantity: number; handle_points: number; base_points: number; points_total: number; rule_version: number;
  status: TaskStatus; captured: number; review_required: number; printer_id: string | null; artifact_key: string | null; proof_key: string | null;
  progress: number; remaining_min: number | null; started_at: string | null; finished_at: string | null; pickup_code: string | null;
  picked_up_at: string | null; picked_up_by: string | null; cancel_requested_at: string | null; failure_code: string | null; failure_detail: string | null;
  resolution: string | null; reprint_of: string | null; revision: number; status_changed_at: string; created_at: string; est_seconds: number | null;
}

export async function currentRule(db: D1Database): Promise<{ version: number; rule: PricingRule }> {
  const r = await one<{ version: number; rules_json: string }>(db, 'SELECT version, rules_json FROM pricing_rules ORDER BY version DESC LIMIT 1');
  return r ? { version: r.version, rule: JSON.parse(r.rules_json) } : { version: 0, rule: DEFAULT_RULE };
}

export async function loadTask(db: D1Database, taskId: string) {
  const t = await one<TaskRow>(db, 'SELECT * FROM print_tasks WHERE id=?', taskId);
  if (!t) throw notFound('找不到这个打印');
  return t;
}

/** 状态迁移：条件更新 + 守卫 + 时间线 +（可选）附加语句，整批原子执行。 */
export async function transition(db: D1Database, t: TaskRow, ev: TaskEvent, actor: { type: 'USER' | 'GATEWAY' | 'SYSTEM'; id?: string | null },
  opts: { set?: Record<string, unknown>; note?: string; extra?: D1PreparedStatement[]; pre?: D1PreparedStatement[] } = {}) {
  const to = nextStatus(t.status, ev);
  if (!to) throw conflict(`现在的状态不能这样操作`, 'BAD_TRANSITION', { from: t.status, event: ev });
  const set = { ...(opts.set ?? {}) };
  const cols = Object.keys(set);
  const sql = `UPDATE print_tasks SET status=?, revision=revision+1, status_changed_at=?, updated_at=?${cols.map((c) => `, ${c}=?`).join('')} WHERE id=? AND status=? AND revision=?`;
  const ts = now();
  await runBatch(db, [
    ...(opts.pre ?? []),
    stmt(db, sql, to, ts, ts, ...cols.map((c) => set[c]), t.id, t.status, t.revision),
    guard(db),
    stmt(db, 'INSERT INTO task_events (id, task_id, from_status, to_status, actor_type, actor_id, note, created_at) VALUES (?,?,?,?,?,?,?,?)', id(), t.id, t.status, to, actor.type, actor.id ?? null, opts.note ?? null, ts),
    ...(opts.extra ?? []),
  ]);
  return to;
}

export const releaseStmts = (db: D1Database, t: TaskRow, actorId: string | null) =>
  t.points_total > 0 ? ledgerStmts(db, t.student_id, 'RELEASE', t.points_total, { taskId: t.id, actorId, reason: `退回预留：${itemLabel(t)}`, key: `task:${t.id}:release` }) : [];
export const captureStmts = (db: D1Database, t: TaskRow) =>
  t.points_total > 0 ? ledgerStmts(db, t.student_id, 'CAPTURE', t.points_total, { taskId: t.id, reason: `打印${itemLabel(t)}`, key: `task:${t.id}:capture` }) : [];

// ---------- 报价 ----------
export interface PriceInput { handleModelId: string; baseDesignId?: string | null; quantity: number; studentId: string; fulfillmentType?: 'PRINT' | 'STOCK' }
export async function price(db: D1Database, p: PriceInput) {
  const { version, rule } = await currentRule(db);
  const settings = await getSettings(db);
  if (p.fulfillmentType === 'STOCK' && !settings.readyStampRedeemEnabled) throw unprocessable('暂不支持直接兑换');
  if (p.fulfillmentType === 'STOCK' && !p.baseDesignId) throw unprocessable('直接兑换需要先设计印章底座');
  if (p.fulfillmentType === 'STOCK' && settings.readyStampExtraPoints < 1) throw unprocessable('直接兑换积分设置无效');
  const m = await one<any>(db, "SELECT id, title, category, status, points, est_grams, handle_stl_key, cover_key FROM models WHERE id=? AND kind='HANDLE'", p.handleModelId);
  if (!m || m.status !== 'LISTED') throw bad('这个把手现在不能选');
  const handlePoints = handlePointsFor(rule, m.est_grams ?? 10, 'PLA', m.points);
  let design: { id: string; name: string; design: SealDesign } | null = null;
  let basePoints: number | null = null;
  if (p.baseDesignId) {
    const d = await one<any>(db, 'SELECT id, owner_id, name, design_json FROM seal_designs WHERE id=? AND deleted_at IS NULL', p.baseDesignId);
    if (!d || d.owner_id !== p.studentId) throw bad('找不到这个印章设计');
    design = { id: d.id, name: d.name, design: JSON.parse(d.design_json) };
    basePoints = basePointsFor(rule, { widthMm: design.design.width, heightMm: design.design.height, baseMm: design.design.base, reliefMm: design.design.relief });
  }
  const baseQuote = quote(handlePoints, basePoints, p.quantity);
  const extraPoints = p.fulfillmentType === 'STOCK' ? settings.readyStampExtraPoints * p.quantity : 0;
  return { version, model: m, design, q: { ...baseQuote, standardTotal: baseQuote.total, extraPoints, total: baseQuote.total + extraPoints }, readyStampRedeemEnabled: settings.readyStampRedeemEnabled, readyStampExtraPoints: settings.readyStampExtraPoints };
}

// ---------- 创建任务 ----------
export async function createTask(env: Env, actor: Actor, input: { studentId: string; handleModelId: string; handleColor: string; baseDesignId?: string | null; baseColor?: string | null; quantity: number; fulfillmentType?: 'PRINT' | 'STOCK'; expectedTotal: number }) {
  const db = env.DB;
  if (!colorById(input.handleColor)) throw bad('把手颜色不对');
  if (input.baseDesignId && !colorById(input.baseColor ?? '')) throw bad('请选底座颜色');
  if (!input.baseDesignId && input.baseColor) throw bad('没有底座就不用选底座颜色');
  const pr = await price(db, input);
  if (pr.q.total !== input.expectedTotal) throw conflict(`价格刚刚变了，现在需要 ${pr.q.total} 分`, 'PRICE_CHANGED', { total: pr.q.total });
  const settings = await getSettings(db);
  const stock = input.fulfillmentType === 'STOCK';
  const review = !stock && actor.role === 'STUDENT' && (settings.reviewMode === 'ALL' || (settings.reviewMode === 'THRESHOLD' && pr.q.total > settings.reviewThresholdPoints));
  const status: TaskStatus = stock ? 'COMPLETED' : review ? 'PENDING_REVIEW' : 'QUEUED';
  const tz = await storeTz(db, actor.storeId);
  const day = storeDate(tz).short;
  const taskId = id();
  const ts = now();
  const snapshot = {
    handle: { id: pr.model.id, title: pr.model.title, stlKey: pr.model.handle_stl_key, coverKey: pr.model.cover_key, color: input.handleColor, points: pr.q.handlePoints },
    base: pr.design ? { id: pr.design.id, name: pr.design.name, design: pr.design.design, color: input.baseColor, points: pr.q.basePoints } : null,
    quantity: input.quantity,
    fulfillmentType: stock ? 'STOCK' : 'PRINT',
  };
  const student = await one<{ display_name: string }>(db, 'SELECT display_name FROM users WHERE id=?', input.studentId);
  const itemName = `${pr.model.title}${pr.design ? ` +「${sealText(pr.design.design)}」` : ''}`;
  const stmts = [
    stmt(db, `INSERT INTO print_tasks (id, task_no, store_id, student_id, created_by, created_by_role, handle_model_id, handle_color, base_design_id, base_color,
        snapshot_json, quantity, handle_points, base_points, points_total, rule_version, status, captured, review_required, pickup_code, finished_at, status_changed_at, created_at, updated_at)
      VALUES (?, 'TY-' || ? || '-' || printf('%04d', (SELECT COUNT(*) + 1 FROM print_tasks WHERE task_no LIKE ?)), ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      taskId, day, `TY-${day}-%`, actor.storeId, input.studentId, actor.id, actor.role, input.handleModelId, input.handleColor, input.baseDesignId ?? null, input.baseColor ?? null,
      JSON.stringify(snapshot), input.quantity, pr.q.handlePoints, pr.q.basePoints, pr.q.total, pr.version, status, stock ? 1 : 0, review ? 1 : 0, stock ? pickupCode() : null, stock ? ts : null, ts, ts, ts),
    ...(pr.q.total > 0 ? ledgerStmts(db, input.studentId, stock ? 'DEDUCT' : 'HOLD', pr.q.total, { taskId, actorId: actor.id, reason: stock ? `兑换：${itemName}` : `预留：打印${itemName}`, key: stock ? `task:${taskId}:stock-redemption` : `task:${taskId}:hold` }) : []),
    stmt(db, 'INSERT INTO task_events (id, task_id, from_status, to_status, actor_type, actor_id, note, created_at) VALUES (?,?,?,?,?,?,?,?)', id(), taskId, null, status, 'USER', actor.id, stock ? '直接兑换' : actor.role === 'STUDENT' ? '学生提交' : `${actor.displayName} 帮忙提交`, ts),
    auditStmt(db, actor.id, 'task.create', 'print_task', taskId, { total: pr.q.total, review, fulfillmentType: stock ? 'STOCK' : 'PRINT' }),
  ];
  if (review) {
    const teachers = await all<{ user_id: string }>(db, `SELECT DISTINCT t.user_id FROM class_members s JOIN class_members t ON t.class_id=s.class_id AND t.member_role='TEACHER' WHERE s.user_id=? AND s.member_role='STUDENT'`, input.studentId);
    for (const t of teachers) stmts.push(notifyStmt(db, t.user_id, 'review', `${student?.display_name ?? ''}想打印${itemName}，等你同意`, `/t/reviews`));
  }
  if (actor.id !== input.studentId) stmts.push(notifyStmt(db, input.studentId, 'task', `${actor.displayName}帮你提交了打印：${itemName}`, `/s/tasks/${taskId}`));
  await runBatch(db, stmts, { insufficient: `积分不够，需要 ${pr.q.total} 分` });
  return { id: taskId, status, total: pr.q.total, fulfillmentType: stock ? 'STOCK' : 'PRINT' };
}

// ---------- 展示 ----------
export function presentTask(t: TaskRow, viewerRole: string, extra: Record<string, unknown> = {}) {
  const snap = JSON.parse(t.snapshot_json);
  const fs = friendlyStatus(t.status);
  const base = {
    id: t.id, taskNo: t.task_no, studentId: t.student_id, status: t.status, friendly: fs, friendlyLabel: FRIENDLY_LABEL[fs],
    handle: { title: snap.handle.title, color: snap.handle.color, coverKey: snap.handle.coverKey, modelId: t.handle_model_id },
    base: snap.base ? { name: snap.base.name, text: sealText(snap.base.design), style: snap.base.design.style, shape: snap.base.design.shape, engraving: snap.base.design.engraving, color: snap.base.color } : null,
    quantity: t.quantity, pointsTotal: t.points_total, captured: !!t.captured, progress: t.progress, remainingMin: t.remaining_min,
    fulfillmentType: snap.fulfillmentType ?? 'PRINT',
    proofKey: t.proof_key, startedAt: t.started_at, finishedAt: t.finished_at, pickedUpAt: t.picked_up_at,
    cancelRequested: !!t.cancel_requested_at, createdAt: t.created_at, createdByRole: t.created_by_role, reviewRequired: !!t.review_required,
    failureCode: t.failure_code, resolution: t.resolution, statusChangedAt: t.status_changed_at,
  };
  const admin = viewerRole === 'ADMIN' ? { printerId: t.printer_id, artifactReady: !!t.artifact_key, failureDetail: t.failure_detail, revision: t.revision, estSeconds: t.est_seconds } : {};
  return { ...base, ...admin, ...extra };
}

// ---------- 取消 ----------
export async function cancelTask(env: Env, actor: Actor, t: TaskRow, reason?: string) {
  const db = env.DB;
  if (['STARTING', 'PRINTING', 'PAUSED'].includes(t.status)) {
    if (t.cancel_requested_at) return { requested: true };
    await runBatch(db, [
      stmt(db, 'UPDATE print_tasks SET cancel_requested_at=?, cancel_reason=?, updated_at=? WHERE id=? AND cancel_requested_at IS NULL', now(), reason ?? null, now(), t.id),
      stmt(db, 'INSERT INTO task_events (id, task_id, from_status, to_status, actor_type, actor_id, note, created_at) VALUES (?,?,?,?,?,?,?,?)', id(), t.id, t.status, t.status, 'USER', actor.id, `申请取消${reason ? `：${reason}` : ''}`, now()),
      ...(await adminNotifyStmts(db, actor.storeId, `${t.task_no} 申请取消，正在打印，需要你处理`, '/a/print?tab=problem')),
    ]);
    return { requested: true };
  }
  await transition(db, t, 'cancel', { type: 'USER', id: actor.id }, { note: reason ? `取消：${reason}` : '取消', extra: [...releaseStmts(db, t, actor.id), auditStmt(db, actor.id, 'task.cancel', 'print_task', t.id)] });
  return { cancelled: true };
}

export async function adminNotifyStmts(db: D1Database, storeId: string, title: string, link: string) {
  const admins = await all<{ id: string }>(db, "SELECT id FROM users WHERE store_id=? AND role='ADMIN' AND status='ACTIVE'", storeId);
  return admins.map((a) => notifyStmt(db, a.id, 'admin', title, link));
}

// ---------- 取件码 ----------
export function pickupCode() {
  const r = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return r.toString().padStart(6, '0');
}

export function itemLabel(t: TaskRow) {
  const s = JSON.parse(t.snapshot_json);
  return `${s.handle.title}${s.base ? ` +「${sealText(s.base.design)}」底座` : ''}`;
}

export { unprocessable };
