import { Hono } from 'hono';
import { z } from 'zod';
import { Actor, Env, all, bad, domainEventStmt, now, one } from '../lib/core';
import { requireAuth, requireRole } from '../lib/auth';
import { ADMIN_GUIDE, ONBOARDING_VERSION, TEACHER_GUIDE } from '@taiyue/shared';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const onboarding = new Hono<H>();
const VERSION = ONBOARDING_VERSION;
const evidence: Record<string, { role: 'TEACHER' | 'ADMIN'; sql: string }> = {
  'teacher-attendance': { role: 'TEACHER', sql: 'SELECT 1 AS ok FROM attendance_changes WHERE actor_id=? LIMIT 1' },
  'teacher-batch-points': { role: 'TEACHER', sql: "SELECT 1 AS ok FROM point_ledger WHERE actor_id=? AND kind IN ('GRANT','DEDUCT','REVERSAL') LIMIT 1" },
  'teacher-extra-points': { role: 'TEACHER', sql: "SELECT 1 AS ok FROM point_ledger WHERE actor_id=? AND kind='GRANT' LIMIT 1" },
  'teacher-single-points': { role: 'TEACHER', sql: "SELECT 1 AS ok FROM point_ledger WHERE actor_id=? AND kind='GRANT' LIMIT 1" },
  'teacher-favorite': { role: 'TEACHER', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action='wishlist.added' LIMIT 1" },
  'teacher-goal': { role: 'TEACHER', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action='wishlist.goal_selected' LIMIT 1" },
  'teacher-redemption': { role: 'TEACHER', sql: 'SELECT 1 AS ok FROM print_tasks WHERE created_by=? LIMIT 1' },
  'teacher-seal-design': { role: 'TEACHER', sql: 'SELECT 1 AS ok FROM print_tasks WHERE created_by=? AND base_design_id IS NOT NULL LIMIT 1' },
  'teacher-cancel-issue': { role: 'TEACHER', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action IN ('issue.create','task.cancel_request.continue','task.cancel_request.stop') LIMIT 1" },
  'teacher-handoff': { role: 'TEACHER', sql: 'SELECT 1 AS ok FROM print_tasks WHERE picked_up_by=? LIMIT 1' },
  'admin-settings': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action='settings.update' LIMIT 1" },
  'admin-teacher-account': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action='account.create' AND json_extract(detail_json,'$.role')='TEACHER' LIMIT 1" },
  'admin-student-create': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action='account.create' AND json_extract(detail_json,'$.role')='STUDENT' LIMIT 1" },
  'admin-student-import': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action='account.create' AND json_extract(detail_json,'$.role')='STUDENT' LIMIT 1" },
  'admin-classes': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action='class.create' LIMIT 1" },
  'admin-class-schedule': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM schedule_rules WHERE created_by=? AND class_id IS NOT NULL LIMIT 1" },
  'admin-student-schedule': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM schedule_rules WHERE created_by=? AND student_id IS NOT NULL LIMIT 1" },
  'admin-packages': { role: 'ADMIN', sql: 'SELECT 1 AS ok FROM course_packages WHERE created_by=? LIMIT 1' },
  'admin-credit-correction': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM course_credit_ledger WHERE actor_id=? AND kind IN ('ADJUSTMENT','REVERSAL','REFUND') LIMIT 1" },
  'admin-points-rules': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM point_ledger WHERE actor_id=? AND kind='GRANT' LIMIT 1" },
  'admin-catalog': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action IN ('model.create','model.file','model.update','model.list') LIMIT 1" },
  'admin-pricing': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action='pricing.save' LIMIT 1" },
  'admin-printers': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action IN ('printer.create','printer.update') LIMIT 1" },
  'admin-print-issue': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action LIKE 'task.resolve.%' LIMIT 1" },
  'admin-delivery': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action='pickup.confirm' LIMIT 1" },
  'admin-student-followup': { role: 'ADMIN', sql: 'SELECT 1 AS ok FROM followup_records WHERE created_by=? LIMIT 1' },
  'admin-data-export': { role: 'ADMIN', sql: "SELECT 1 AS ok FROM audit_logs WHERE actor_id=? AND action='data.export' LIMIT 1" },
};
export const onboardingEvidenceIds = new Set(Object.keys(evidence));
const stepById = new Map([...TEACHER_GUIDE.map((step) => ['TEACHER', step] as const), ...ADMIN_GUIDE.map((step) => ['ADMIN', step] as const)].map(([role, step]) => [step.id, { role, step }]));

onboarding.use('*', requireAuth(), requireRole('TEACHER', 'ADMIN'));
const guideRole = (role: Actor['role']) => role === 'TEACHER' ? 'TEACHER' : 'ADMIN';
onboarding.get('/progress', async (c) => {
  const actor = c.get('actor'), role = guideRole(actor.role);
  const steps = await all<any>(c.env.DB, 'SELECT step_id AS stepId,status,completed_at AS completedAt FROM onboarding_progress WHERE user_id=? AND role=? AND guide_version=?', actor.id, role, VERSION);
  return c.json({ version: VERSION, steps });
});
onboarding.post('/steps/:stepId', async (c) => {
  const actor = c.get('actor'), role = guideRole(actor.role), stepId = c.req.param('stepId');
  const body = z.object({ action: z.enum(['verify', 'review', 'skip', 'restart']) }).strict().parse(await c.req.json());
  if (body.action === 'restart') {
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM onboarding_progress WHERE user_id=? AND role=? AND guide_version=?').bind(actor.id, role, VERSION),
      domainEventStmt(c.env.DB, { actor, type: 'onboarding.guide.restarted', entityType: 'onboarding_guide', entityId: String(VERSION),
        occurredAt: now(), correlationId: c.get('requestId'), payload: { version: VERSION } }),
    ]);
    return c.json({ restarted: true });
  }
  const entry = stepById.get(stepId);
  if (!entry || role !== entry.role) throw bad('这一步不适用于当前账号', 'ONBOARDING_STEP_INVALID');
  if (body.action === 'review' && entry.step.kind !== 'read') throw bad('请完成页面里的实际操作后再验证', 'ONBOARDING_ACTION_REQUIRED');
  if (body.action === 'verify') {
    const rule = evidence[stepId];
    if (entry.step.kind !== 'action' || !rule || role !== rule.role) throw bad('这一步没有可验证的操作', 'ONBOARDING_STEP_INVALID');
    if (!(await one(c.env.DB, rule.sql, actor.id))) return c.json({ verified: false, message: '还没有找到对应的实际操作记录' });
  }
  const status = body.action === 'verify' ? 'COMPLETED' : body.action === 'review' ? 'REVIEWED' : 'SKIPPED', completedAt = now();
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO onboarding_progress(user_id,role,guide_version,step_id,status,completed_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(user_id,role,guide_version,step_id) DO UPDATE SET status=excluded.status,completed_at=excluded.completed_at`)
      .bind(actor.id, role, VERSION, stepId, status, completedAt),
    domainEventStmt(c.env.DB, { actor, type: `onboarding.step.${status.toLowerCase()}`, entityType: 'onboarding_step', entityId: stepId,
      occurredAt: completedAt, correlationId: c.get('requestId'), payload: { version: VERSION, stepId } }),
  ]);
  return c.json({ ...(body.action === 'verify' ? { verified: true } : {}), status, completedAt });
});
