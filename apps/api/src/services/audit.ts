import { all } from '../lib/core';

export async function listStoreAuditEvents(db: D1Database, storeId: string) {
  return all(db, `SELECT a.action, a.entity_type AS entityType, a.entity_id AS entityId,
      a.detail_json AS detail, a.created_at AS createdAt, u.display_name AS actor
    FROM audit_logs a JOIN users u ON u.id=a.actor_id
    WHERE u.store_id=? ORDER BY a.created_at DESC LIMIT 200`, storeId);
}
