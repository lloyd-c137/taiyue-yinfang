import { Hono } from 'hono';
import { z } from 'zod';
import { Actor, Env, all, now } from '../lib/core';
import { assertCanActOnStudent, requireAuth, requireRole } from '../lib/auth';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const recommendationBehavior = new Hono<H>();
recommendationBehavior.use('*', requireAuth(), requireRole('TEACHER', 'ADMIN'));
const event = z.object({
  id: z.string().uuid(), modelId: z.string().min(1).max(40),
  cardSeconds: z.number().finite().min(0).max(60).default(0),
  detailSeconds: z.number().finite().min(0).max(60).default(0),
  detailVisits: z.number().int().min(0).max(1).default(0),
  quickSwipes: z.number().int().min(0).max(1).default(0),
}).strict();
const input = z.object({ studentId: z.string().min(1).max(80), events: z.array(event).min(1).max(50) }).strict();

recommendationBehavior.get('/', async c => {
  const actor = c.get('actor'), studentId = z.string().min(1).max(80).parse(c.req.query('studentId'));
  await assertCanActOnStudent(c.env.DB, actor, studentId);
  const cutoff = new Date(Date.now() - 90 * 86400_000).toISOString();
  const items = await all(c.env.DB, `SELECT model_id AS modelId, SUM(card_seconds) AS cardSeconds,
    SUM(detail_seconds) AS detailSeconds, SUM(detail_visits) AS detailVisits, SUM(quick_swipes) AS quickSwipes
    FROM recommendation_behavior WHERE store_id=? AND student_id=? AND created_at>=? GROUP BY model_id`, actor.storeId, studentId, cutoff);
  return c.json({ items });
});
recommendationBehavior.post('/', async c => {
  const actor = c.get('actor'), body = input.parse(await c.req.json());
  await assertCanActOnStudent(c.env.DB, actor, body.studentId);
  const t = now();
  const statements = body.events.map(e => c.env.DB.prepare(`INSERT OR IGNORE INTO recommendation_behavior
    (id,store_id,student_id,model_id,card_seconds,detail_seconds,detail_visits,quick_swipes,created_at)
    SELECT ?,?,?,?,?,?,?,?,? FROM models WHERE id=? AND kind='HANDLE' AND status='LISTED'`)
    .bind(e.id, actor.storeId, body.studentId, e.modelId, e.cardSeconds, e.detailSeconds, e.detailVisits, e.quickSwipes, t, e.modelId));
  await c.env.DB.batch(statements);
  return c.json({ ok: true });
});
