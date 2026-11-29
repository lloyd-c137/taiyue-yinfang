// 海报 A/B 实验数据记录（含建立数据基线、周期消课核对、线下兴趣快录、护栏巡检与 DID 导出）
import { Hono } from 'hono';
import { z } from 'zod';
import { Env, Actor, all, one, stmt, now, id, bad, conflict, notFound, auditStmt } from '../lib/core';
import { requireAuth, requireModule, requireRole } from '../lib/auth';
import { computeExperimentSummary, type GroupCode } from '../services/experiment-logs';
import { csvCell } from '../lib/csv';
import { sha256Hex } from '../lib/crypto';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };

const EVENT_TYPES = ['poster_view', 'poster_ask', 'interest_express', 'goal_set', 'motivation_signal', 'parent_inquiry', 'complaint_feedback'] as const;
const ATTRIBUTION_SOURCES = ['UNKNOWN', 'POSTER', 'PEER', 'TEACHER_MENTION', 'MALL_BROWSE'] as const;

const cohortInput = z.object({
  classId: z.string().min(1).max(80).nullable().optional(),
  className: z.string().trim().min(1).max(80),
  classroomLabel: z.string().trim().max(80).default(''),
  ageBand: z.string().trim().max(40).default(''),
  groupCode: z.string().trim().regex(/^[A-Za-z0-9_-]{1,16}$/),
  groupRole: z.enum(['TREATMENT', 'CONTROL']).default('CONTROL'),
  posterFileKey: z.string().max(240).nullable().optional(),
  teacherId: z.string().min(1).max(80).nullable().optional(),
  teacherName: z.string().trim().max(60).default(''),
}).strict();

const createExpInput = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9._-]{2,40}$/, '实验编号只支持字母、数字、-、_、.').optional(),
  name: z.string().trim().min(1).max(160),
  hypothesis: z.string().trim().max(1000).default('积分兑换海报能提高学生对玩具印章的兴趣，促进持续到课，从而提升有效消课率。'),
  posterVariant: z.string().trim().max(120).default(''),
  posterFileKey: z.string().max(240).nullable().optional(),
  baselineMode: z.enum(['HISTORICAL', 'LIVE']).default('HISTORICAL'),
  baselineStart: z.string().max(40).nullable().optional(),
  baselineEnd: z.string().max(40).nullable().optional(),
  interventionStart: z.string().max(40).nullable().optional(),
  interventionEnd: z.string().max(40).nullable().optional(),
  cohorts: z.array(cohortInput).min(2).max(20),
}).strict();

const patchExpInput = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  hypothesis: z.string().trim().max(1000).optional(),
  posterVariant: z.string().trim().max(120).optional(),
  baselineMode: z.enum(['HISTORICAL', 'LIVE']).optional(),
  baselineStart: z.string().max(40).nullable().optional(),
  baselineEnd: z.string().max(40).nullable().optional(),
  interventionStart: z.string().max(40).nullable().optional(),
  interventionEnd: z.string().max(40).nullable().optional(),
  status: z.enum(['DRAFT', 'BASELINE', 'INTERVENTION', 'COMPLETED']).optional(),
}).strict();

const participantBatchInput = z.object({
  cohortId: z.string().min(1).max(80),
  items: z.array(z.object({
    studentId: z.string().min(1).max(80).nullable().optional(),
    studentName: z.string().trim().min(1).max(60),
    ageYears: z.number().int().min(3).max(25).nullable().optional(),
    initialCredits: z.number().min(0).max(10000).default(0),
    note: z.string().trim().max(200).default(''),
  }).strict()).min(1).max(200),
}).strict();

const participantPatchInput = z.object({
  status: z.enum(['LOCKED', 'DROPPED', 'LATE_JOIN']).optional(),
  initialCredits: z.number().min(0).max(10000).optional(),
  ageYears: z.number().int().min(3).max(25).nullable().optional(),
  note: z.string().trim().max(200).optional(),
}).strict();

const snapshotInput = z.object({
  kind: z.enum(['BASELINE', 'PERIOD_CREDIT', 'GUARDRAIL']),
  cohortId: z.string().min(1).max(80),
  phase: z.enum(['BASELINE', 'INTERVENTION']),
  periodStart: z.string().min(8).max(40),
  periodEnd: z.string().min(8).max(40),
  openingCredits: z.number().min(0).max(100000).default(0),
  addedCredits: z.number().min(0).max(100000).default(0),
  consumedCredits: z.number().min(0).max(100000).default(0),
  scheduledAttendances: z.number().int().min(0).max(100000).default(0),
  actualAttendances: z.number().int().min(0).max(100000).default(0),
  avgGapDays: z.number().min(0).max(365).nullable().optional(),
  posterIntact: z.boolean().nullable().optional(),
  noContamination: z.boolean().nullable().optional(),
  teacherExtraMinutes: z.number().min(0).max(600).nullable().optional(),
  workloadScore: z.number().int().min(1).max(5).nullable().optional(),
  rewardCostYuan: z.number().min(0).max(100000).nullable().optional(),
  complaintCount: z.number().int().min(0).max(1000).default(0),
  dataSource: z.enum(['SYSTEM_PULL', 'HISTORICAL_LEDGER', 'MANUAL']).default('MANUAL'),
  evidenceFileKey: z.string().max(240).nullable().optional(),
  note: z.string().trim().max(1000).default(''),
}).strict();

const eventBatchInput = z.object({
  cohortId: z.string().min(1).max(80),
  phase: z.enum(['BASELINE', 'INTERVENTION']),
  students: z.array(z.object({
    studentId: z.string().min(1).max(80).nullable().optional(),
    studentName: z.string().trim().min(1).max(60),
  }).strict()).min(1).max(50),
  teacherId: z.string().min(1).max(80).nullable().optional(),
  teacherName: z.string().trim().max(60).default(''),
  lessonSessionId: z.string().min(1).max(80).nullable().optional(),
  eventType: z.enum(EVENT_TYPES),
  attributionSource: z.enum(ATTRIBUTION_SOURCES).default('UNKNOWN'),
  modelId: z.string().min(1).max(80).nullable().optional(),
  interestKeyword: z.string().trim().max(80).default(''),
  note: z.string().trim().max(500).default(''),
  occurredAt: z.string().min(8).max(40).optional(),
}).strict();

const voidInput = z.object({ reason: z.string().trim().min(2).max(200) }).strict();

export const experimentLogs = new Hono<H>();
experimentLogs.use('*', requireAuth(), requireRole('TECH'));

async function loadExperiment(db: D1Database, storeId: string, expId: string) {
  const row = await one<any>(db, `SELECT id, store_id AS storeId, code, name, hypothesis, poster_variant AS posterVariant,
      poster_file_key AS posterFileKey, baseline_mode AS baselineMode, baseline_start AS baselineStart, baseline_end AS baselineEnd,
      intervention_start AS interventionStart, intervention_end AS interventionEnd,
      baseline_locked_at AS baselineLockedAt, baseline_locked_by AS baselineLockedBy,
      status, created_by AS createdBy, created_at AS createdAt, updated_at AS updatedAt
    FROM field_experiments WHERE id=? AND store_id=?`, expId, storeId);
  if (!row) throw notFound('找不到这个实验档案');
  return row;
}

function defaultPosterTitle(filename: string) {
  const clean = filename.replace(/\.[^.]+$/, '').trim().slice(0, 80);
  return clean || '未命名海报';
}

const posterPatchInput = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  note: z.string().trim().max(240).optional(),
}).strict();

/** 海报素材库：列表（供 TECH 素材库页面与新建实验弹窗直接点选） */
experimentLogs.get('/posters', async (c) => {
  const storeId = c.get('actor').storeId;
  const rows = await all<any>(c.env.DB, `SELECT p.id, p.title, p.file_key AS fileKey, p.note, p.created_at AS createdAt,
      COALESCE(u.display_name, '') AS uploadedByName, COALESCE(f.size, 0) AS size
    FROM poster_assets p
    LEFT JOIN users u ON u.id = p.uploaded_by
    LEFT JOIN files f ON f.key = p.file_key
    WHERE p.store_id=? AND p.archived_at IS NULL
    ORDER BY p.created_at DESC LIMIT 200`, storeId);
  return c.json({ items: rows });
});

/** 海报素材库：上传新海报（存入 R2 并登记到素材库） */
experimentLogs.post('/posters', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) throw bad('请选择要上传的海报图片');
  const ct = file.type || 'image/jpeg';
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(ct)) throw bad('海报素材仅支持 PNG / JPG / WEBP 图片');
  if (file.size < 1 || file.size > 15 * 1024 * 1024) throw bad('海报图片大小需在 15 MB 以内');
  const rawTitle = String(form.get('title') ?? '').trim().slice(0, 80);
  const title = rawTitle || defaultPosterTitle(file.name || '');
  const note = String(form.get('note') ?? '').trim().slice(0, 240);
  const buf = await file.arrayBuffer();
  const hash = await sha256Hex(buf);
  const ext = ct === 'image/png' ? 'png' : ct === 'image/webp' ? 'webp' : 'jpg';
  const pid = id(), ts = now();
  const key = `experiment-posters/${pid}.${ext}`;
  await c.env.FILES.put(key, buf, { httpMetadata: { contentType: ct } });
  await db.batch([
    stmt(db, 'INSERT INTO files (key, kind, content_type, size, sha256, created_by, created_at) VALUES (?,?,?,?,?,?,?)', key, 'experiment_poster', ct, file.size, hash, actor.id, ts),
    stmt(db, 'INSERT INTO poster_assets (id, store_id, title, file_key, note, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?)', pid, actor.storeId, title, key, note, actor.id, ts),
    auditStmt(db, actor.id, 'field_experiment.poster.upload', 'poster_asset', pid, { title, fileKey: key, size: file.size }),
  ]);
  return c.json({ id: pid, title, fileKey: key, key, note, size: file.size, createdAt: ts }, 201);
});

/** 海报素材库：重命名 / 修改备注 */
experimentLogs.patch('/posters/:posterId', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const body = posterPatchInput.parse(await c.req.json());
  const existing = await one<any>(db, 'SELECT id, title, note FROM poster_assets WHERE id=? AND store_id=? AND archived_at IS NULL', c.req.param('posterId'), actor.storeId);
  if (!existing) throw notFound('找不到这张海报素材');
  const title = body.title ?? existing.title;
  const note = body.note ?? existing.note;
  await db.batch([
    stmt(db, 'UPDATE poster_assets SET title=?, note=? WHERE id=?', title, note, existing.id),
    auditStmt(db, actor.id, 'field_experiment.poster.update', 'poster_asset', existing.id, { title }),
  ]);
  return c.json({ ok: true, id: existing.id, title, note });
});

/** 海报素材库：移除（软删除，保留历史实验引用） */
experimentLogs.delete('/posters/:posterId', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const existing = await one<any>(db, 'SELECT id, title FROM poster_assets WHERE id=? AND store_id=? AND archived_at IS NULL', c.req.param('posterId'), actor.storeId);
  if (!existing) throw notFound('找不到这张海报素材');
  await db.batch([
    stmt(db, 'UPDATE poster_assets SET archived_at=? WHERE id=?', now(), existing.id),
    auditStmt(db, actor.id, 'field_experiment.poster.delete', 'poster_asset', existing.id, { title: existing.title }),
  ]);
  return c.json({ ok: true });
});

/** 上传海报素材图片（兼容快捷上传，同时自动收入海报素材库） */
experimentLogs.post('/poster-asset', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) throw bad('请选择要上传的海报图片');
  const ct = file.type || 'image/jpeg';
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(ct)) throw bad('海报素材仅支持 PNG / JPG / WEBP 图片');
  if (file.size < 1 || file.size > 15 * 1024 * 1024) throw bad('海报图片大小需在 15 MB 以内');
  const title = String(form.get('title') ?? '').trim().slice(0, 80) || defaultPosterTitle(file.name || '');
  const buf = await file.arrayBuffer();
  const hash = await sha256Hex(buf);
  const ext = ct === 'image/png' ? 'png' : ct === 'image/webp' ? 'webp' : 'jpg';
  const pid = id(), ts = now();
  const key = `experiment-posters/${pid}.${ext}`;
  await c.env.FILES.put(key, buf, { httpMetadata: { contentType: ct } });
  await db.batch([
    stmt(db, 'INSERT INTO files (key, kind, content_type, size, sha256, created_by, created_at) VALUES (?,?,?,?,?,?,?)', key, 'experiment_poster', ct, file.size, hash, actor.id, ts),
    stmt(db, 'INSERT INTO poster_assets (id, store_id, title, file_key, note, uploaded_by, created_at) VALUES (?,?,?,?,?,?,?)', pid, actor.storeId, title, key, '', actor.id, ts),
    auditStmt(db, actor.id, 'field_experiment.poster.upload', 'poster_asset', pid, { title, fileKey: key, size: file.size }),
  ]);
  return c.json({ id: pid, title, key, fileKey: key, size: file.size }, 201);
});

experimentLogs.get('/', async (c) => {
  const storeId = c.get('actor').storeId;
  const rows = await all<any>(c.env.DB, `SELECT e.id, e.code, e.name, e.poster_variant AS posterVariant, e.poster_file_key AS posterFileKey,
      e.baseline_mode AS baselineMode, e.baseline_start AS baselineStart, e.baseline_end AS baselineEnd,
      e.intervention_start AS interventionStart, e.intervention_end AS interventionEnd,
      e.baseline_locked_at AS baselineLockedAt, e.status, e.created_at AS createdAt,
      (SELECT COUNT(*) FROM field_experiment_participants p WHERE p.experiment_id=e.id AND p.status='LOCKED') AS participantCount,
      (SELECT COUNT(*) FROM field_experiment_events ev WHERE ev.experiment_id=e.id AND ev.voided_at IS NULL) AS eventCount,
      (SELECT COUNT(*) FROM field_experiment_snapshots sp WHERE sp.experiment_id=e.id AND sp.voided_at IS NULL) AS snapshotCount
    FROM field_experiments e WHERE e.store_id=? ORDER BY e.created_at DESC LIMIT 50`, storeId);
  return c.json({ items: rows });
});

experimentLogs.post('/', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const body = createExpInput.parse(await c.req.json());
  const hasTreat = body.cohorts.some((x) => x.groupRole === 'TREATMENT');
  const hasCtrl = body.cohorts.some((x) => x.groupRole === 'CONTROL');
  if (!hasTreat || !hasCtrl) throw bad('实验必须同时包含至少 1 个实验组和 1 个对照组');

  const expId = id(), ts = now();
  const code = body.code || `EXP-${ts.slice(2, 10).replace(/-/g, '')}-${expId.slice(-4)}`;
  const dup = await one(db, 'SELECT id FROM field_experiments WHERE store_id=? AND code=?', actor.storeId, code);
  if (dup) throw conflict('这个实验编号已存在，请换一个编号');

  const firstPoster = body.posterFileKey ?? body.cohorts.find((x) => x.posterFileKey)?.posterFileKey ?? null;
  const stmts: D1PreparedStatement[] = [
    stmt(db, `INSERT INTO field_experiments (id, store_id, code, name, hypothesis, poster_variant, poster_file_key, baseline_mode, baseline_start, baseline_end, intervention_start, intervention_end, status, created_by, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'BASELINE',?,?,?)`,
      expId, actor.storeId, code, body.name, body.hypothesis, body.posterVariant, firstPoster, body.baselineMode,
      body.baselineStart ?? null, body.baselineEnd ?? null, body.interventionStart ?? null, body.interventionEnd ?? null,
      actor.id, ts, ts),
  ];
  for (const co of body.cohorts) {
    stmts.push(stmt(db, `INSERT INTO field_experiment_cohorts (id, experiment_id, store_id, class_id, class_name, classroom_label, age_band, group_code, group_role, poster_file_key, teacher_id, teacher_name, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id(), expId, actor.storeId, co.classId ?? null, co.className, co.classroomLabel, co.ageBand, co.groupCode, co.groupRole, co.posterFileKey ?? null, co.teacherId ?? null, co.teacherName, ts));
  }
  stmts.push(auditStmt(db, actor.id, 'field_experiment.create', 'field_experiment', expId, { code, cohorts: body.cohorts.length }));
  await db.batch(stmts);
  return c.json({ id: expId, code }, 201);
});

experimentLogs.post('/:id/cohorts', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const co = cohortInput.parse(await c.req.json());
  const cid = id(), ts = now();
  await db.batch([
    stmt(db, `INSERT INTO field_experiment_cohorts (id, experiment_id, store_id, class_id, class_name, classroom_label, age_band, group_code, group_role, poster_file_key, teacher_id, teacher_name, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      cid, exp.id, actor.storeId, co.classId ?? null, co.className, co.classroomLabel, co.ageBand, co.groupCode, co.groupRole, co.posterFileKey ?? null, co.teacherId ?? null, co.teacherName, ts),
    auditStmt(db, actor.id, 'field_experiment.cohort.add', 'field_experiment', exp.id, { cohortId: cid, groupCode: co.groupCode, groupRole: co.groupRole }),
  ]);
  return c.json({ id: cid }, 201);
});

experimentLogs.get('/:id', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const [cohorts, participants, events, snapshots] = await Promise.all([
    all<any>(db, `SELECT id, class_id AS classId, class_name AS className, classroom_label AS classroomLabel, age_band AS ageBand,
        group_code AS groupCode, group_role AS groupRole, poster_file_key AS posterFileKey,
        teacher_id AS teacherId, teacher_name AS teacherName, created_at AS createdAt
      FROM field_experiment_cohorts WHERE store_id=? AND experiment_id=? ORDER BY CASE WHEN group_role='TREATMENT' THEN 0 ELSE 1 END, group_code, class_name`, actor.storeId, exp.id),
    all<any>(db, `SELECT id, cohort_id AS cohortId, class_id AS classId, student_id AS studentId, student_name AS studentName,
        age_years AS ageYears, group_code AS groupCode, initial_credits AS initialCredits, status, note, locked_at AS lockedAt
      FROM field_experiment_participants WHERE store_id=? AND experiment_id=? ORDER BY group_code, student_name`, actor.storeId, exp.id),
    all<any>(db, `SELECT e.id, e.group_code AS groupCode, e.phase, e.cohort_id AS cohortId, e.class_id AS classId, e.class_name AS className,
        e.student_id AS studentId, e.student_name AS studentName, e.teacher_id AS teacherId, e.teacher_name AS teacherName,
        e.event_type AS eventType, e.attribution_source AS attributionSource, e.model_id AS modelId, m.title AS modelTitle,
        e.interest_keyword AS interestKeyword, e.note, e.occurred_at AS occurredAt, e.voided_at AS voidedAt, e.void_reason AS voidReason,
        u.display_name AS recordedByName, e.created_at AS createdAt
      FROM field_experiment_events e LEFT JOIN models m ON m.id=e.model_id LEFT JOIN users u ON u.id=e.recorded_by
      WHERE e.store_id=? AND e.experiment_id=? ORDER BY e.occurred_at DESC, e.created_at DESC LIMIT 500`, actor.storeId, exp.id),
    all<any>(db, `SELECT s.id, s.kind, s.group_code AS groupCode, s.phase, s.cohort_id AS cohortId, s.class_id AS classId, s.class_name AS className,
        s.period_start AS periodStart, s.period_end AS periodEnd, s.opening_credits AS openingCredits, s.added_credits AS addedCredits,
        s.consumed_credits AS consumedCredits, s.scheduled_attendances AS scheduledAttendances, s.actual_attendances AS actualAttendances,
        s.avg_gap_days AS avgGapDays, s.poster_intact AS posterIntact, s.no_contamination AS noContamination,
        s.teacher_extra_minutes AS teacherExtraMinutes, s.workload_score AS workloadScore, s.reward_cost_cents AS rewardCostCents,
        s.complaint_count AS complaintCount, s.data_source AS dataSource, s.evidence_file_key AS evidenceFileKey, s.note,
        s.voided_at AS voidedAt, s.void_reason AS voidReason, u.display_name AS recordedByName, s.created_at AS createdAt
      FROM field_experiment_snapshots s LEFT JOIN users u ON u.id=s.recorded_by
      WHERE s.store_id=? AND s.experiment_id=? ORDER BY s.created_at DESC LIMIT 300`, actor.storeId, exp.id),
  ]);

  // 跨组串组检查（同一学生同时出现在多个分组）
  const groupByStudent = new Map<string, Set<string>>();
  for (const p of participants) {
    if (p.status !== 'LOCKED') continue;
    const key = p.studentId ?? `name:${p.studentName}`;
    if (!groupByStudent.has(key)) groupByStudent.set(key, new Set());
    groupByStudent.get(key)!.add(p.groupCode);
  }
  const overlapStudents = [...groupByStudent.entries()].filter(([, set]) => set.size > 1).map(([k]) => k);

  const summary = computeExperimentSummary(
    snapshots,
    events.map((e) => ({
      groupCode: e.groupCode as GroupCode,
      phase: e.phase,
      studentKey: e.studentId ?? `name:${e.studentName}`,
      eventType: e.eventType,
      attributionSource: e.attributionSource,
      voidedAt: e.voidedAt,
    })),
    participants,
    cohorts.map((co) => ({ groupCode: co.groupCode, groupRole: co.groupRole })),
  );

  return c.json({ experiment: exp, cohorts, participants, events, snapshots, summary, overlapStudents });
});

experimentLogs.patch('/:id', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const body = patchExpInput.parse(await c.req.json());
  const map: Record<string, string> = {
    name: 'name', hypothesis: 'hypothesis', posterVariant: 'poster_variant', baselineMode: 'baseline_mode',
    baselineStart: 'baseline_start', baselineEnd: 'baseline_end', interventionStart: 'intervention_start',
    interventionEnd: 'intervention_end', status: 'status',
  };
  const cols: string[] = [], vals: unknown[] = [];
  for (const [k, col] of Object.entries(map)) {
    if ((body as any)[k] !== undefined) { cols.push(`${col}=?`); vals.push((body as any)[k]); }
  }
  if (!cols.length) return c.json({ ok: true });
  const ts = now();
  await db.batch([
    stmt(db, `UPDATE field_experiments SET ${cols.join(',')}, updated_at=? WHERE id=? AND store_id=?`, ...vals, ts, exp.id, actor.storeId),
    auditStmt(db, actor.id, 'field_experiment.update', 'field_experiment', exp.id, body),
  ]);
  return c.json({ ok: true });
});

/** 一键导入所选班级现有在读学生并锁定名单快照 */
experimentLogs.post('/:id/participants/import-classes', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const cohorts = await all<any>(db, 'SELECT * FROM field_experiment_cohorts WHERE store_id=? AND experiment_id=? AND class_id IS NOT NULL', actor.storeId, exp.id);
  if (!cohorts.length) throw bad('当前实验尚未关联系统班级，请先绑定班级或手动录入学生名单');

  const existing = await all<{ student_id: string | null; group_code: string }>(db, 'SELECT student_id, group_code FROM field_experiment_participants WHERE store_id=? AND experiment_id=?', actor.storeId, exp.id);
  const existingKeys = new Set(existing.filter((x) => x.student_id).map((x) => `${x.student_id}:${x.group_code}`));
  const ts = now();
  const stmts: D1PreparedStatement[] = [];
  let added = 0;

  for (const co of cohorts) {
    const members = await all<any>(db, `SELECT u.id, u.display_name AS name,
        COALESCE((SELECT SUM(l.credits_delta) FROM course_credit_ledger l JOIN course_packages p ON p.id=l.package_id WHERE l.store_id=u.store_id AND l.student_id=u.id AND p.status='ACTIVE'), 0) AS credits
      FROM class_members cm JOIN users u ON u.id=cm.user_id AND u.store_id=? AND u.role='STUDENT' AND u.status='ACTIVE'
      WHERE cm.class_id=? AND cm.member_role='STUDENT' ORDER BY u.display_name`, actor.storeId, co.class_id);
    for (const m of members) {
      const k = `${m.id}:${co.group_code}`;
      if (existingKeys.has(k)) continue;
      existingKeys.add(k);
      added++;
      stmts.push(stmt(db, `INSERT INTO field_experiment_participants (id, experiment_id, store_id, cohort_id, class_id, student_id, student_name, group_code, initial_credits, status, locked_at)
        VALUES (?,?,?,?,?,?,?,?,?,'LOCKED',?)`,
        id(), exp.id, actor.storeId, co.id, co.class_id, m.id, m.name, co.group_code, Math.max(0, Number(m.credits || 0)), ts));
    }
  }
  if (stmts.length) {
    stmts.push(auditStmt(db, actor.id, 'field_experiment.participants.import', 'field_experiment', exp.id, { added }));
    await db.batch(stmts);
  }
  return c.json({ ok: true, added });
});

/** 手动/批量粘贴添加学生到指定班级分组 */
experimentLogs.post('/:id/participants', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const body = participantBatchInput.parse(await c.req.json());
  const cohort = await one<any>(db, 'SELECT * FROM field_experiment_cohorts WHERE id=? AND experiment_id=? AND store_id=?', body.cohortId, exp.id, actor.storeId);
  if (!cohort) throw bad('找不到指定的实验班级分组');

  const ts = now();
  const stmts: D1PreparedStatement[] = body.items.map((item) =>
    stmt(db, `INSERT INTO field_experiment_participants (id, experiment_id, store_id, cohort_id, class_id, student_id, student_name, age_years, group_code, initial_credits, status, note, locked_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,'LOCKED',?,?)`,
      id(), exp.id, actor.storeId, cohort.id, cohort.class_id ?? null, item.studentId ?? null, item.studentName, item.ageYears ?? null, cohort.group_code, item.initialCredits, item.note, ts),
  );
  stmts.push(auditStmt(db, actor.id, 'field_experiment.participants.add', 'field_experiment', exp.id, { cohortId: cohort.id, count: body.items.length }));
  await db.batch(stmts);
  return c.json({ ok: true, added: body.items.length }, 201);
});

experimentLogs.patch('/:id/participants/:pid', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const body = participantPatchInput.parse(await c.req.json());
  const cols: string[] = [], vals: unknown[] = [];
  if (body.status !== undefined) { cols.push('status=?'); vals.push(body.status); }
  if (body.initialCredits !== undefined) { cols.push('initial_credits=?'); vals.push(body.initialCredits); }
  if (body.ageYears !== undefined) { cols.push('age_years=?'); vals.push(body.ageYears); }
  if (body.note !== undefined) { cols.push('note=?'); vals.push(body.note); }
  if (!cols.length) return c.json({ ok: true });
  await db.batch([
    stmt(db, `UPDATE field_experiment_participants SET ${cols.join(',')} WHERE id=? AND experiment_id=? AND store_id=?`, ...vals, c.req.param('pid'), exp.id, actor.storeId),
    auditStmt(db, actor.id, 'field_experiment.participant.update', 'field_experiment', exp.id, { participantId: c.req.param('pid'), ...body }),
  ]);
  return c.json({ ok: true });
});

/** 锁定或审计解锁数据基线 */
experimentLogs.post('/:id/baseline/lock', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const body = z.object({ action: z.enum(['lock', 'unlock']).default('lock'), reason: z.string().trim().max(200).optional() }).parse(await c.req.json().catch(() => ({})));
  const ts = now();
  if (body.action === 'unlock') {
    if (!body.reason || body.reason.length < 2) throw bad('解锁已锁定基线需要填写原因（将写入审计日志）');
    await db.batch([
      stmt(db, "UPDATE field_experiments SET baseline_locked_at=NULL, baseline_locked_by=NULL, status='BASELINE', updated_at=? WHERE id=? AND store_id=?", ts, exp.id, actor.storeId),
      auditStmt(db, actor.id, 'field_experiment.baseline.unlock', 'field_experiment', exp.id, { reason: body.reason }),
    ]);
    return c.json({ ok: true, locked: false });
  }
  const baseRows = await all<any>(db, `SELECT s.group_code, COALESCE(c.group_role, CASE WHEN s.group_code LIKE 'A%' THEN 'TREATMENT' ELSE 'CONTROL' END) AS group_role
    FROM field_experiment_snapshots s LEFT JOIN field_experiment_cohorts c ON c.id=s.cohort_id
    WHERE s.store_id=? AND s.experiment_id=? AND s.kind='BASELINE' AND s.voided_at IS NULL`, actor.storeId, exp.id);
  const hasTreat = baseRows.some((r) => r.group_role === 'TREATMENT');
  const hasCtrl = baseRows.some((r) => r.group_role === 'CONTROL');
  if (!hasTreat || !hasCtrl) throw bad('请先录入实验组和对照组的数据基线后再锁定');
  await db.batch([
    stmt(db, "UPDATE field_experiments SET baseline_locked_at=?, baseline_locked_by=?, status='INTERVENTION', updated_at=? WHERE id=? AND store_id=?", ts, actor.id, ts, exp.id, actor.storeId),
    auditStmt(db, actor.id, 'field_experiment.baseline.lock', 'field_experiment', exp.id, { lockedAt: ts }),
  ]);
  return c.json({ ok: true, locked: true, lockedAt: ts });
});

/** 从系统现有课包与排课数据拉取指定班级在指定周期的课时和到课统计，辅助基线/周期预填 */
experimentLogs.get('/:id/system-metrics', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const cohortId = c.req.query('cohortId') ?? '';
  const periodStart = c.req.query('periodStart') ?? '';
  const periodEnd = c.req.query('periodEnd') ?? '';
  if (!cohortId || !periodStart || !periodEnd) throw bad('请提供班级分组和起止日期');
  const cohort = await one<any>(db, 'SELECT * FROM field_experiment_cohorts WHERE id=? AND experiment_id=? AND store_id=?', cohortId, exp.id, actor.storeId);
  if (!cohort) throw bad('找不到指定的实验班级分组');

  const locked = await all<{ student_id: string }>(db, "SELECT student_id FROM field_experiment_participants WHERE store_id=? AND experiment_id=? AND cohort_id=? AND status='LOCKED' AND student_id IS NOT NULL", actor.storeId, exp.id, cohort.id);
  const studentIds = locked.map((x) => x.student_id);
  const fromIso = periodStart.length === 10 ? `${periodStart}T00:00:00.000Z` : periodStart;
  const toIso = periodEnd.length === 10 ? `${periodEnd}T23:59:59.999Z` : periodEnd;

  let openingCredits = 0, addedCredits = 0, consumedCredits = 0, scheduledAttendances = 0, actualAttendances = 0;
  if (studentIds.length > 0) {
    const ph = studentIds.map(() => '?').join(',');
    const [openRow, periodLedger, attRow] = await Promise.all([
      one<{ n: number }>(db, `SELECT COALESCE(SUM(credits_delta),0) AS n FROM course_credit_ledger WHERE store_id=? AND student_id IN (${ph}) AND created_at < ?`, actor.storeId, ...studentIds, fromIso),
      one<{ added: number; consumed: number }>(db, `SELECT COALESCE(SUM(CASE WHEN kind IN ('PURCHASE','GIFT') THEN credits_delta ELSE 0 END),0) AS added,
          COALESCE(-SUM(CASE WHEN kind='CONSUME' AND NOT EXISTS(SELECT 1 FROM course_credit_ledger r WHERE r.reverses_id=course_credit_ledger.id) THEN credits_delta ELSE 0 END),0) AS consumed
        FROM course_credit_ledger WHERE store_id=? AND student_id IN (${ph}) AND created_at >= ? AND created_at <= ?`, actor.storeId, ...studentIds, fromIso, toIso),
      one<{ sched: number; actual: number }>(db, `SELECT COUNT(*) AS sched, SUM(r.attendance_status IN ('PRESENT','MAKEUP')) AS actual
        FROM lesson_roster r JOIN lesson_sessions s ON s.id=r.lesson_session_id AND s.store_id=r.store_id
        WHERE r.store_id=? AND r.student_id IN (${ph}) AND s.status='COMPLETED' AND s.starts_at >= ? AND s.starts_at <= ?`, actor.storeId, ...studentIds, fromIso, toIso),
    ]);
    openingCredits = Math.max(0, Number(openRow?.n ?? 0));
    addedCredits = Math.max(0, Number(periodLedger?.added ?? 0));
    consumedCredits = Math.max(0, Number(periodLedger?.consumed ?? 0));
    scheduledAttendances = Number(attRow?.sched ?? 0);
    actualAttendances = Number(attRow?.actual ?? 0);
  }
  return c.json({ studentCount: studentIds.length, openingCredits, addedCredits, consumedCredits, scheduledAttendances, actualAttendances });
});

/** 录入基线 / 周期消课 / 护栏巡检快照 */
experimentLogs.post('/:id/snapshots', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const body = snapshotInput.parse(await c.req.json());
  if (body.kind === 'BASELINE' && exp.baselineLockedAt) {
    throw conflict('数据基线已锁定，如需修正请先审计解锁基线');
  }
  const cohort = await one<any>(db, 'SELECT * FROM field_experiment_cohorts WHERE id=? AND experiment_id=? AND store_id=?', body.cohortId, exp.id, actor.storeId);
  if (!cohort) throw bad('找不到指定的实验班级分组');

  const sid = id(), ts = now();
  const rewardCostCents = body.rewardCostYuan == null ? null : Math.round(body.rewardCostYuan * 100);
  await db.batch([
    stmt(db, `INSERT INTO field_experiment_snapshots (id, store_id, experiment_id, kind, group_code, phase, cohort_id, class_id, class_name,
        period_start, period_end, opening_credits, added_credits, consumed_credits, scheduled_attendances, actual_attendances, avg_gap_days,
        poster_intact, no_contamination, teacher_extra_minutes, workload_score, reward_cost_cents, complaint_count, data_source, evidence_file_key, note, recorded_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      sid, actor.storeId, exp.id, body.kind, cohort.group_code, body.phase, cohort.id, cohort.class_id ?? null, cohort.class_name,
      body.periodStart, body.periodEnd, body.openingCredits, body.addedCredits, body.consumedCredits, body.scheduledAttendances, body.actualAttendances,
      body.avgGapDays ?? null, body.posterIntact == null ? null : (body.posterIntact ? 1 : 0), body.noContamination == null ? null : (body.noContamination ? 1 : 0),
      body.teacherExtraMinutes ?? null, body.workloadScore ?? null, rewardCostCents, body.complaintCount, body.dataSource, body.evidenceFileKey ?? null, body.note, actor.id, ts),
    auditStmt(db, actor.id, 'field_experiment.snapshot.create', 'field_experiment', exp.id, { snapshotId: sid, kind: body.kind, group: cohort.group_code }),
  ]);
  return c.json({ id: sid }, 201);
});

experimentLogs.delete('/:id/snapshots/:sid', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const body = voidInput.parse(await c.req.json());
  const row = await one<any>(db, 'SELECT id, kind FROM field_experiment_snapshots WHERE id=? AND experiment_id=? AND store_id=? AND voided_at IS NULL', c.req.param('sid'), exp.id, actor.storeId);
  if (!row) throw notFound('找不到这条快照记录');
  if (row.kind === 'BASELINE' && exp.baselineLockedAt) throw conflict('基线已锁定，无法直接作废，请先审计解锁');
  const ts = now();
  await db.batch([
    stmt(db, 'UPDATE field_experiment_snapshots SET voided_at=?, void_reason=? WHERE id=?', ts, body.reason, row.id),
    auditStmt(db, actor.id, 'field_experiment.snapshot.void', 'field_experiment', exp.id, { snapshotId: row.id, reason: body.reason }),
  ]);
  return c.json({ ok: true });
});

/** 批量录入线下兴趣与海报互动埋点 */
experimentLogs.post('/:id/events', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const body = eventBatchInput.parse(await c.req.json());
  const cohort = await one<any>(db, 'SELECT * FROM field_experiment_cohorts WHERE id=? AND experiment_id=? AND store_id=?', body.cohortId, exp.id, actor.storeId);
  if (!cohort) throw bad('找不到指定的实验班级分组');

  const ts = now();
  const occurredAt = body.occurredAt || ts;
  const ids: string[] = [];
  const stmts: D1PreparedStatement[] = [];
  for (const s of body.students) {
    const eid = id();
    ids.push(eid);
    stmts.push(stmt(db, `INSERT INTO field_experiment_events (id, store_id, experiment_id, group_code, phase, cohort_id, class_id, class_name,
        student_id, student_name, teacher_id, teacher_name, lesson_session_id, event_type, attribution_source, model_id, interest_keyword, note, occurred_at, recorded_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      eid, actor.storeId, exp.id, cohort.group_code, body.phase, cohort.id, cohort.class_id ?? null, cohort.class_name,
      s.studentId ?? null, s.studentName, body.teacherId ?? cohort.teacher_id ?? null, body.teacherName || cohort.teacher_name || '',
      body.lessonSessionId ?? null, body.eventType, body.attributionSource, body.modelId ?? null, body.interestKeyword, body.note, occurredAt, actor.id, ts));
  }
  stmts.push(auditStmt(db, actor.id, 'field_experiment.events.create', 'field_experiment', exp.id, { count: ids.length, eventType: body.eventType, source: body.attributionSource }));
  await db.batch(stmts);
  return c.json({ ids, count: ids.length }, 201);
});

experimentLogs.delete('/:id/events/:eid', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const body = voidInput.parse(await c.req.json());
  const row = await one<any>(db, 'SELECT id FROM field_experiment_events WHERE id=? AND experiment_id=? AND store_id=? AND voided_at IS NULL', c.req.param('eid'), exp.id, actor.storeId);
  if (!row) throw notFound('找不到这条行为记录');
  const ts = now();
  await db.batch([
    stmt(db, 'UPDATE field_experiment_events SET voided_at=?, void_reason=? WHERE id=?', ts, body.reason, row.id),
    auditStmt(db, actor.id, 'field_experiment.event.void', 'field_experiment', exp.id, { eventId: row.id, reason: body.reason }),
  ]);
  return c.json({ ok: true });
});

/** 上传贴纸本/考勤表原始凭证照片至 R2 */
experimentLogs.post('/:id/evidence', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) throw bad('请选择要上传的凭证照片');
  const ct = file.type || 'image/jpeg';
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(ct)) throw bad('凭证仅支持 PNG / JPG / WEBP 图片');
  if (file.size < 1 || file.size > 10 * 1024 * 1024) throw bad('图片大小需在 10 MB 以内');
  const buf = await file.arrayBuffer();
  const hash = await sha256Hex(buf);
  const ext = ct === 'image/png' ? 'png' : ct === 'image/webp' ? 'webp' : 'jpg';
  const key = `experiment-evidence/${exp.id}/${id()}.${ext}`;
  await c.env.FILES.put(key, buf, { httpMetadata: { contentType: ct } });
  await db.batch([
    stmt(db, 'INSERT INTO files (key, kind, content_type, size, sha256, created_by, created_at) VALUES (?,?,?,?,?,?,?)', key, 'experiment_evidence', ct, file.size, hash, actor.id, now()),
    auditStmt(db, actor.id, 'field_experiment.evidence.upload', 'field_experiment', exp.id, { key, size: file.size }),
  ]);
  return c.json({ key, size: file.size }, 201);
});

/** 导出完整实验 CSV（事件或快照） */
experimentLogs.get('/:id/export', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await loadExperiment(db, actor.storeId, c.req.param('id'));
  const type = c.req.query('type') === 'snapshots' ? 'snapshots' : 'events';
  let lines: string[] = [];

  if (type === 'snapshots') {
    const rows = await all<any>(db, `SELECT kind, group_code, phase, class_name, period_start, period_end, opening_credits, added_credits, consumed_credits,
        scheduled_attendances, actual_attendances, avg_gap_days, poster_intact, no_contamination, teacher_extra_minutes, workload_score, reward_cost_cents, complaint_count, data_source, note, created_at
      FROM field_experiment_snapshots WHERE store_id=? AND experiment_id=? AND voided_at IS NULL ORDER BY created_at ASC`, actor.storeId, exp.id);
    lines = [
      '实验编号,类型,分组,阶段,班级,周期起,周期止,期初可用课时,新增可用课时,实际消耗课时,有效消课率,应到人次,实到人次,到课率,平均间隔天,海报完好,无串组污染,教师额外耗时分,负担评分,奖励成本元,投诉数,来源,备注,录入时间',
      ...rows.map((r) => {
        const denom = Number(r.opening_credits || 0) + Number(r.added_credits || 0);
        const rate = denom > 0 ? `${Math.round((Number(r.consumed_credits || 0) / denom) * 1000) / 10}%` : '';
        const att = Number(r.scheduled_attendances || 0) > 0 ? `${Math.round((Number(r.actual_attendances || 0) / Number(r.scheduled_attendances)) * 1000) / 10}%` : '';
        return [exp.code, r.kind, r.group_code, r.phase, r.class_name, r.period_start, r.period_end, r.opening_credits, r.added_credits, r.consumed_credits, rate,
          r.scheduled_attendances, r.actual_attendances, att, r.avg_gap_days ?? '', r.poster_intact ?? '', r.no_contamination ?? '',
          r.teacher_extra_minutes ?? '', r.workload_score ?? '', r.reward_cost_cents == null ? '' : (Number(r.reward_cost_cents) / 100).toFixed(2),
          r.complaint_count, r.data_source, r.note, r.created_at].map(csvCell).join(',');
      }),
    ];
  } else {
    const rows = await all<any>(db, `SELECT e.group_code, e.phase, e.class_name, e.student_id, e.student_name, e.teacher_id, e.teacher_name,
        e.event_type, e.attribution_source, e.model_id, m.title AS model_title, e.interest_keyword, e.note, e.occurred_at, e.created_at
      FROM field_experiment_events e LEFT JOIN models m ON m.id=e.model_id
      WHERE e.store_id=? AND e.experiment_id=? AND e.voided_at IS NULL ORDER BY e.occurred_at ASC`, actor.storeId, exp.id);
    lines = [
      '实验编号,分组,阶段,班级,学生ID,学生姓名,教师ID,教师姓名,事件类型,来源归因,模型ID,模型名称,意向关键词,备注,发生时间,录入时间',
      ...rows.map((r) => [exp.code, r.group_code, r.phase, r.class_name, r.student_id ?? '', r.student_name, r.teacher_id ?? '', r.teacher_name,
        r.event_type, r.attribution_source, r.model_id ?? '', r.model_title ?? '', r.interest_keyword, r.note, r.occurred_at, r.created_at].map(csvCell).join(',')),
    ];
  }
  await db.batch([auditStmt(db, actor.id, 'field_experiment.export', 'field_experiment', exp.id, { type, rows: lines.length - 1 })]);
  return new Response('\uFEFF' + lines.join('\n'), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="taiyue-${exp.code}-${type}.csv"` },
  });
});

/** 老师端「1 秒记兴趣」快捷接口（受 teacherQuickInterest 功能开关控制，关闭时返回 403） */
export const teacherInterestLogs = new Hono<H>();
teacherInterestLogs.use('*', requireAuth(), requireRole('TEACHER', 'ADMIN'), requireModule('teacherQuickInterest'));

teacherInterestLogs.get('/active', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await one<any>(db, "SELECT id, code, name, status FROM field_experiments WHERE store_id=? AND status IN ('BASELINE','INTERVENTION') ORDER BY created_at DESC LIMIT 1", actor.storeId);
  if (!exp) return c.json({ experiment: null, cohorts: [], participants: [] });
  const cohorts = await all<any>(db, 'SELECT id, class_id AS classId, class_name AS className, group_code AS groupCode FROM field_experiment_cohorts WHERE store_id=? AND experiment_id=?', actor.storeId, exp.id);
  const participants = await all<any>(db, "SELECT id, cohort_id AS cohortId, student_id AS studentId, student_name AS studentName, group_code AS groupCode FROM field_experiment_participants WHERE store_id=? AND experiment_id=? AND status='LOCKED' ORDER BY student_name", actor.storeId, exp.id);
  return c.json({ experiment: exp, cohorts, participants });
});

teacherInterestLogs.post('/', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const exp = await one<any>(db, "SELECT id, status FROM field_experiments WHERE store_id=? AND status IN ('BASELINE','INTERVENTION') ORDER BY created_at DESC LIMIT 1", actor.storeId);
  if (!exp) throw bad('当前没有进行中的海报实验');
  const body = z.object({
    cohortId: z.string().min(1).max(80),
    studentId: z.string().min(1).max(80).nullable().optional(),
    studentName: z.string().trim().min(1).max(60),
    eventType: z.enum(EVENT_TYPES).default('interest_express'),
    attributionSource: z.enum(ATTRIBUTION_SOURCES).default('UNKNOWN'),
    interestKeyword: z.string().trim().max(80).default(''),
    note: z.string().trim().max(200).default(''),
  }).strict().parse(await c.req.json());
  const cohort = await one<any>(db, 'SELECT * FROM field_experiment_cohorts WHERE id=? AND experiment_id=? AND store_id=?', body.cohortId, exp.id, actor.storeId);
  if (!cohort) throw bad('找不到该班级分组');
  const eid = id(), ts = now(), phase = exp.status === 'BASELINE' ? 'BASELINE' : 'INTERVENTION';
  await db.batch([
    stmt(db, `INSERT INTO field_experiment_events (id, store_id, experiment_id, group_code, phase, cohort_id, class_id, class_name,
        student_id, student_name, teacher_id, teacher_name, event_type, attribution_source, interest_keyword, note, occurred_at, recorded_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      eid, actor.storeId, exp.id, cohort.group_code, phase, cohort.id, cohort.class_id ?? null, cohort.class_name,
      body.studentId ?? null, body.studentName, actor.id, actor.displayName, body.eventType, body.attributionSource, body.interestKeyword, body.note, ts, actor.id, ts),
    auditStmt(db, actor.id, 'teacher.interest_log.create', 'field_experiment', exp.id, { eventId: eid, eventType: body.eventType }),
  ]);
  return c.json({ id: eid }, 201);
});
