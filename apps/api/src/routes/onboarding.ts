import { Hono } from 'hono';
import { z } from 'zod';
import { Actor, Env, all, bad, domainEventStmt, now, one } from '../lib/core';
import { requireAuth, requireRole } from '../lib/auth';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const onboarding = new Hono<H>();
const VERSION = 1;
const evidence: Record<string, { role: 'TEACHER' | 'ADMIN'; sql: string }> = {
  'teacher-attendance': { role: 'TEACHER', sql: 'SELECT 1 AS ok FROM attendance_changes WHERE actor_id=? LIMIT 1' },
  'teacher-points': { role: 'TEACHER', sql: "SELECT 1 AS ok FROM point_ledger WHERE actor_id=? AND kind IN ('GRANT','DEDUCT','REVERSAL') LIMIT 1" },
  'teacher-wishlist': { role: 'TEACHER', sql: 'SELECT 1 AS ok FROM student_wishlists WHERE selected_by=? LIMIT 1' },
  'teacher-redemption': { role: 'TEACHER', sql: 'SELECT 1 AS ok FROM print_tasks WHERE created_by=? LIMIT 1' },
  'admin-packages': { role: 'ADMIN', sql: 'SELECT 1 AS ok FROM course_packages WHERE created_by=? LIMIT 1' },
  'admin-schedule': { role: 'ADMIN', sql: 'SELECT 1 AS ok FROM schedule_rules WHERE created_by=? LIMIT 1' },
  'admin-followup': { role: 'ADMIN', sql: 'SELECT 1 AS ok FROM followup_records WHERE created_by=? LIMIT 1' },
};

onboarding.use('*', requireAuth(), requireRole('TEACHER', 'ADMIN'));
onboarding.get('/progress', async (c) => {
  const actor = c.get('actor');
  const steps = await all<any>(c.env.DB, 'SELECT step_id AS stepId,status,completed_at AS completedAt FROM onboarding_progress WHERE user_id=? AND role=? AND guide_version=?', actor.id, actor.role, VERSION);
  return c.json({ version: VERSION, steps });
});
onboarding.post('/steps/:stepId', async (c) => {
  const actor = c.get('actor'), stepId = c.req.param('stepId');
  const body = z.object({ action: z.enum(['verify', 'skip', 'restart']) }).strict().parse(await c.req.json());
  if (body.action === 'restart') {
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM onboarding_progress WHERE user_id=? AND role=? AND guide_version=?').bind(actor.id, actor.role, VERSION),
      domainEventStmt(c.env.DB, { actor, type: 'onboarding.guide.restarted', entityType: 'onboarding_guide', entityId: String(VERSION),
        occurredAt: now(), correlationId: c.get('requestId'), payload: { version: VERSION } }),
    ]);
    return c.json({ restarted: true });
  }
  if (body.action === 'verify') {
    const rule = evidence[stepId];
    if (!rule || actor.role !== rule.role) throw bad('这一步不适用于当前账号', 'ONBOARDING_STEP_INVALID');
    if (!(await one(c.env.DB, rule.sql, actor.id))) return c.json({ verified: false, message: '还没有找到对应的实际操作记录' });
  } else if (!evidence[stepId] || actor.role !== evidence[stepId].role) throw bad('这一步不适用于当前账号', 'ONBOARDING_STEP_INVALID');
  const status = body.action === 'verify' ? 'COMPLETED' : 'SKIPPED', completedAt = now();
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO onboarding_progress(user_id,role,guide_version,step_id,status,completed_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(user_id,role,guide_version,step_id) DO UPDATE SET status=excluded.status,completed_at=excluded.completed_at`)
      .bind(actor.id, actor.role, VERSION, stepId, status, completedAt),
    domainEventStmt(c.env.DB, { actor, type: `onboarding.step.${status.toLowerCase()}`, entityType: 'onboarding_step', entityId: stepId,
      occurredAt: completedAt, correlationId: c.get('requestId'), payload: { version: VERSION, stepId } }),
  ]);
  return c.json({ verified: body.action === 'verify', status, completedAt });
});
