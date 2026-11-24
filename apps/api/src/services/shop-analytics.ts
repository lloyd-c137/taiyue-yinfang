import { all } from '../lib/core';

export function shopModelOutcomes(db: D1Database, storeId: string, from: string, to: string) {
  return all<any>(db, `SELECT m.id,m.title,m.cover_key AS coverKey,
      (SELECT COUNT(*) FROM events e WHERE e.model_id=m.id AND e.name='model_pick' AND e.store_id=? AND e.created_at>=? AND e.created_at<?) AS picks,
      (SELECT COUNT(*) FROM print_tasks t WHERE t.store_id=? AND t.handle_model_id=m.id AND t.status NOT IN ('CANCELLED','REJECTED') AND t.created_at>=? AND t.created_at<?) AS redeemed
    FROM models m WHERE m.status='LISTED' OR m.id IN (SELECT handle_model_id FROM print_tasks WHERE store_id=? AND created_at>=? AND created_at<?)
    ORDER BY picks DESC,redeemed DESC LIMIT 15`, storeId, from, to, storeId, from, to, storeId, from, to);
}
