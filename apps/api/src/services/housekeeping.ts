// Cron 巡检：超时、离线、对账（docs/05 §4、docs/11 §4）
import { Env, all, stmt, now, getSettings, auditStmt } from '../lib/core';
import { transition, adminNotifyStmts, techNotifyStmts, TaskRow } from './tasks';
import { kick, invalidate } from '../lib/hub';

export async function everyMinute(env: Env) {
  const db = env.DB;
  const s = await getSettings(db);
  const storeId = env.STORE_ID;
  let changed = false;
  // 启动超时：绝不自动重发，转人工
  const starting = await all<TaskRow>(db, "SELECT * FROM print_tasks WHERE status='STARTING' AND status_changed_at < ?", new Date(Date.now() - s.startTimeoutSeconds * 1000).toISOString());
  for (const t of starting) {
    try {
      await transition(db, t, 'start_failed', { type: 'SYSTEM' }, {
        set: { failure_code: 'START_TIMEOUT', failure_detail: `发出开始指令 ${s.startTimeoutSeconds} 秒后没有收到运行回报` }, note: '打印机没有回应（需要到打印机前确认）',
        extra: [stmt(db, "UPDATE printers SET status='ERROR', needs_bed_clear=1, current_task_id=NULL, updated_at=? WHERE id=?", now(), t.printer_id),
          stmt(db, "UPDATE gateway_commands SET status='EXPIRED' WHERE task_id=? AND type='printer.start' AND status IN ('PENDING','SENT','ACKED')", t.id),
          ...(await techNotifyStmts(db, storeId, `${t.task_no} 开始打印没有回应，请到打印机前看一下`, '/a/print?tab=problem'))],
      });
      changed = true;
    } catch { /* 已被网关事件推进 */ }
  }
  const preparing = await all<TaskRow>(db, "SELECT * FROM print_tasks WHERE status='PREPARING' AND status_changed_at < ?", new Date(Date.now() - s.prepareTimeoutMinutes * 60_000).toISOString());
  for (const t of preparing) {
    try {
      await transition(db, t, 'prepare_failed', { type: 'SYSTEM' }, { set: { failure_code: 'PREPARE_TIMEOUT' }, note: '准备太久没有完成',
        extra: [stmt(db, "UPDATE gateway_commands SET status='EXPIRED' WHERE task_id=? AND type='task.prepare' AND status IN ('PENDING','SENT','ACKED')", t.id)] });
      changed = true;
    } catch { /* ignore */ }
  }
  // 遥测超过 60 秒没更新 → 连不上
  const r = await db.prepare("UPDATE printers SET status='OFFLINE', updated_at=? WHERE store_id=? AND maintenance=0 AND status<>'OFFLINE' AND (last_telemetry_at IS NULL OR last_telemetry_at < ?)")
    .bind(now(), storeId, new Date(Date.now() - 60_000).toISOString()).run();
  if (r.meta.changes) changed = true;
  // 过期的非启动指令
  await db.prepare("UPDATE gateway_commands SET status='EXPIRED' WHERE status IN ('PENDING','SENT') AND type NOT IN ('printer.start') AND created_at < ?").bind(new Date(Date.now() - 24 * 3600_000).toISOString()).run();
  await db.prepare('DELETE FROM idempotency WHERE created_at < ?').bind(new Date(Date.now() - 24 * 3600_000).toISOString()).run();
  if (changed) await invalidate(env, storeId, { roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'dispatch', 'printers', 'today'] });
  await kick(env, storeId);
}

/** 每晚：积分对账（流水推导 vs 钱包），不一致只告警、不自动修正 */
export async function nightly(env: Env) {
  const db = env.DB;
  // Recommendation signals expire after 90 days; product events remain for one year.
  await db.prepare("DELETE FROM recommendation_behavior WHERE created_at < ?").bind(new Date(Date.now() - 90 * 86400_000).toISOString()).run();
  await db.prepare("DELETE FROM events WHERE created_at < ?").bind(new Date(Date.now() - 365 * 86400_000).toISOString()).run();
  await db.prepare("DELETE FROM app_logs WHERE created_at < ?").bind(new Date(Date.now() - 30 * 24 * 3600_000).toISOString()).run();
  const bad = await all<{ user_id: string; balance: number; held: number; lb: number; lh: number }>(db, `SELECT w.user_id, w.balance, w.held,
      COALESCE(SUM(CASE WHEN l.kind IN ('GRANT','DEDUCT','CAPTURE','REFUND','REVERSAL') THEN l.amount END),0) AS lb,
      COALESCE(SUM(CASE WHEN l.kind IN ('HOLD','RELEASE','CAPTURE') THEN CASE l.kind WHEN 'CAPTURE' THEN l.amount ELSE l.amount END END),0) AS lh
    FROM wallets w LEFT JOIN point_ledger l ON l.user_id=w.user_id GROUP BY w.user_id HAVING lb <> w.balance OR lh <> w.held`);
  if (bad.length) {
    await db.batch([auditStmt(db, null, 'reconcile.mismatch', 'wallets', null, bad.slice(0, 50)),
      ...(await adminNotifyStmts(db, env.STORE_ID, `积分对账发现 ${bad.length} 个账户不一致，请检查`, '/a/points'))]);
  }
  return bad.length;
}
