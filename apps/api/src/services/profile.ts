import { all } from '../lib/core';

export function currentStoreClasses(db: D1Database, storeId: string, userId: string, memberRole?: string) {
  return all(db, `SELECT c.id,c.name,c.status,m.member_role AS role FROM class_members m JOIN classes c
    ON c.id=m.class_id AND c.store_id=? WHERE m.user_id=?${memberRole ? ' AND m.member_role=?' : ''}`,
  ...[storeId, userId, ...(memberRole ? [memberRole] : [])]);
}

export function membershipHistory(db: D1Database, storeId: string, userId: string, memberRole?: string) {
  return all<any>(db, `SELECT h.class_id AS classId,c.name AS className,h.member_role AS role,
      h.valid_from AS fromAt,h.valid_until AS untilAt,h.source
    FROM class_membership_history h JOIN classes c ON c.id=h.class_id AND c.store_id=h.store_id
    WHERE h.user_id=? AND h.store_id=?${memberRole ? ' AND h.member_role=?' : ''} ORDER BY h.valid_from DESC LIMIT 200`,
  ...[userId, storeId, ...(memberRole ? [memberRole] : [])]);
}

export function walletPointHistory(db: D1Database, storeId: string, studentId: string) {
  return all<any>(db, `SELECT l.id,l.kind,l.amount,l.balance_after AS balanceAfter,l.reason_text AS reason,l.created_at AS createdAt,u.display_name AS actorName,u.role AS actorRole
    FROM point_ledger l LEFT JOIN users u ON u.id=l.actor_id AND u.store_id=? WHERE l.user_id=? ORDER BY l.created_at DESC LIMIT 100`, storeId, studentId);
}

export function teacherPointHistory(db: D1Database, storeId: string, teacherId: string) {
  return all<any>(db, `SELECT l.id,l.user_id AS studentId,l.kind,l.amount,l.reason_text AS reason,l.task_id AS taskId,l.created_at AS at
    FROM point_ledger l JOIN users s ON s.id=l.user_id AND s.store_id=? WHERE l.actor_id=? AND l.kind IN ('GRANT','DEDUCT','REVERSAL') ORDER BY l.created_at DESC LIMIT 500`, storeId, teacherId);
}
