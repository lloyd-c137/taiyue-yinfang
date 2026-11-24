import { all } from '../lib/core';

export function walletPointHistory(db: D1Database, storeId: string, studentId: string) {
  return all<any>(db, `SELECT l.id,l.kind,l.amount,l.balance_after AS balanceAfter,l.reason_text AS reason,l.created_at AS createdAt,u.display_name AS actorName,u.role AS actorRole
    FROM point_ledger l LEFT JOIN users u ON u.id=l.actor_id AND u.store_id=? WHERE l.user_id=? ORDER BY l.created_at DESC LIMIT 100`, storeId, studentId);
}

export function teacherPointHistory(db: D1Database, storeId: string, teacherId: string) {
  return all<any>(db, `SELECT l.id,l.user_id AS studentId,l.kind,l.amount,l.reason_text AS reason,l.task_id AS taskId,l.created_at AS at
    FROM point_ledger l JOIN users s ON s.id=l.user_id AND s.store_id=? WHERE l.actor_id=? AND l.kind IN ('GRANT','DEDUCT','REVERSAL') ORDER BY l.created_at DESC LIMIT 500`, storeId, teacherId);
}
