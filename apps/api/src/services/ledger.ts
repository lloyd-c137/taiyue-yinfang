import type { LedgerKind } from '@taiyue/shared';
import { stmt, id, now, ApiError, conflict, unprocessable, one, isGuardFailure } from '../lib/core';

/** 守卫：上一条 UPDATE 未生效则整批回滚 */
export const guard = (db: D1Database) => stmt(db, 'INSERT INTO guard_fail (x) SELECT 0 WHERE changes() = 0');

const WALLET_SQL: Record<LedgerKind, string> = {
  GRANT: 'balance = balance + ?1',
  DEDUCT: 'balance = balance - ?1',
  HOLD: 'held = held + ?1',
  RELEASE: 'held = held - ?1',
  CAPTURE: 'balance = balance - ?1, held = held - ?1',
  REFUND: 'balance = balance + ?1',
  REVERSAL: 'balance = balance + ?1',
};
const SIGN: Record<LedgerKind, number> = { GRANT: 1, DEDUCT: -1, HOLD: 1, RELEASE: -1, CAPTURE: -1, REFUND: 1, REVERSAL: 1 };

export interface LedgerOpts { taskId?: string | null; actorId?: string | null; reason?: string | null; key: string; batchId?: string | null; reversesId?: string | null }

export function reversiblePointLedger(db: D1Database, ledgerId: string, storeId: string) {
  return one<any>(db, `SELECT l.* FROM point_ledger l JOIN users u ON u.id=l.user_id
    WHERE l.id=? AND u.store_id=? AND l.kind IN ('GRANT','DEDUCT')`, ledgerId, storeId);
}

/**
 * 一笔积分变动 = 钱包更新 + 不可变流水（同一 batch）。
 * 违反 CHECK（余额/冻结非负、冻结不超过余额）→ 整批回滚；幂等键重复 → 整批回滚（视为已处理）。
 * REVERSAL 的 amount 自带正负号。
 */
export function ledgerStmts(db: D1Database, userId: string, kind: LedgerKind, amount: number, o: LedgerOpts) {
  const signed = kind === 'REVERSAL' ? amount : SIGN[kind] * amount;
  const walletArg = kind === 'REVERSAL' ? amount : Math.abs(amount);
  return [
    db.prepare(`UPDATE wallets SET ${WALLET_SQL[kind]}, version = version + 1, updated_at = ?2 WHERE user_id = ?3`).bind(walletArg, now(), userId),
    guard(db),
    stmt(db, `INSERT INTO point_ledger (id, user_id, kind, amount, balance_after, held_after, reason_text, actor_id, task_id, grant_batch_id, reverses_id, idempotency_key, created_at)
      SELECT ?, ?, ?, ?, balance, held, ?, ?, ?, ?, ?, ?, ? FROM wallets WHERE user_id = ?`,
      id(), userId, kind, signed, o.reason ?? null, o.actorId ?? null, o.taskId ?? null, o.batchId ?? null, o.reversesId ?? null, o.key, now(), userId),
  ];
}

/** 执行 batch，并把约束错误翻译成人话 */
export async function runBatch(db: D1Database, stmts: D1PreparedStatement[], msgs: { insufficient?: string; stale?: string; duplicate?: string; quota?: string } = {}) {
  try {
    return await db.batch(stmts);
  } catch (e) {
    const m = String((e as any)?.message ?? e);
    if (isGuardFailure(e)) throw conflict(msgs.stale ?? '数据刚刚变了，请刷新后再试', 'STALE');
    if (/granted <= limit_snapshot/.test(m)) throw unprocessable(msgs.quota ?? '今天能发的积分用完了', 'DAILY_LIMIT');
    if (/held|balance/.test(m) && /CHECK/.test(m)) throw unprocessable(msgs.insufficient ?? '积分不够', 'INSUFFICIENT_POINTS');
    if (/UNIQUE constraint failed: point_ledger.idempotency_key/.test(m)) throw new ApiError(409, 'DUPLICATE', msgs.duplicate ?? '这笔已经处理过了');
    throw e;
  }
}
