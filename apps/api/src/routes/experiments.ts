import { Hono } from 'hono';
import { z } from 'zod';
import { Env, Actor, all, one, stmt, now, id, auditStmt, bad, conflict, notFound, storeTz } from '../lib/core';
import { requireAuth, requireModule, requireRole } from '../lib/auth';
import { assignExperimentVariants, summarizeExperimentFlows, ExperimentVariant } from '../services/experiments';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const experiments = new Hono<H>();
experiments.use('*', requireAuth(), requireModule('classroomExperiment'));

const createInput = z.object({
  name: z.string().trim().min(1).max(160),
  hypothesis: z.string().trim().min(1).max(1000),
  classIds: z.array(z.string().min(1).max(80)).min(2).max(100),
  primaryMetric: z.enum(['MEDIAN_DURATION', 'COMPLETION_RATE']),
  durationDays: z.union([z.literal(7), z.literal(14), z.literal(30)]),
}).strict();
const exposureInput = z.object({
  experimentId: z.string().min(1).max(80),
  lessonSessionId: z.string().min(1).max(80),
  flowId: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/),
}).strict();

function statusFor(experiment: any, timestamp: string) {
  return experiment.status === 'ACTIVE' && experiment.endsAt <= timestamp ? 'EXPIRED' : experiment.status;
}

async function experimentDetail(db: D1Database, storeId: string, experiment: any, timestamp: string, timezone: string) {
  const assignments = await all<any>(db, `SELECT a.class_id AS classId,c.name AS className,a.variant,a.assigned_at AS assignedAt
    FROM experiment_assignments a JOIN classes c ON c.id=a.class_id AND c.store_id=a.store_id
    WHERE a.store_id=? AND a.experiment_id=? ORDER BY c.name,c.id`, storeId, experiment.id);
  const exposures = await all<any>(db, `SELECT x.variant,x.flow_id AS flowId,
      MAX(CASE WHEN e.name='classroom_open' THEN 1 ELSE 0 END) AS opened,
      MAX(CASE WHEN e.name='classroom_completed' THEN CAST(json_extract(e.props_json,'$.durationSeconds') AS REAL) END) AS durationSeconds,
      MAX(CASE WHEN e.name='classroom_failed' THEN 1 ELSE 0 END) AS failed,
      MAX(CASE WHEN e.name='classroom_attendance_saved' THEN 1 ELSE 0 END) AS attendanceSaved
    FROM experiment_exposures x LEFT JOIN events e ON e.store_id=x.store_id AND e.role='TEACHER' AND e.session_id=x.flow_id
      AND e.name IN ('classroom_open','classroom_attendance_saved','classroom_completed','classroom_failed')
    WHERE x.store_id=? AND x.experiment_id=? GROUP BY x.variant,x.flow_id`, storeId, experiment.id);
  const flowMetrics = summarizeExperimentFlows(exposures.map((row) => ({
    variant: row.variant as ExperimentVariant,
    durationSeconds: row.durationSeconds == null ? null : Number(row.durationSeconds),
    failed: !!row.failed, opened: !!row.opened, attendanceSaved: !!row.attendanceSaved,
  })));
  const sessionRows = await all<any>(db, `SELECT a.variant,
      COUNT(DISTINCT s.id) AS scheduledSessions,
      COUNT(DISTINCT CASE WHEN s.status='COMPLETED' THEN s.id END) AS completedSessions,
      SUM(r.attendance_status IN ('PRESENT','MAKEUP')) AS attended,
      SUM(r.attendance_status IN ('PRESENT','MAKEUP','ABSENT')) AS attendanceDenominator,
      SUM(o.status='CONSUMED' AND r.attendance_status IN ('PRESENT','MAKEUP')) AS consumedCredits,
      SUM(o.status='NO_VALID_CREDITS' AND r.attendance_status IN ('PRESENT','MAKEUP')) AS noValidCredits
    FROM experiment_assignments a JOIN lesson_sessions s ON s.class_id=a.class_id AND s.store_id=a.store_id
      AND s.status<>'CANCELLED' AND s.starts_at>=? AND s.starts_at<?
    LEFT JOIN lesson_roster r ON r.lesson_session_id=s.id AND r.store_id=s.store_id
    LEFT JOIN lesson_credit_outcomes o ON o.lesson_session_id=s.id AND o.store_id=s.store_id AND o.student_id=r.student_id
    WHERE a.store_id=? AND a.experiment_id=? GROUP BY a.variant`, experiment.startsAt, experiment.endsAt < timestamp ? experiment.endsAt : timestamp, storeId, experiment.id);
  const byVariant = new Map(sessionRows.map((row) => [row.variant, row]));
  const metrics = flowMetrics.map((flow) => {
    const row = byVariant.get(flow.variant) ?? {};
    const attended = Number(row.attended ?? 0), attendanceDenominator = Number(row.attendanceDenominator ?? 0);
    const consumedCredits = Number(row.consumedCredits ?? 0), noValidCredits = Number(row.noValidCredits ?? 0);
    return {
      ...flow,
      scheduledSessions: Number(row.scheduledSessions ?? 0),
      completedSessions: Number(row.completedSessions ?? 0),
      attended,
      attendanceDenominator,
      attendanceRate: attendanceDenominator ? attended / attendanceDenominator : null,
      consumedCredits,
      noValidCredits,
      creditCoverageRate: consumedCredits + noValidCredits ? consumedCredits / (consumedCredits + noValidCredits) : null,
    };
  });
  const sampleSufficient = metrics.every((row) => row.exposures >= 10);
  return {
    ...experiment,
    timezone,
    status: statusFor(experiment, timestamp),
    assignments,
    metrics,
    evidence: sampleSufficient ? 'DESCRIPTIVE_SAMPLE' : 'INSUFFICIENT',
    evidenceNote: sampleSufficient
      ? '两组均有至少 10 次实际课堂曝光，可查看描述性差异；这不是统计显著性或因果结论。'
      : '至少一组实际课堂曝光少于 10 次，证据不足；继续观察，不据此判断哪种排版更好。',
  };
}

experiments.get('/admin', requireRole('ADMIN'), async (c) => {
  const actor = c.get('actor'), db = c.env.DB, timestamp = now();
  const timezone = await storeTz(db, actor.storeId);
  const rows = await all<any>(db, `SELECT id,name,hypothesis,version,primary_metric AS primaryMetric,guardrail_metric AS guardrailMetric,
      status,starts_at AS startsAt,ends_at AS endsAt,created_by AS createdBy,created_at AS createdAt
    FROM experiments WHERE store_id=? ORDER BY created_at DESC LIMIT 50`, actor.storeId);
  return c.json({ items: await Promise.all(rows.map((row) => experimentDetail(db, actor.storeId, row, timestamp, timezone))) });
});

experiments.post('/admin', requireRole('ADMIN'), async (c) => {
  const actor = c.get('actor'), db = c.env.DB, body = createInput.parse(await c.req.json());
  if (new Set(body.classIds).size !== body.classIds.length) throw bad('班级不能重复选择');
  const timestamp = now();
  const expired = await all<any>(db, "SELECT id FROM experiments WHERE store_id=? AND status='ACTIVE' AND ends_at<=?", actor.storeId, timestamp);
  if (expired.length) await db.batch(expired.flatMap((row) => [
    stmt(db, "UPDATE experiments SET status='COMPLETED',updated_at=? WHERE id=? AND store_id=? AND status='ACTIVE' AND ends_at<=?", timestamp, row.id, actor.storeId, timestamp),
    auditStmt(db, actor.id, 'experiment.expired', 'experiment', row.id),
  ]));
  const running = await one<any>(db, "SELECT id FROM experiments WHERE store_id=? AND status='ACTIVE' AND ends_at>? LIMIT 1", actor.storeId, timestamp);
  if (running) throw conflict('当前已有进行中的课堂排版实验，请先结束后再创建', 'EXPERIMENT_ALREADY_ACTIVE');
  const placeholders = body.classIds.map(() => '?').join(',');
  const classes = await all<any>(db, `SELECT id FROM classes WHERE store_id=? AND status='ACTIVE' AND id IN (${placeholders})`, actor.storeId, ...body.classIds);
  if (classes.length !== body.classIds.length) throw bad('只能选择当前门店中有效的班级', 'EXPERIMENT_CLASS_INVALID');
  const experimentId = id(), startedAt = timestamp, endsAt = new Date(Date.now() + body.durationDays * 86400_000).toISOString();
  const assignments = assignExperimentVariants(body.classIds, experimentId);
  try { await db.batch([
    stmt(db, `INSERT INTO experiments(id,store_id,name,hypothesis,version,primary_metric,guardrail_metric,status,starts_at,ends_at,created_by,created_at,updated_at)
      VALUES(?,?,?,?,?,?,'FAILURE_RATE','ACTIVE',?,?,?,?,?)`,
      experimentId, actor.storeId, body.name, body.hypothesis, 'compact-roster-v1', body.primaryMetric, startedAt, endsAt, actor.id, timestamp, timestamp),
    ...assignments.map((assignment) => stmt(db,
      'INSERT INTO experiment_assignments(experiment_id,store_id,class_id,variant,assigned_at) VALUES(?,?,?,?,?)',
      experimentId, actor.storeId, assignment.classId, assignment.variant, timestamp)),
    auditStmt(db, actor.id, 'experiment.created', 'experiment', experimentId, {
      version: 'compact-roster-v1', primaryMetric: body.primaryMetric, guardrailMetric: 'FAILURE_RATE',
      durationDays: body.durationDays, classCount: assignments.length,
    }),
  ]); } catch (error) {
    if (/UNIQUE constraint failed: experiments\.store_id/i.test(String((error as any)?.message ?? error))) {
      throw conflict('当前已有进行中的课堂排版实验，请先结束后再创建', 'EXPERIMENT_ALREADY_ACTIVE');
    }
    throw error;
  }
  const experiment = await one<any>(db, `SELECT id,name,hypothesis,version,primary_metric AS primaryMetric,guardrail_metric AS guardrailMetric,
      status,starts_at AS startsAt,ends_at AS endsAt,created_by AS createdBy,created_at AS createdAt
    FROM experiments WHERE id=? AND store_id=?`, experimentId, actor.storeId);
  return c.json(await experimentDetail(db, actor.storeId, experiment, timestamp, await storeTz(db, actor.storeId)), 201);
});

experiments.post('/admin/:id/finish', requireRole('ADMIN'), async (c) => {
  const actor = c.get('actor'), db = c.env.DB, experimentId = c.req.param('id'), timestamp = now();
  const experiment = await one<any>(db, 'SELECT id,status FROM experiments WHERE id=? AND store_id=?', experimentId, actor.storeId);
  if (!experiment) throw notFound('找不到这个实验');
  if (experiment.status === 'ACTIVE') {
    await db.batch([
      stmt(db, "UPDATE experiments SET status='COMPLETED',ends_at=CASE WHEN ends_at>? AND starts_at<? THEN ? ELSE ends_at END,updated_at=? WHERE id=? AND store_id=? AND status='ACTIVE'",
        timestamp, timestamp, timestamp, timestamp, experimentId, actor.storeId),
      auditStmt(db, actor.id, 'experiment.completed', 'experiment', experimentId),
    ]);
  }
  return c.json({ id: experimentId, status: 'COMPLETED' });
});

experiments.get('/teacher/active', requireRole('TEACHER'), async (c) => {
  const actor = c.get('actor'), db = c.env.DB, classId = c.req.query('classId'), timestamp = now();
  if (!classId) return c.json({ assignment: null });
  const assignment = await one<any>(db, `SELECT e.id AS experimentId,e.name,e.version,e.starts_at AS startsAt,e.ends_at AS endsAt,
      a.class_id AS classId,a.variant
    FROM experiments e JOIN experiment_assignments a ON a.experiment_id=e.id AND a.store_id=e.store_id
    JOIN classes c ON c.id=a.class_id AND c.store_id=a.store_id AND c.status='ACTIVE'
    JOIN class_members cm ON cm.class_id=a.class_id AND cm.member_role='TEACHER' AND cm.user_id=?
    WHERE e.store_id=? AND a.class_id=? AND e.status='ACTIVE' AND e.starts_at<=? AND e.ends_at>? LIMIT 1`,
    actor.id, actor.storeId, classId, timestamp, timestamp);
  return c.json({ assignment: assignment ?? null });
});

experiments.post('/teacher/exposures', requireRole('TEACHER'), async (c) => {
  const actor = c.get('actor'), db = c.env.DB, body = exposureInput.parse(await c.req.json()), timestamp = now();
  const eligible = await one<any>(db, `SELECT e.id AS experimentId,a.class_id AS classId,a.variant,s.id AS lessonSessionId
    FROM experiments e JOIN experiment_assignments a ON a.experiment_id=e.id AND a.store_id=e.store_id
    JOIN classes c ON c.id=a.class_id AND c.store_id=a.store_id AND c.status='ACTIVE'
    JOIN class_members cm ON cm.class_id=a.class_id AND cm.member_role='TEACHER' AND cm.user_id=?
    JOIN lesson_sessions s ON s.id=? AND s.store_id=e.store_id AND s.class_id=a.class_id
      AND s.status IN ('SCHEDULED','IN_PROGRESS') AND s.starts_at<=?
    WHERE e.id=? AND e.store_id=? AND e.status='ACTIVE' AND e.starts_at<=? AND e.ends_at>? LIMIT 1`,
    actor.id, body.lessonSessionId, timestamp, body.experimentId, actor.storeId, timestamp, timestamp);
  if (!eligible) throw notFound('这节课堂当前没有可记录的实验分组');
  const inserted = await db.prepare(`INSERT OR IGNORE INTO experiment_exposures
    (id,experiment_id,store_id,class_id,lesson_session_id,teacher_id,flow_id,variant,exposed_at) VALUES(?,?,?,?,?,?,?,?,?)`)
    .bind(id(), eligible.experimentId, actor.storeId, eligible.classId, eligible.lessonSessionId, actor.id, body.flowId, eligible.variant, timestamp).run();
  const saved = await one<any>(db, `SELECT id,variant,flow_id AS flowId,exposed_at AS exposedAt
    FROM experiment_exposures WHERE experiment_id=? AND lesson_session_id=? AND store_id=?`,
    eligible.experimentId, eligible.lessonSessionId, actor.storeId);
  return c.json({ recorded: saved?.flowId === body.flowId, idempotent: inserted.meta?.changes === 0, ...saved });
});
