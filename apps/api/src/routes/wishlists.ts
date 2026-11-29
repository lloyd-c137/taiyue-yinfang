import { Hono } from 'hono';
import { z } from 'zod';
import { Actor, Env, all, auditStmt, bad, conflict, domainEventStmt, id, now, one } from '../lib/core';
import { assertCanActOnStudent, requireAuth, requireModule, requireRole } from '../lib/auth';
import { handlePointsFor } from '@taiyue/shared';
import { currentRule } from '../services/tasks';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const wishlists = new Hono<H>();
wishlists.use('*', requireAuth(), requireRole('TEACHER', 'ADMIN'), requireModule('wishlist'));

const createInput = z.object({ studentId: z.string().min(1).max(80), modelId: z.string().min(1).max(80) }).strict();

wishlists.get('/', async (c) => {
  const actor = c.get('actor'), studentId = c.req.query('studentId');
  if (!studentId) throw bad('请选择学生');
  await assertCanActOnStudent(c.env.DB, actor, studentId);
  const { rule } = await currentRule(c.env.DB);
  const rows = await all<any>(c.env.DB, `SELECT w.id,w.model_id AS modelId,w.is_goal AS isGoal,w.created_at AS selectedAt,w.updated_at AS updatedAt,
    m.title,m.category,m.status AS modelStatus,m.cover_key AS coverKey,m.est_grams AS estGrams,m.points AS customPoints
    FROM student_wishlists w JOIN models m ON m.id=w.model_id
    WHERE w.store_id=? AND w.student_id=? AND w.status='ACTIVE'
    ORDER BY w.is_goal DESC,w.updated_at DESC,w.id`, actor.storeId, studentId);
  const wallet = await one<any>(c.env.DB, 'SELECT balance-held AS available FROM wallets WHERE user_id=?', studentId);
  const available = Number(wallet?.available ?? 0);
  return c.json({ studentId, available, items: rows.map((row) => {
    const price = handlePointsFor(rule, row.estGrams ?? 10, 'PLA', row.customPoints);
    return { ...row, isGoal: !!row.isGoal, price, gap: Math.max(0, price - available), affordable: price <= available };
  }) });
});

wishlists.post('/', async (c) => {
  const body = createInput.parse(await c.req.json()), actor = c.get('actor'), db = c.env.DB;
  await assertCanActOnStudent(db, actor, body.studentId);
  const model = await one<any>(db, "SELECT id FROM models WHERE id=? AND kind='HANDLE' AND status='LISTED'", body.modelId);
  if (!model) throw bad('这个作品当前不能收藏', 'MODEL_UNAVAILABLE');
  const duplicate = await one<any>(db, "SELECT id FROM student_wishlists WHERE store_id=? AND student_id=? AND model_id=? AND status='ACTIVE'", actor.storeId, body.studentId, body.modelId);
  if (duplicate) return c.json({ id: duplicate.id, duplicate: true });
  const wishlistId = id(), at = now();
  try {
    await db.batch([
      db.prepare(`INSERT INTO student_wishlists(id,store_id,student_id,model_id,status,is_goal,selected_by,created_at,updated_at,removed_at)
        VALUES(?,?,?,?,'ACTIVE',0,?,?,?,NULL)`).bind(wishlistId, actor.storeId, body.studentId, body.modelId, actor.id, at, at),
      auditStmt(db, actor.id, 'wishlist.added', 'student_wishlist', wishlistId, { studentId: body.studentId, modelId: body.modelId }),
      domainEventStmt(db, { actor, type: 'wishlist.added', entityType: 'student_wishlist', entityId: wishlistId, studentId: body.studentId,
        occurredAt: at, correlationId: c.get('requestId'), payload: { modelId: body.modelId } }),
    ]);
  } catch (error) {
    if (/UNIQUE constraint failed: student_wishlists/.test(String((error as any)?.message ?? error))) {
      const raced = await one<any>(db, "SELECT id FROM student_wishlists WHERE store_id=? AND student_id=? AND model_id=? AND status='ACTIVE'", actor.storeId, body.studentId, body.modelId);
      if (raced) return c.json({ id: raced.id, duplicate: true });
    }
    throw error;
  }
  return c.json({ id: wishlistId, duplicate: false }, 201);
});

wishlists.delete('/:id', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, wishlistId = c.req.param('id');
  const row = await one<any>(db, "SELECT id,student_id,model_id FROM student_wishlists WHERE id=? AND store_id=? AND status='ACTIVE'", wishlistId, actor.storeId);
  if (!row) return c.json({ ok: true, alreadyRemoved: true });
  await assertCanActOnStudent(db, actor, row.student_id);
  const at = now();
  await db.batch([
    db.prepare("UPDATE student_wishlists SET status='REMOVED',is_goal=0,removed_at=?,updated_at=? WHERE id=? AND store_id=? AND status='ACTIVE'").bind(at, at, wishlistId, actor.storeId),
    auditStmt(db, actor.id, 'wishlist.removed', 'student_wishlist', wishlistId, { studentId: row.student_id, modelId: row.model_id }),
    domainEventStmt(db, { actor, type: 'wishlist.removed', entityType: 'student_wishlist', entityId: wishlistId, studentId: row.student_id,
      occurredAt: at, correlationId: c.get('requestId'), payload: { modelId: row.model_id } }),
  ]);
  return c.json({ ok: true });
});

wishlists.post('/:id/goal', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, wishlistId = c.req.param('id');
  const target = await one<any>(db, "SELECT id,student_id,model_id FROM student_wishlists WHERE id=? AND store_id=? AND status='ACTIVE'", wishlistId, actor.storeId);
  if (!target) throw bad('先把作品加入心愿', 'WISHLIST_NOT_FOUND');
  await assertCanActOnStudent(db, actor, target.student_id);
  const previous = await one<any>(db, "SELECT id,model_id FROM student_wishlists WHERE store_id=? AND student_id=? AND status='ACTIVE' AND is_goal=1", actor.storeId, target.student_id);
  if (previous?.id === wishlistId) return c.json({ id: wishlistId, changed: false });
  const at = now();
  await db.batch([
    db.prepare("UPDATE student_wishlists SET is_goal=0,updated_at=? WHERE store_id=? AND student_id=? AND status='ACTIVE' AND is_goal=1").bind(at, actor.storeId, target.student_id),
    db.prepare("UPDATE student_wishlists SET is_goal=1,updated_at=? WHERE id=? AND store_id=? AND status='ACTIVE'").bind(at, wishlistId, actor.storeId),
    db.prepare('INSERT INTO guard_fail (x) SELECT 0 WHERE changes() = 0'),
    auditStmt(db, actor.id, 'wishlist.goal_selected', 'student_wishlist', wishlistId, { studentId: target.student_id, previousId: previous?.id ?? null }),
    domainEventStmt(db, { actor, type: 'wishlist.goal_selected', entityType: 'student_wishlist', entityId: wishlistId, studentId: target.student_id,
      occurredAt: at, correlationId: c.get('requestId'), payload: { modelId: target.model_id, previousModelId: previous?.model_id ?? null } }),
  ]);
  return c.json({ id: wishlistId, changed: true });
});

wishlists.delete('/goal/:studentId', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, studentId = c.req.param('studentId');
  await assertCanActOnStudent(db, actor, studentId);
  const previous = await one<any>(db, "SELECT id,model_id FROM student_wishlists WHERE store_id=? AND student_id=? AND status='ACTIVE' AND is_goal=1", actor.storeId, studentId);
  if (!previous) return c.json({ ok: true, changed: false });
  const at = now();
  await db.batch([
    db.prepare("UPDATE student_wishlists SET is_goal=0,updated_at=? WHERE id=? AND store_id=? AND status='ACTIVE'").bind(at, previous.id, actor.storeId),
    auditStmt(db, actor.id, 'wishlist.goal_cleared', 'student_wishlist', previous.id, { studentId }),
    domainEventStmt(db, { actor, type: 'wishlist.goal_cleared', entityType: 'student_wishlist', entityId: previous.id, studentId,
      occurredAt: at, correlationId: c.get('requestId'), payload: { modelId: previous.model_id } }),
  ]);
  return c.json({ ok: true, changed: true });
});
