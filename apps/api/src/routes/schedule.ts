import { Hono } from 'hono';
import { z } from 'zod';
import { Actor, Env, Settings, all, auditStmt, bad, conflict, domainEventStmt, forbidden, getSettings, id, isGuardFailure, now, one, storeDate, storeTz } from '../lib/core';
import { assertCanActOnStudent, requireAuth, requireModule, requireRole } from '../lib/auth';
import { appendCourseCredit } from '../services/course-ledger';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const schedule = new Hono<H>();

export function attendanceRequestAlreadyApplied(current: { attendance_status: string; note: string | null }, requested: { status: string; note?: string }) {
  return current.attendance_status === requested.status && (current.note ?? null) === (requested.note ?? null);
}
schedule.use('/admin/schedule-rules*', requireAuth(), requireModule('schedule'));
schedule.use('/admin/sessions*', requireAuth(), requireModule('schedule'));
schedule.use('/teacher/sessions*', requireAuth(), requireModule('schedule'));

const ruleInput = z.object({ classId: z.string().min(1).optional(), studentId: z.string().min(1).optional(), weekday: z.number().int().min(0).max(6), startsLocal: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), durationMinutes: z.number().int().min(15).max(480), validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), note: z.string().trim().max(500).optional() }).strict().refine((v) => Boolean(v.classId) !== Boolean(v.studentId), '请选择班级或单个学生').refine((v) => !v.validUntil || v.validUntil >= v.validFrom, '结束日期不能早于开始日期');
const ruleRevisionInput = z.object({ weekday: z.number().int().min(0).max(6), startsLocal: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), durationMinutes: z.number().int().min(15).max(480), validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), note: z.string().trim().max(500).nullable().optional() }).strict().refine((v) => !v.validUntil || v.validUntil >= v.validFrom, '结束日期不能早于开始日期');
const sessionTarget = { classId: z.string().min(1).optional(), studentId: z.string().min(1).optional(), scheduleRuleId: z.string().min(1).optional(), source: z.enum(['SCHEDULE','EXTRA','MAKEUP']).default('EXTRA'), makeupForSessionId: z.string().min(1).optional(), note: z.string().trim().max(500).optional() };
const sessionInput = z.union([
  z.object({ ...sessionTarget, startsAt: z.string().datetime({ offset: true }), endsAt: z.string().datetime({ offset: true }) }).strict()
    .refine((v) => Date.parse(v.endsAt) > Date.parse(v.startsAt), '结束时间需要晚于开始时间'),
  z.object({ ...sessionTarget, localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), startsLocal: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), durationMinutes: z.number().int().min(15).max(480) }).strict(),
]).refine((v) => Boolean(v.classId) !== Boolean(v.studentId), '请选择班级或单个学生');
const attendanceInput = z.object({ records: z.array(z.object({ studentId: z.string().min(1), status: z.enum(['UNCONFIRMED','PRESENT','EXCUSED','ABSENT','MAKEUP','CANCELLED']), note: z.string().trim().max(500).optional() }).strict()).min(1).max(100) }).strict().refine((v) => new Set(v.records.map((x) => x.studentId)).size === v.records.length, '学生不能重复');
const correctionInput = z.object({ studentId: z.string().min(1).max(80), status: z.enum(['PRESENT','EXCUSED','ABSENT','MAKEUP','CANCELLED']), reason: z.string().trim().min(2).max(500) }).strict();
type CreditPolicy = Pick<Settings, 'chargeMakeupLessonCredits' | 'chargeExcusedLessonCredits' | 'chargeAbsentLessonCredits'>;
const creditPolicyFromSettings = (settings: Settings): CreditPolicy => ({
  chargeMakeupLessonCredits: settings.chargeMakeupLessonCredits,
  chargeExcusedLessonCredits: settings.chargeExcusedLessonCredits,
  chargeAbsentLessonCredits: settings.chargeAbsentLessonCredits,
});
const DEFAULT_CREDIT_POLICY: CreditPolicy = {
  chargeMakeupLessonCredits: true, chargeExcusedLessonCredits: false, chargeAbsentLessonCredits: false,
};
function creditPolicyFromSnapshot(raw: string | null | undefined): CreditPolicy {
  try {
    const value = JSON.parse(raw ?? '') as Partial<CreditPolicy>;
    return {
      chargeMakeupLessonCredits: typeof value.chargeMakeupLessonCredits === 'boolean' ? value.chargeMakeupLessonCredits : DEFAULT_CREDIT_POLICY.chargeMakeupLessonCredits,
      chargeExcusedLessonCredits: typeof value.chargeExcusedLessonCredits === 'boolean' ? value.chargeExcusedLessonCredits : DEFAULT_CREDIT_POLICY.chargeExcusedLessonCredits,
      chargeAbsentLessonCredits: typeof value.chargeAbsentLessonCredits === 'boolean' ? value.chargeAbsentLessonCredits : DEFAULT_CREDIT_POLICY.chargeAbsentLessonCredits,
    };
  } catch { return DEFAULT_CREDIT_POLICY; }
}
const shouldConsumeCredit = (status: string, policy: CreditPolicy) =>
  status === 'PRESENT' || (status === 'MAKEUP' && policy.chargeMakeupLessonCredits) ||
  (status === 'EXCUSED' && policy.chargeExcusedLessonCredits) ||
  (status === 'ABSENT' && policy.chargeAbsentLessonCredits);

async function assertClass(db: D1Database, storeId: string, classId: string) {
  const row = await one(db, "SELECT id FROM classes WHERE id=? AND store_id=? AND status='ACTIVE'", classId, storeId);
  if (!row) throw bad('找不到这个班级', 'CLASS_NOT_FOUND');
}
async function assertTeacherSession(db: D1Database, actor: Actor, session: { class_id: string | null; student_id?: string | null }, studentIds: string[]) {
  if (session.class_id) {
    const assigned = await one(db, `SELECT 1 AS ok FROM class_members m JOIN classes c ON c.id=m.class_id
      WHERE m.class_id=? AND m.user_id=? AND m.member_role='TEACHER' AND c.store_id=?`, session.class_id, actor.id, actor.storeId);
    if (!assigned) throw forbidden('只能操作你负责班级的课堂');
    return;
  }
  const target = session.student_id ?? studentIds[0];
  if (!target || studentIds.some((studentId) => studentId !== target)) throw forbidden();
  await assertCanActOnStudent(db, actor, target);
}

schedule.get('/admin/schedule-rules', requireAuth(), requireRole('ADMIN'), async (c) => {
  const actor = c.get('actor');
  const timezone = (await one<{ timezone: string }>(c.env.DB, 'SELECT timezone FROM stores WHERE id=?', actor.storeId))?.timezone ?? 'Asia/Shanghai';
  const rules = await all<any>(c.env.DB, `SELECT r.id,r.class_id AS classId,r.student_id AS studentId,r.weekday,r.starts_local AS startsLocal,
    r.duration_minutes AS durationMinutes,r.valid_from AS validFrom,r.valid_until AS validUntil,r.status,r.note,c.name AS className,u.display_name AS studentName
    FROM schedule_rules r LEFT JOIN classes c ON c.id=r.class_id AND c.store_id=r.store_id LEFT JOIN users u ON u.id=r.student_id AND u.store_id=r.store_id
    WHERE r.store_id=? ORDER BY r.status,r.weekday,r.starts_local`, actor.storeId);
  return c.json({ rules, timezone });
});

schedule.post('/admin/schedule-rules', requireAuth(), requireRole('ADMIN'), async (c) => {
  const body = ruleInput.parse(await c.req.json()), actor = c.get('actor'), db = c.env.DB, ruleId = id(), timestamp = now();
  if (body.classId) await assertClass(db, actor.storeId, body.classId);
  if (body.studentId) await assertCanActOnStudent(db, actor, body.studentId);
  await db.batch([
    db.prepare(`INSERT INTO schedule_rules(id,store_id,class_id,student_id,weekday,starts_local,duration_minutes,valid_from,valid_until,note,created_by,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(ruleId, actor.storeId, body.classId ?? null, body.studentId ?? null, body.weekday, body.startsLocal, body.durationMinutes, body.validFrom, body.validUntil ?? null, body.note ?? null, actor.id, timestamp, timestamp),
    auditStmt(db, actor.id, 'schedule_rule.created', 'schedule_rule', ruleId, { classId: body.classId ?? null, studentId: body.studentId ?? null, weekday: body.weekday, startsLocal: body.startsLocal }),
    domainEventStmt(db, { actor, type: 'schedule.rule.created', entityType: 'schedule_rule', entityId: ruleId, studentId: body.studentId ?? null, occurredAt: timestamp,
      payload: { classId: body.classId ?? null, weekday: body.weekday, startsLocal: body.startsLocal, durationMinutes: body.durationMinutes } }),
  ]);
  return c.json({ id: ruleId }, 201);
});

schedule.post('/admin/schedule-rules/:id/replace', requireAuth(), requireRole('ADMIN'), async (c) => {
  const body = ruleRevisionInput.parse(await c.req.json()), actor = c.get('actor'), db = c.env.DB;
  const previous = await one<any>(db, `SELECT id,store_id,class_id,student_id,weekday,starts_local,duration_minutes,valid_from,valid_until,status,note
    FROM schedule_rules WHERE id=? AND store_id=?`, c.req.param('id'), actor.storeId);
  if (!previous || previous.status !== 'ACTIVE') throw bad('只可调整当前生效的固定课表', 'SCHEDULE_RULE_NOT_ACTIVE');
  const timezone = await storeTz(db, actor.storeId), today = storeDate(timezone).iso;
  if (body.validFrom < today || body.validFrom < previous.valid_from) throw bad('新课表生效日期不能早于门店当天或原课表开始日期', 'SCHEDULE_REVISION_RETROACTIVE');
  if (body.validUntil && body.validUntil < body.validFrom) throw bad('结束日期不能早于开始日期', 'INVALID_SCHEDULE_PERIOD');
  if (previous.weekday === body.weekday && previous.starts_local === body.startsLocal && Number(previous.duration_minutes) === body.durationMinutes &&
      previous.valid_from === body.validFrom && previous.valid_until === body.validUntil && (previous.note ?? null) === (body.note ?? previous.note ?? null)) {
    return c.json({ changed: false, id: previous.id, cancelledSessions: 0 });
  }
  if (previous.class_id) await assertClass(db, actor.storeId, previous.class_id);
  if (previous.student_id) await assertCanActOnStudent(db, actor, previous.student_id);

  const replacementId = id(), timestamp = now(), cutoff = localTimeUtc(body.validFrom, '00:00', timezone);
  const oldValidUntil = body.validFrom > previous.valid_from ? addDays(body.validFrom, -1) : previous.valid_from;
  const reason = '固定课表已调整，未来课程按新规则重新生成';
  const result = await db.batch([
    db.prepare(`UPDATE schedule_rules SET status='ENDED',valid_until=?,updated_at=? WHERE id=? AND store_id=? AND status='ACTIVE'`)
      .bind(oldValidUntil, timestamp, previous.id, actor.storeId),
    db.prepare('INSERT INTO guard_fail(x) SELECT 0 WHERE changes()=0'),
    db.prepare(`INSERT INTO attendance_changes(id,store_id,lesson_session_id,student_id,from_status,to_status,reason,actor_id,created_at)
      SELECT lower(hex(randomblob(16))),r.store_id,r.lesson_session_id,r.student_id,r.attendance_status,'CANCELLED',?,?,?
      FROM lesson_roster r JOIN lesson_sessions s ON s.id=r.lesson_session_id AND s.store_id=r.store_id
      WHERE s.store_id=? AND s.schedule_rule_id=? AND s.source='SCHEDULE' AND s.status='SCHEDULED' AND s.starts_at>=? AND s.starts_at>? AND r.attendance_status<>'CANCELLED'`)
      .bind(reason, actor.id, timestamp, actor.storeId, previous.id, cutoff, timestamp),
    db.prepare(`UPDATE lesson_roster SET attendance_status='CANCELLED',marked_by=?,marked_at=?,note=CASE WHEN note IS NULL OR note='' THEN ? ELSE note || '；' || ? END
      WHERE store_id=? AND attendance_status<>'CANCELLED' AND lesson_session_id IN (
        SELECT id FROM lesson_sessions WHERE store_id=? AND schedule_rule_id=? AND source='SCHEDULE' AND status='SCHEDULED' AND starts_at>=? AND starts_at>?
      )`).bind(actor.id, timestamp, reason, reason, actor.storeId, actor.storeId, previous.id, cutoff, timestamp),
    db.prepare(`UPDATE lesson_sessions SET status='CANCELLED',updated_at=?,note=CASE WHEN note IS NULL OR note='' THEN ? ELSE note || '；' || ? END
      WHERE store_id=? AND schedule_rule_id=? AND source='SCHEDULE' AND status='SCHEDULED' AND starts_at>=? AND starts_at>?`)
      .bind(timestamp, reason, reason, actor.storeId, previous.id, cutoff, timestamp),
    db.prepare(`INSERT INTO schedule_rules(id,store_id,class_id,student_id,weekday,starts_local,duration_minutes,valid_from,valid_until,status,note,created_by,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,'ACTIVE',?,?,?,?)`).bind(replacementId, actor.storeId, previous.class_id, previous.student_id, body.weekday,
        body.startsLocal, body.durationMinutes, body.validFrom, body.validUntil, body.note ?? previous.note, actor.id, timestamp, timestamp),
    auditStmt(db, actor.id, 'schedule_rule.replaced', 'schedule_rule', previous.id, { replacementRuleId: replacementId, previous: { weekday: previous.weekday, startsLocal: previous.starts_local, durationMinutes: previous.duration_minutes, validFrom: previous.valid_from, validUntil: previous.valid_until }, next: body }),
    auditStmt(db, actor.id, 'schedule_rule.created', 'schedule_rule', replacementId, { replacedRuleId: previous.id, classId: previous.class_id, studentId: previous.student_id, weekday: body.weekday, startsLocal: body.startsLocal }),
    domainEventStmt(db, { actor, type: 'schedule.rule.replaced', entityType: 'schedule_rule', entityId: previous.id, occurredAt: timestamp,
      correlationId: c.get('requestId'), studentId: previous.student_id, payload: { replacementRuleId: replacementId, replacedBy: replacementId, cancelledFutureSessions: true } }),
    domainEventStmt(db, { actor, type: 'schedule.rule.created', entityType: 'schedule_rule', entityId: replacementId, occurredAt: timestamp,
      correlationId: c.get('requestId'), studentId: previous.student_id, payload: { replacesRuleId: previous.id, classId: previous.class_id, weekday: body.weekday, startsLocal: body.startsLocal, durationMinutes: body.durationMinutes } }),
  ]);
  return c.json({ changed: true, id: replacementId, replacedRuleId: previous.id, cancelledSessions: result[4]?.meta?.changes ?? 0 });
});

schedule.post('/admin/schedule-rules/:id/stop', requireAuth(), requireRole('ADMIN'), async (c) => {
  const actor = c.get('actor'), db = c.env.DB, ruleId = c.req.param('id');
  const rule = await one<any>(db, 'SELECT id,status,valid_from FROM schedule_rules WHERE id=? AND store_id=?', ruleId, actor.storeId);
  if (!rule) throw bad('找不到这个固定课表', 'SCHEDULE_RULE_NOT_FOUND');
  if (rule.status === 'ENDED') return c.json({ changed: false, cancelledSessions: 0, status: 'ENDED' });

  const timestamp = now(), timezone = await storeTz(db, actor.storeId), today = storeDate(timezone).iso;
  const validUntil = rule.valid_from < today ? addDays(today, -1) : null;
  const results = await db.batch([
    db.prepare(`UPDATE schedule_rules SET status='ENDED',valid_until=?,updated_at=? WHERE id=? AND store_id=? AND status IN ('ACTIVE','PAUSED')`)
      .bind(validUntil, timestamp, ruleId, actor.storeId),
    db.prepare(`INSERT INTO attendance_changes(id,store_id,lesson_session_id,student_id,from_status,to_status,reason,actor_id,created_at)
      SELECT lower(hex(randomblob(16))),r.store_id,r.lesson_session_id,r.student_id,r.attendance_status,'CANCELLED',?, ?,?
      FROM lesson_roster r JOIN lesson_sessions s ON s.id=r.lesson_session_id AND s.store_id=r.store_id
      WHERE s.store_id=? AND s.schedule_rule_id=? AND s.source='SCHEDULE' AND s.status='SCHEDULED' AND s.starts_at>? AND r.attendance_status<>'CANCELLED'`)
      .bind('固定课表已停止，取消尚未开始的课堂', actor.id, timestamp, actor.storeId, ruleId, timestamp),
    db.prepare(`UPDATE lesson_roster SET attendance_status='CANCELLED',marked_by=?,marked_at=?,note=CASE WHEN note IS NULL OR note='' THEN ? ELSE note || '；' || ? END
      WHERE store_id=? AND attendance_status<>'CANCELLED' AND lesson_session_id IN (
        SELECT id FROM lesson_sessions WHERE store_id=? AND schedule_rule_id=? AND source='SCHEDULE' AND status='SCHEDULED' AND starts_at>?
      )`).bind(actor.id, timestamp, '固定课表已停止，取消尚未开始的课堂', '固定课表已停止，取消尚未开始的课堂', actor.storeId, actor.storeId, ruleId, timestamp),
    db.prepare(`UPDATE lesson_sessions SET status='CANCELLED',updated_at=?,note=CASE WHEN note IS NULL OR note='' THEN ? ELSE note || '；' || ? END
      WHERE store_id=? AND schedule_rule_id=? AND source='SCHEDULE' AND status='SCHEDULED' AND starts_at>?`)
      .bind(timestamp, '固定课表已停止', '固定课表已停止', actor.storeId, ruleId, timestamp),
    auditStmt(db, actor.id, 'schedule_rule.ended', 'schedule_rule', ruleId, { cancelledFutureSessions: true }),
    domainEventStmt(db, { actor, type: 'schedule.rule.ended', entityType: 'schedule_rule', entityId: ruleId, occurredAt: timestamp,
      correlationId: c.get('requestId'), payload: { cancelledFutureSessions: true } }),
  ]);
  return c.json({ changed: true, cancelledSessions: results[3]?.meta?.changes ?? 0, status: 'ENDED' });
});

schedule.post('/admin/schedule-rules/:id/generate', requireAuth(), requireRole('ADMIN'), async (c) => {
  const input = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), through: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict().refine((v) => v.through >= v.from && Date.parse(`${v.through}T00:00:00Z`) - Date.parse(`${v.from}T00:00:00Z`) <= 90 * 86400_000, '日期范围最多 90 天').parse(await c.req.json());
  const actor = c.get('actor'), db = c.env.DB, rule = await one<any>(db, 'SELECT * FROM schedule_rules WHERE id=? AND store_id=?', c.req.param('id'), actor.storeId);
  if (!rule || rule.status !== 'ACTIVE') throw bad('找不到有效排课规则', 'SCHEDULE_RULE_NOT_FOUND');
  const timezone = (await one<{ timezone: string }>(db, 'SELECT timezone FROM stores WHERE id=?', actor.storeId))?.timezone ?? 'Asia/Shanghai';
  const firstDate = input.from < rule.valid_from ? rule.valid_from : input.from;
  const lastDate = rule.valid_until && input.through > rule.valid_until ? rule.valid_until : input.through;
  const candidates: Array<{ date: string; startsAt: string; endsAt: string }> = [];
  for (let cursor = firstDate; cursor <= lastDate; cursor = addDays(cursor, 1)) {
    if (new Date(`${cursor}T12:00:00Z`).getUTCDay() !== Number(rule.weekday)) continue;
    const startsAt = localTimeUtc(cursor, rule.starts_local, timezone);
    candidates.push({ date: cursor, startsAt, endsAt: new Date(Date.parse(startsAt) + Number(rule.duration_minutes) * 60_000).toISOString() });
  }
  let createdCount = 0;
  for (const occurrence of candidates) {
    const sessionId = id(), eventId = id(), timestamp = now();
    const students = rule.class_id
      ? await all<any>(db, `SELECT u.id,u.display_name FROM class_members m JOIN users u ON u.id=m.user_id
          WHERE m.class_id=? AND m.member_role='STUDENT' AND u.store_id=? AND u.status='ACTIVE' ORDER BY u.display_name,u.id`, rule.class_id, actor.storeId)
      : await all<any>(db, "SELECT id,display_name FROM users WHERE id=? AND store_id=? AND role='STUDENT' AND status='ACTIVE'", rule.student_id, actor.storeId);
    if (!students.length) continue;
    const results = await db.batch([
      db.prepare(`INSERT OR IGNORE INTO lesson_sessions(id,store_id,class_id,student_id,schedule_rule_id,starts_at,ends_at,source,note,created_by,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,'SCHEDULE',?,?,?,? WHERE EXISTS (
        SELECT 1 FROM schedule_rules WHERE id=? AND store_id=? AND status='ACTIVE' AND valid_from<=? AND (valid_until IS NULL OR valid_until>=?)
      )`).bind(sessionId, actor.storeId, rule.class_id, rule.student_id, rule.id, occurrence.startsAt, occurrence.endsAt, rule.note, actor.id, timestamp, timestamp,
        rule.id, actor.storeId, occurrence.date, occurrence.date),
      ...students.map((student) => db.prepare(`INSERT INTO lesson_roster(lesson_session_id,store_id,student_id,snapshot_class_id,snapshot_student_name)
        SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM lesson_sessions WHERE id=? AND store_id=? AND status='SCHEDULED')`)
        .bind(sessionId, actor.storeId, student.id, rule.class_id, student.display_name, sessionId, actor.storeId)),
      db.prepare(`INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail_json,ip,created_at)
        SELECT ?,?,'lesson_session.generated','lesson_session',?,?,NULL,? WHERE EXISTS (SELECT 1 FROM lesson_sessions WHERE id=? AND store_id=? AND status='SCHEDULED')`)
        .bind(id(), actor.id, sessionId, JSON.stringify({ scheduleRuleId: rule.id, rosterSize: students.length }), timestamp, sessionId, actor.storeId),
      db.prepare(`INSERT INTO domain_events(id,type,schema_version,store_id,actor_id,actor_role,entity_type,entity_id,student_id,teacher_id,occurred_at,recorded_at,correlation_id,source,payload_json)
        SELECT ?,'schedule.session.generated',1,?,?,?,'lesson_session',?,?,NULL,?,?,?,'API',? WHERE EXISTS (
          SELECT 1 FROM lesson_sessions WHERE id=? AND store_id=? AND status='SCHEDULED'
        )`).bind(eventId, actor.storeId, actor.id, actor.role === 'TEACHER' ? 'TEACHER' : 'ADMIN', sessionId,
          rule.student_id, occurrence.startsAt, timestamp, c.get('requestId'), JSON.stringify({ scheduleRuleId: rule.id, rosterSize: students.length }), sessionId, actor.storeId),
    ]);
    if (results[0]?.meta?.changes) createdCount++;
  }
  return c.json({ created: createdCount, skipped: candidates.length - createdCount, timezone });
});

schedule.post('/admin/sessions', requireAuth(), requireRole('ADMIN'), async (c) => {
  const body = sessionInput.parse(await c.req.json()), actor = c.get('actor'), db = c.env.DB, sessionId = id(), timestamp = now();
  let startsAt: string, endsAt: string;
  if ('localDate' in body) {
    const validDate = new Date(`${body.localDate}T00:00:00.000Z`);
    if (!Number.isFinite(validDate.getTime()) || validDate.toISOString().slice(0, 10) !== body.localDate) throw bad('日期无效', 'INVALID_LOCAL_DATE');
    const timezone = await storeTz(db, actor.storeId);
    startsAt = localTimeUtc(body.localDate, body.startsLocal, timezone);
    const localParts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(startsAt)).map((part) => [part.type, part.value]));
    if (`${localParts.year}-${localParts.month}-${localParts.day}` !== body.localDate || `${localParts.hour}:${localParts.minute}` !== body.startsLocal) throw bad('门店时区没有这个时间，请选择其他时间', 'INVALID_LOCAL_TIME');
    endsAt = new Date(Date.parse(startsAt) + body.durationMinutes * 60_000).toISOString();
    if (Date.parse(startsAt) <= Date.now()) throw bad('临时课程开始时间必须在未来', 'LESSON_START_NOT_FUTURE');
  } else {
    startsAt = body.startsAt;
    endsAt = body.endsAt;
  }
  if (body.classId) await assertClass(db, actor.storeId, body.classId);
  if (body.studentId) await assertCanActOnStudent(db, actor, body.studentId);
  let originalAttendanceStatus: 'EXCUSED' | 'ABSENT' | null = null;
  if (body.makeupForSessionId) {
    if (body.source !== 'MAKEUP' || !body.studentId) throw bad('关联补课必须是单个学生的补课课程', 'INVALID_MAKEUP_TARGET');
    const original = await one<any>(db, `SELECT s.id,s.status,s.ends_at AS endsAt,r.attendance_status AS attendanceStatus
      FROM lesson_sessions s JOIN lesson_roster r ON r.lesson_session_id=s.id AND r.store_id=s.store_id
      WHERE s.id=? AND s.store_id=? AND r.student_id=?`, body.makeupForSessionId, actor.storeId, body.studentId);
    if (!original || original.status !== 'COMPLETED' || !['EXCUSED','ABSENT'].includes(original.attendanceStatus)) {
      throw conflict('只能从该学生已完成课堂中的请假或缺课记录安排补课', 'MAKEUP_SOURCE_NOT_ELIGIBLE');
    }
    if (Date.parse(startsAt) <= Date.parse(original.endsAt)) throw bad('补课时间必须晚于原课堂结束时间', 'MAKEUP_BEFORE_ORIGINAL');
    const existingMakeup = await one(db, `SELECT id FROM lesson_makeup_links
      WHERE store_id=? AND original_session_id=? AND student_id=? AND status='PLANNED'`, actor.storeId, original.id, body.studentId);
    if (existingMakeup) throw conflict('这条记录已经安排了补课', 'MAKEUP_ALREADY_SCHEDULED');
    originalAttendanceStatus = original.attendanceStatus;
  }
  if (body.scheduleRuleId) {
    const rule = await one<any>(db, 'SELECT id,class_id,student_id,status FROM schedule_rules WHERE id=? AND store_id=?', body.scheduleRuleId, actor.storeId);
    if (!rule || rule.status !== 'ACTIVE' || rule.class_id !== (body.classId ?? null) || rule.student_id !== (body.studentId ?? null)) throw bad('排课规则与课程对象不匹配', 'SCHEDULE_RULE_MISMATCH');
  }
  const students = body.classId
    ? await all<any>(db, `SELECT u.id,u.display_name FROM class_members m JOIN users u ON u.id=m.user_id
        WHERE m.class_id=? AND m.member_role='STUDENT' AND u.store_id=? AND u.status='ACTIVE' ORDER BY u.display_name,u.id`, body.classId, actor.storeId)
    : await all<any>(db, "SELECT id,display_name FROM users WHERE id=? AND store_id=? AND role='STUDENT' AND status='ACTIVE'", body.studentId, actor.storeId);
  if (!students.length) throw bad('这个课程没有可加入名单的学生', 'EMPTY_ROSTER');
  const targetStudentsCte = `WITH target_students AS (
      SELECT m.user_id FROM class_members m JOIN users u ON u.id=m.user_id AND u.store_id=? AND u.status='ACTIVE'
      WHERE m.class_id=? AND m.member_role='STUDENT' AND ? IS NOT NULL
      UNION SELECT ? WHERE ? IS NOT NULL
    )`;
  const overlapSql = `SELECT s.id FROM lesson_sessions s WHERE s.store_id=? AND s.status IN ('SCHEDULED','IN_PROGRESS')
      AND s.starts_at<? AND s.ends_at>? AND (
        s.class_id=? OR s.student_id IN (SELECT user_id FROM target_students) OR
        EXISTS (SELECT 1 FROM lesson_roster r WHERE r.lesson_session_id=s.id AND r.store_id=s.store_id AND r.student_id IN (SELECT user_id FROM target_students))
      ) LIMIT 1`;
  const overlapBindings = [actor.storeId, body.classId ?? null, body.classId ?? null, body.studentId ?? null, body.studentId ?? null,
    actor.storeId, endsAt, startsAt, body.classId ?? null];
  const overlapping = await one<any>(db, `${targetStudentsCte} ${overlapSql}`, ...overlapBindings);
  if (overlapping) throw conflict('这个时段与该班级或学生的其他课堂重叠，请调整时间', 'SCHEDULE_CONFLICT');
  try {
    await db.batch([
    db.prepare(`${targetStudentsCte}
      INSERT INTO lesson_sessions(id,store_id,class_id,student_id,schedule_rule_id,starts_at,ends_at,source,note,created_by,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (${overlapSql})`)
      .bind(actor.storeId, body.classId ?? null, body.classId ?? null, body.studentId ?? null, body.studentId ?? null,
        sessionId, actor.storeId, body.classId ?? null, body.studentId ?? null, body.scheduleRuleId ?? null, startsAt, endsAt, body.source, body.note ?? null, actor.id, timestamp, timestamp,
        ...overlapBindings.slice(5)),
    db.prepare('INSERT INTO guard_fail(x) SELECT 0 WHERE changes()=0'),
    ...students.map((student) => db.prepare(`INSERT INTO lesson_roster(lesson_session_id,store_id,student_id,snapshot_class_id,snapshot_student_name)
      VALUES(?,?,?,?,?)`).bind(sessionId, actor.storeId, student.id, body.classId ?? null, student.display_name)),
    ...(body.makeupForSessionId ? [
      db.prepare(`INSERT INTO lesson_makeup_links(id,store_id,original_session_id,student_id,makeup_session_id,original_attendance_status,status,created_by,created_at,updated_at)
        SELECT ?,?,?,?,?,?,'PLANNED',?,?,? WHERE EXISTS (
          SELECT 1 FROM lesson_sessions s JOIN lesson_roster r ON r.lesson_session_id=s.id AND r.store_id=s.store_id
          WHERE s.id=? AND s.store_id=? AND s.status='COMPLETED' AND s.ends_at<? AND r.student_id=? AND r.attendance_status IN ('EXCUSED','ABSENT')
        )`)
        .bind(id(), actor.storeId, body.makeupForSessionId, body.studentId, sessionId, originalAttendanceStatus, actor.id, timestamp, timestamp,
          body.makeupForSessionId, actor.storeId, startsAt, body.studentId),
      db.prepare('INSERT INTO guard_fail(x) SELECT 0 WHERE changes()=0'),
    ] : []),
    auditStmt(db, actor.id, 'lesson_session.created', 'lesson_session', sessionId, { classId: body.classId ?? null, studentId: body.studentId ?? null, scheduleRuleId: body.scheduleRuleId ?? null, makeupForSessionId: body.makeupForSessionId ?? null, rosterSize: students.length }),
    domainEventStmt(db, { actor, type: 'schedule.session.created', entityType: 'lesson_session', entityId: sessionId, studentId: body.studentId ?? null,
      occurredAt: startsAt, correlationId: c.get('requestId'), payload: { classId: body.classId ?? null, scheduleRuleId: body.scheduleRuleId ?? null, source: body.source, makeupForSessionId: body.makeupForSessionId ?? null, rosterSize: students.length } }),
  ]);
  } catch (error) {
    if (body.makeupForSessionId) {
      const pending = await one(db, `SELECT id FROM lesson_makeup_links WHERE store_id=? AND original_session_id=? AND student_id=? AND status='PLANNED'`,
        actor.storeId, body.makeupForSessionId, body.studentId);
      if (pending) throw conflict('这条记录已经安排了补课', 'MAKEUP_ALREADY_SCHEDULED');
      if (isGuardFailure(error)) {
        const source = await one<any>(db, `SELECT s.status,r.attendance_status AS attendanceStatus FROM lesson_sessions s
          JOIN lesson_roster r ON r.lesson_session_id=s.id AND r.store_id=s.store_id
          WHERE s.id=? AND s.store_id=? AND r.student_id=?`, body.makeupForSessionId, actor.storeId, body.studentId);
        if (!source || source.status !== 'COMPLETED' || !['EXCUSED','ABSENT'].includes(source.attendanceStatus)) {
          throw conflict('原请假/缺课记录已变化，请刷新学生档案后重新安排', 'MAKEUP_SOURCE_NOT_ELIGIBLE');
        }
      }
    }
    if (isGuardFailure(error)) throw conflict('这个时段刚刚被其他课堂占用，请刷新课程列表后重试', 'SCHEDULE_CONFLICT');
    throw error;
  }
  return c.json({ id: sessionId, rosterSize: students.length }, 201);
});

schedule.get('/admin/sessions/upcoming', requireAuth(), requireRole('ADMIN'), async (c) => {
  const days = z.coerce.number().int().min(1).max(60).default(14).parse(c.req.query('days') ?? '14');
  const actor = c.get('actor'), db = c.env.DB, from = now(), through = new Date(Date.now() + days * 86400_000).toISOString();
  const sessions = await all<any>(db, `SELECT s.id,s.class_id AS classId,s.student_id AS studentId,s.starts_at AS startsAt,s.ends_at AS endsAt,s.status,s.source,
      c.name AS className,u.display_name AS studentName,
      (SELECT COUNT(*) FROM lesson_roster r WHERE r.lesson_session_id=s.id AND r.store_id=s.store_id) AS rosterSize
    FROM lesson_sessions s LEFT JOIN classes c ON c.id=s.class_id AND c.store_id=s.store_id
    LEFT JOIN users u ON u.id=s.student_id AND u.store_id=s.store_id
    WHERE s.store_id=? AND s.status IN ('SCHEDULED','IN_PROGRESS') AND s.starts_at>=? AND s.starts_at<?
    ORDER BY s.starts_at,s.id LIMIT 500`, actor.storeId, from, through);
  return c.json({ sessions, days });
});

schedule.post('/admin/sessions/:id/cancel', requireAuth(), requireRole('ADMIN'), async (c) => {
  const actor = c.get('actor'), db = c.env.DB, sessionId = c.req.param('id'), session = await one<any>(db,
    'SELECT id,status,starts_at FROM lesson_sessions WHERE id=? AND store_id=?', sessionId, actor.storeId);
  if (!session) throw bad('找不到这节课', 'LESSON_NOT_FOUND');
  if (session.status === 'CANCELLED') return c.json({ changed: false, status: 'CANCELLED' });
  if (session.status !== 'SCHEDULED' || Date.parse(session.starts_at) <= Date.now()) throw conflict('只能取消尚未开始的课堂', 'LESSON_NOT_CANCELLABLE');
  const timestamp = now(), reason = '管理员取消了尚未开始的单节课堂';
  try {
    await db.batch([
      db.prepare(`UPDATE lesson_sessions SET status='CANCELLED',updated_at=?,note=CASE WHEN note IS NULL OR note='' THEN ? ELSE note || '；' || ? END
        WHERE id=? AND store_id=? AND status='SCHEDULED' AND starts_at>?`)
        .bind(timestamp, reason, reason, sessionId, actor.storeId, timestamp),
      db.prepare('INSERT INTO guard_fail(x) SELECT 0 WHERE changes()=0'),
      db.prepare(`INSERT INTO attendance_changes(id,store_id,lesson_session_id,student_id,from_status,to_status,reason,actor_id,created_at)
        SELECT lower(hex(randomblob(16))),r.store_id,r.lesson_session_id,r.student_id,r.attendance_status,'CANCELLED',?,?,?
        FROM lesson_roster r WHERE r.store_id=? AND r.lesson_session_id=? AND r.attendance_status<>'CANCELLED'`)
        .bind(reason, actor.id, timestamp, actor.storeId, sessionId),
      db.prepare(`UPDATE lesson_roster SET attendance_status='CANCELLED',marked_by=?,marked_at=?,note=CASE WHEN note IS NULL OR note='' THEN ? ELSE note || '；' || ? END
        WHERE store_id=? AND lesson_session_id=? AND attendance_status<>'CANCELLED'`)
        .bind(actor.id, timestamp, reason, reason, actor.storeId, sessionId),
      db.prepare(`UPDATE lesson_makeup_links SET status='CANCELLED',updated_at=? WHERE store_id=? AND makeup_session_id=? AND status='PLANNED'`)
        .bind(timestamp, actor.storeId, sessionId),
      auditStmt(db, actor.id, 'lesson_session.cancelled', 'lesson_session', sessionId, { reasonCode: 'ADMIN_CANCELLED' }),
      domainEventStmt(db, { actor, type: 'schedule.session.cancelled', entityType: 'lesson_session', entityId: sessionId,
        occurredAt: timestamp, correlationId: c.get('requestId'), payload: { source: 'ADMIN_CANCELLED' } }),
    ]);
  } catch (error) {
    if (!isGuardFailure(error)) throw error;
    const latest = await one<any>(db, 'SELECT status FROM lesson_sessions WHERE id=? AND store_id=?', sessionId, actor.storeId);
    if (latest?.status === 'CANCELLED') return c.json({ changed: false, status: 'CANCELLED' });
    throw conflict('课堂状态已经变化，请刷新后再查看', 'LESSON_STATE_CHANGED');
  }
  return c.json({ changed: true, status: 'CANCELLED' });
});

schedule.get('/admin/sessions/completed', requireAuth(), requireRole('ADMIN'), async (c) => {
  const days = z.coerce.number().int().min(1).max(90).default(30).parse(c.req.query('days') ?? '30');
  const actor = c.get('actor'), db = c.env.DB, from = new Date(Date.now() - days * 86400_000).toISOString(), through = now();
  const sessions = await all<any>(db, `SELECT s.id,s.class_id AS classId,s.starts_at AS startsAt,s.ends_at AS endsAt,s.updated_at AS completedAt,c.name AS className
    FROM lesson_sessions s LEFT JOIN classes c ON c.id=s.class_id AND c.store_id=s.store_id
    WHERE s.store_id=? AND s.status='COMPLETED' AND s.starts_at>=? AND s.starts_at<=?
    ORDER BY s.starts_at DESC,s.id DESC LIMIT 100`, actor.storeId, from, through);
  const items = await Promise.all(sessions.map(async (session) => ({ ...session, roster: await all<any>(db, `SELECT r.student_id AS studentId,r.snapshot_student_name AS studentName,
      r.attendance_status AS attendanceStatus,o.status AS creditStatus,o.package_id AS packageId
      FROM lesson_roster r LEFT JOIN lesson_credit_outcomes o ON o.lesson_session_id=r.lesson_session_id AND o.student_id=r.student_id AND o.store_id=r.store_id
      WHERE r.lesson_session_id=? AND r.store_id=? ORDER BY r.snapshot_student_name,r.student_id`, session.id, actor.storeId) })));
  return c.json({ sessions: items, days });
});

schedule.post('/admin/sessions/:id/attendance-corrections', requireAuth(), requireRole('ADMIN'), async (c) => {
  const body = correctionInput.parse(await c.req.json()), key = (c.req.header('idempotency-key') ?? '').trim();
  if (!/^[A-Za-z0-9._:-]{8,72}$/.test(key)) throw bad('请提供有效的幂等键', 'IDEMPOTENCY_KEY_REQUIRED');
  const actor = c.get('actor'), db = c.env.DB, sessionId = c.req.param('id');
  const session = await one<any>(db, `SELECT id,status,starts_at,updated_at,credit_policy_json FROM lesson_sessions WHERE id=? AND store_id=?`, sessionId, actor.storeId);
  if (!session) throw bad('找不到这节课', 'LESSON_NOT_FOUND');
  if (session.status !== 'COMPLETED') throw conflict('只能更正已经结束的课堂', 'LESSON_NOT_COMPLETED');
  if (Date.parse(session.starts_at) > Date.now()) throw conflict('未来课堂不能更正到课状态', 'FUTURE_LESSON');
  const roster = await one<any>(db, `SELECT student_id AS studentId,attendance_status AS status,snapshot_student_name AS studentName
    FROM lesson_roster WHERE lesson_session_id=? AND store_id=? AND student_id=?`, sessionId, actor.storeId, body.studentId);
  if (!roster) throw bad('学生不在这节课的名单中', 'STUDENT_NOT_ON_ROSTER');
  if (['EXCUSED','ABSENT'].includes(roster.status) && !['EXCUSED','ABSENT'].includes(body.status)) {
    const pendingMakeup = await one(db, `SELECT id FROM lesson_makeup_links WHERE store_id=? AND original_session_id=? AND student_id=? AND status='PLANNED'`, actor.storeId, sessionId, body.studentId);
    if (pendingMakeup) throw conflict('这条请假/缺课记录已有待完成补课，请先取消补课再更正原记录', 'MAKEUP_ALREADY_SCHEDULED');
  }
  const outcome = await one<any>(db, `SELECT status,package_id AS packageId,credit_ledger_id AS creditLedgerId
    FROM lesson_credit_outcomes WHERE lesson_session_id=? AND store_id=? AND student_id=?`, sessionId, actor.storeId, body.studentId);
  if (roster.status === body.status) return c.json({ ok: true, changed: false, creditStatus: outcome?.status ?? null });

  const currentCredit = outcome?.status === 'CONSUMED'
    ? await one<any>(db, `SELECT id,package_id AS packageId,credits_delta AS creditsDelta,amount_cents AS amountCents
        FROM course_credit_ledger WHERE id=? AND store_id=? AND student_id=? AND kind IN ('CONSUME','ADJUSTMENT')
          AND NOT EXISTS (SELECT 1 FROM course_credit_ledger x WHERE x.reverses_id=course_credit_ledger.id)`, outcome.creditLedgerId, actor.storeId, body.studentId)
    : null;
  if (outcome?.status === 'CONSUMED' && !currentCredit) throw conflict('课时记录与课堂状态不一致，请先核对课时流水', 'CREDIT_OUTCOME_MISMATCH');

  const correctionStatements = (creditOutcome?: { status: 'CONSUMED' | 'NO_VALID_CREDITS' | 'REVERSED' | 'NOT_ATTENDED'; packageId: string | null; ledgerId: string | null }) => {
    const timestamp = now();
    const statements = [
      db.prepare(`UPDATE lesson_roster SET attendance_status=?,marked_by=?,marked_at=?,note=?
        WHERE lesson_session_id=? AND store_id=? AND student_id=? AND attendance_status=?`)
        .bind(body.status, actor.id, timestamp, body.reason, sessionId, actor.storeId, body.studentId, roster.status),
      db.prepare('INSERT INTO guard_fail (x) SELECT 0 WHERE changes() = 0'),
      db.prepare(`INSERT INTO attendance_changes(id,store_id,lesson_session_id,student_id,from_status,to_status,reason,actor_id,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)`).bind(id(), actor.storeId, sessionId, body.studentId, roster.status, body.status, body.reason, actor.id, timestamp),
    ];
    if (creditOutcome) {
      statements.push(outcome
        ? db.prepare(`UPDATE lesson_credit_outcomes SET package_id=?,status=?,credit_ledger_id=?,resolved_at=?
            WHERE lesson_session_id=? AND store_id=? AND student_id=? AND status=? AND credit_ledger_id IS ?`)
          .bind(creditOutcome.packageId, creditOutcome.status, creditOutcome.ledgerId, timestamp, sessionId, actor.storeId, body.studentId, outcome.status, outcome.creditLedgerId ?? null)
        : db.prepare(`INSERT INTO lesson_credit_outcomes(lesson_session_id,store_id,student_id,package_id,status,credit_ledger_id,resolved_at)
            VALUES(?,?,?,?,?,?,?)`).bind(sessionId, actor.storeId, body.studentId, creditOutcome.packageId, creditOutcome.status, creditOutcome.ledgerId, timestamp));
      statements.push(db.prepare('INSERT INTO guard_fail (x) SELECT 0 WHERE changes() = 0'));
    }
    statements.push(auditStmt(db, actor.id, 'lesson.attendance_corrected', 'lesson_session', sessionId, {
      studentId: body.studentId, from: roster.status, to: body.status, reason: body.reason, creditStatus: creditOutcome?.status ?? outcome?.status ?? null,
    }));
    statements.push(domainEventStmt(db, { actor, type: 'attendance.corrected', entityType: 'lesson_session', entityId: sessionId,
      studentId: body.studentId, occurredAt: session.starts_at, correlationId: c.get('requestId'),
      payload: { from: roster.status, to: body.status, reason: body.reason, creditStatus: creditOutcome?.status ?? outcome?.status ?? null } }));
    return statements;
  };

  const creditPolicy = creditPolicyFromSnapshot(session.credit_policy_json);
  const wasChargeable = shouldConsumeCredit(roster.status, creditPolicy);
  const isChargeable = shouldConsumeCredit(body.status, creditPolicy);
  if (currentCredit && !isChargeable) {
    const result = await appendCourseCredit(db, actor, { packageId: currentCredit.packageId, kind: 'REVERSAL', creditsDelta: -currentCredit.creditsDelta,
      amountCents: currentCredit.amountCents, reversesId: currentCredit.id, reason: `更正到课：${body.reason}`, referenceType: 'attendance_correction', referenceId: sessionId,
      idempotencyKey: `attcorr:${sessionId}:${body.studentId}:${key}`,
      onAppend: () => correctionStatements({ status: 'REVERSED', packageId: null, ledgerId: null }) });
    return c.json({ ok: true, changed: true, creditStatus: result.duplicate ? 'ALREADY_RECORDED' : 'REVERSED' });
  }

  if (!currentCredit && !wasChargeable && isChargeable) {
    const packages = await all<any>(db, `SELECT p.id,p.version,COALESCE(SUM(l.credits_delta),0) AS balance
      FROM course_packages p LEFT JOIN course_credit_ledger l ON l.package_id=p.id
      WHERE p.store_id=? AND p.student_id=? AND p.status='ACTIVE' AND p.valid_from<=? AND (p.expires_at IS NULL OR p.expires_at>=?)
      GROUP BY p.id HAVING balance>0 ORDER BY p.expires_at IS NULL,p.expires_at,p.purchased_at,p.id`, actor.storeId, body.studentId, session.updated_at, session.updated_at);
    for (const pkg of packages) {
      try {
        const result = await appendCourseCredit(db, actor, { packageId: pkg.id, kind: 'ADJUSTMENT', creditsDelta: -1,
          reason: `补记课堂消课：${body.reason}`, referenceType: 'attendance_correction', referenceId: sessionId,
          idempotencyKey: `attcorr:${sessionId}:${body.studentId}:${key}`,
          onAppend: ({ id: ledgerId }) => correctionStatements({ status: 'CONSUMED', packageId: pkg.id, ledgerId }) });
        return c.json({ ok: true, changed: true, creditStatus: result.duplicate ? 'ALREADY_RECORDED' : 'CONSUMED', packageId: pkg.id });
      } catch (error) {
        if (isGuardFailure(error)) throw conflict('到课记录已被其他操作更正，请刷新后重试', 'STALE_ATTENDANCE');
        if (!(error instanceof Error) || !/课时余额不足/.test(error.message)) throw error;
      }
    }
    await db.batch(correctionStatements({ status: 'NO_VALID_CREDITS', packageId: null, ledgerId: null }));
    return c.json({ ok: true, changed: true, creditStatus: 'NO_VALID_CREDITS' });
  }

  const nextOutcome = !isChargeable && outcome ? { status: 'NOT_ATTENDED' as const, packageId: null, ledgerId: null } : undefined;
  await db.batch(correctionStatements(nextOutcome));
  return c.json({ ok: true, changed: true, creditStatus: nextOutcome?.status ?? outcome?.status ?? null });
});

schedule.get('/teacher/sessions/today', requireAuth(), requireRole('TEACHER'), async (c) => {
  const actor = c.get('actor'), tz = (await one<{ timezone: string }>(c.env.DB, 'SELECT timezone FROM stores WHERE id=?', actor.storeId))?.timezone ?? 'Asia/Shanghai';
  const { start, end } = localDayUtc(new Date(), tz);
  const sessions = await all<any>(c.env.DB, `SELECT DISTINCT s.id,s.class_id AS classId,s.student_id AS studentId,s.starts_at AS startsAt,s.ends_at AS endsAt,s.status,s.source,c.name AS className
    FROM lesson_sessions s LEFT JOIN classes c ON c.id=s.class_id AND c.store_id=s.store_id
    LEFT JOIN class_members t ON t.class_id=s.class_id AND t.user_id=? AND t.member_role='TEACHER'
    LEFT JOIN lesson_roster r ON r.lesson_session_id=s.id AND r.store_id=s.store_id
    WHERE s.store_id=? AND s.starts_at>=? AND s.starts_at<? AND (s.class_id IS NULL OR c.store_id=?) AND (t.user_id IS NOT NULL OR r.student_id IN
      (SELECT st.user_id FROM class_members tm JOIN classes tc ON tc.id=tm.class_id AND tc.store_id=?
        JOIN class_members st ON st.class_id=tm.class_id AND st.member_role='STUDENT'
        JOIN users su ON su.id=st.user_id AND su.store_id=tc.store_id AND su.role='STUDENT'
        WHERE tm.user_id=? AND tm.member_role='TEACHER'))
    ORDER BY s.starts_at`, actor.id, actor.storeId, start, end, actor.storeId, actor.storeId, actor.id);
  const result = await Promise.all(sessions.map(async (session) => ({ ...session, roster: await all<any>(c.env.DB, `SELECT r.student_id AS studentId,r.snapshot_student_name AS studentName,r.attendance_status AS status,r.note
    FROM lesson_roster r JOIN users u ON u.id=r.student_id AND u.store_id=r.store_id
    WHERE r.lesson_session_id=? AND r.store_id=? ORDER BY r.snapshot_student_name`, session.id, actor.storeId) })));
  return c.json({ sessions: result, timezone: tz });
});

schedule.post('/teacher/sessions/:id/attendance', requireAuth(), requireRole('TEACHER'), async (c) => {
  const body = attendanceInput.parse(await c.req.json()), actor = c.get('actor'), db = c.env.DB, sessionId = c.req.param('id');
  const session = await one<any>(db, 'SELECT id,class_id,student_id,status,store_id,starts_at FROM lesson_sessions WHERE id=? AND store_id=?', sessionId, actor.storeId);
  if (!session) throw bad('找不到这节课', 'LESSON_NOT_FOUND');
  if (session.status === 'COMPLETED' || session.status === 'CANCELLED') throw conflict('已结束或取消的课程不能直接修改');
  const isFuture = Date.parse(session.starts_at) > Date.now();
  const roster = await all<any>(db, `SELECT student_id,attendance_status,note FROM lesson_roster WHERE lesson_session_id=? AND store_id=?`, sessionId, actor.storeId);
  const byStudent = new Map(roster.map((r) => [r.student_id, r]));
  await assertTeacherSession(db, actor, session, body.records.map((x) => x.studentId));
  const changes: Array<{ studentId: string; from: string; to: string; note?: string }> = [];
  for (const record of body.records) {
    const current = byStudent.get(record.studentId);
    if (!current) throw bad('学生不在这节课的名单中', 'STUDENT_NOT_ON_ROSTER');
    await assertCanActOnStudent(db, actor, record.studentId);
    if (!isFuture && record.status === 'UNCONFIRMED') throw bad('课堂开始后不能撤销已确认的到课状态', 'INVALID_ATTENDANCE_TRANSITION');
    if (isFuture && record.status !== 'EXCUSED' && !(current.attendance_status === 'EXCUSED' && record.status === 'UNCONFIRMED')) {
      throw conflict('课程开始前只能登记或撤销学生请假，不能确认到课或缺课', 'FUTURE_LESSON');
    }
    if (attendanceRequestAlreadyApplied(current, record)) continue;
    changes.push({ studentId: record.studentId, from: current.attendance_status, to: record.status, note: record.note });
  }
  // A teacher may retry after losing the response. Do not create duplicate timeline/audit events
  // when every roster entry already matches the requested attendance state and note.
  if (!changes.length) return c.json({ ok: true, changed: 0, alreadyRecorded: body.records.length });
  const timestamp = now();
  await db.batch([
    ...changes.flatMap((change) => [
      db.prepare(`UPDATE lesson_roster SET attendance_status=?,marked_by=?,marked_at=?,note=? WHERE lesson_session_id=? AND student_id=? AND attendance_status=?`)
        .bind(change.to, actor.id, timestamp, change.note ?? null, sessionId, change.studentId, change.from),
      db.prepare('INSERT INTO guard_fail (x) SELECT 0 WHERE changes() = 0'),
      db.prepare(`INSERT INTO attendance_changes(id,store_id,lesson_session_id,student_id,from_status,to_status,reason,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)`)
        .bind(id(), actor.storeId, sessionId, change.studentId, change.from, change.to, change.note ?? null, actor.id, timestamp),
    ]),
    db.prepare(`UPDATE lesson_sessions SET status='IN_PROGRESS',updated_at=? WHERE id=? AND status='SCHEDULED' AND starts_at<=?`).bind(timestamp, sessionId, timestamp),
    auditStmt(db, actor.id, 'lesson.attendance_recorded', 'lesson_session', sessionId, { changedStudents: changes.length }),
    ...changes.map((change) => domainEventStmt(db, { actor, type: 'attendance.recorded', entityType: 'lesson_session', entityId: sessionId,
      studentId: change.studentId, occurredAt: timestamp, correlationId: c.get('requestId'), payload: { from: change.from, to: change.to } })),
  ]);
  return c.json({ ok: true, changed: changes.length });
});

schedule.post('/teacher/sessions/:id/close', requireAuth(), requireRole('TEACHER'), async (c) => {
  const actor = c.get('actor'), db = c.env.DB, sessionId = c.req.param('id');
  const session = await one<any>(db, 'SELECT id,class_id,status,starts_at,updated_at,store_id,credit_policy_json FROM lesson_sessions WHERE id=? AND store_id=?', sessionId, actor.storeId);
  if (!session) throw bad('找不到这节课', 'LESSON_NOT_FOUND');
  if (Date.parse(session.starts_at) > Date.now()) throw conflict('课程开始后才能结束');
  if (session.status === 'CANCELLED') throw conflict('已取消的课程不能结束');
  const roster = await all<any>(db, `SELECT student_id,attendance_status FROM lesson_roster WHERE lesson_session_id=? AND store_id=?`, sessionId, actor.storeId);
  if (!roster.length) throw conflict('课堂名单为空，无法结束');
  if (roster.some((row) => row.attendance_status === 'UNCONFIRMED')) throw conflict('请先确认每位学生的到课状态');
  await assertTeacherSession(db, actor, session, roster.map((row) => row.student_id));
  if (session.status === 'COMPLETED') return c.json(await completedSessionResult(db, actor, session.updated_at, sessionId, roster, c.get('requestId'), creditPolicyFromSnapshot(session.credit_policy_json)));
  const timestamp = now();
  const creditPolicy = creditPolicyFromSettings(await getSettings(db));
  try {
    await db.batch([
      db.prepare("UPDATE lesson_sessions SET status='COMPLETED',credit_policy_json=COALESCE(credit_policy_json,?),updated_at=? WHERE id=? AND store_id=? AND status IN ('SCHEDULED','IN_PROGRESS')")
        .bind(JSON.stringify(creditPolicy), timestamp, sessionId, actor.storeId),
      db.prepare('INSERT INTO guard_fail (x) SELECT 0 WHERE changes() = 0'),
      db.prepare(`UPDATE lesson_makeup_links SET status='COMPLETED',updated_at=? WHERE store_id=? AND makeup_session_id=? AND status='PLANNED'`)
        .bind(timestamp, actor.storeId, sessionId),
      auditStmt(db, actor.id, 'lesson_session.completed', 'lesson_session', sessionId, { rosterSize: roster.length }),
      domainEventStmt(db, { actor, type: 'attendance.session.completed', entityType: 'lesson_session', entityId: sessionId, occurredAt: timestamp,
        correlationId: c.get('requestId'), payload: { rosterSize: roster.length } }),
    ]);
  } catch (error) {
    if (!isGuardFailure(error)) throw error;
    const latest = await one<any>(db, 'SELECT status,updated_at,credit_policy_json FROM lesson_sessions WHERE id=? AND store_id=?', sessionId, actor.storeId);
    if (latest?.status === 'COMPLETED') return c.json(await completedSessionResult(db, actor, latest.updated_at, sessionId, roster, c.get('requestId'), creditPolicyFromSnapshot(latest.credit_policy_json)));
    throw conflict('课堂状态已变化，请刷新后重试', 'STALE_LESSON');
  }
  const creditResults = await settleSessionCredits(db, actor, timestamp, sessionId, roster, c.get('requestId'), false, creditPolicy);
  return c.json({ ok: true, completedAt: timestamp, creditResults });
});

async function completedSessionResult(db: D1Database, actor: Actor, completedAt: string, sessionId: string, roster: any[], requestId: string, creditPolicy: CreditPolicy) {
  return { ok: true, alreadyCompleted: true, completedAt,
    creditResults: await settleSessionCredits(db, actor, completedAt, sessionId, roster, requestId, true, creditPolicy) };
}

async function settleSessionCredits(db: D1Database, actor: Actor, completedAt: string, sessionId: string, roster: any[], requestId: string, retry: boolean, creditPolicy: CreditPolicy) {
  const settings = await getSettings(db);
  if (!settings.modules.coursePackages) {
    return roster.map((student) => ({ studentId: student.student_id, status: 'SKIPPED_MODULE_OFF' }));
  }
  const creditResults: Array<{ studentId: string; status: string; packageId?: string }> = [];
  for (const student of roster) {
    const studentId = student.student_id;
    let outcome = await one<any>(db, 'SELECT status,package_id AS packageId,credit_ledger_id AS creditLedgerId FROM lesson_credit_outcomes WHERE store_id=? AND lesson_session_id=? AND student_id=?', actor.storeId, sessionId, studentId);
    if (outcome) {
      const status = outcome.status === 'CONSUMED' ? 'ALREADY_RECORDED'
        : outcome.status === 'REVERSED' ? 'REVERSED'
        : outcome.status === 'NO_VALID_CREDITS' ? 'NO_VALID_CREDITS' : 'NOT_ATTENDED';
      creditResults.push({ studentId, status, packageId: outcome.packageId ?? undefined });
      continue;
    }
    if (!shouldConsumeCredit(student.attendance_status, creditPolicy)) {
      outcome = await recordCreditOutcome(db, actor.storeId, sessionId, studentId, null, null, 'NOT_ATTENDED', completedAt);
      creditResults.push({ studentId, status: outcome?.status === 'NO_VALID_CREDITS' ? 'NO_VALID_CREDITS' : 'NOT_ATTENDED' });
      continue;
    }
    const prior = await one<any>(db, `SELECT id,package_id AS packageId FROM course_credit_ledger WHERE store_id=? AND student_id=? AND kind='CONSUME'
      AND reference_type='lesson_session' AND reference_id=?`, actor.storeId, studentId, sessionId);
    if (prior) {
      await recordCreditOutcome(db, actor.storeId, sessionId, studentId, prior.packageId, prior.id, 'CONSUMED', completedAt);
      creditResults.push({ studentId, status: 'ALREADY_RECORDED', packageId: prior.packageId });
      continue;
    }
    const packages = await all<any>(db, `SELECT p.id,p.version,p.valid_from,p.expires_at,p.status,COALESCE(SUM(l.credits_delta),0) AS balance
      FROM course_packages p LEFT JOIN course_credit_ledger l ON l.package_id=p.id
      WHERE p.store_id=? AND p.student_id=? AND p.status='ACTIVE' AND p.valid_from<=? AND (p.expires_at IS NULL OR p.expires_at>=?)
      GROUP BY p.id HAVING balance>0 ORDER BY p.expires_at IS NULL,p.expires_at,p.purchased_at,p.id`, actor.storeId, studentId, completedAt, completedAt);
    let consumed: { packageId: string; duplicate: boolean } | null = null;
    for (const pkg of packages) {
      try {
        const result = await appendCourseCredit(db, actor, { packageId: pkg.id, kind: 'CONSUME', creditsDelta: -1, reason: '课堂实际到课', referenceType: 'lesson_session', referenceId: sessionId, idempotencyKey: `lesson:${sessionId}:${studentId}`, occurredAt: completedAt });
        consumed = { packageId: pkg.id, duplicate: result.duplicate };
        break;
      } catch (error) {
        if (!(error instanceof Error) || !/课时余额不足|状态已变化|当前课包不在有效期内|只有有效课包可以消耗/.test(error.message)) throw error;
      }
    }
    if (consumed) {
      const ledger = await one<any>(db, `SELECT id FROM course_credit_ledger WHERE store_id=? AND student_id=? AND package_id=? AND idempotency_key=?`, actor.storeId, studentId, consumed.packageId, `lesson:${sessionId}:${studentId}`);
      outcome = await recordCreditOutcome(db, actor.storeId, sessionId, studentId, consumed.packageId, ledger?.id ?? null, 'CONSUMED', completedAt);
      creditResults.push({ studentId, status: retry || consumed.duplicate || outcome?.status !== 'CONSUMED' ? 'ALREADY_RECORDED' : 'CONSUMED', packageId: consumed.packageId });
    } else {
      // A concurrent close may have consumed the credit after this request read the package
      // version/balance. Reconcile the authoritative ledger before persisting NO_VALID_CREDITS.
      const priorConsume = await one<any>(db, `SELECT l.id,l.package_id AS packageId,
          EXISTS(SELECT 1 FROM course_credit_ledger r WHERE r.reverses_id=l.id AND r.kind='REVERSAL') AS reversed
        FROM course_credit_ledger l WHERE l.store_id=? AND l.student_id=? AND l.kind='CONSUME'
          AND l.reference_type='lesson_session' AND l.reference_id=? ORDER BY l.created_at DESC LIMIT 1`,
        actor.storeId, studentId, sessionId);
      if (priorConsume && !priorConsume.reversed) {
        outcome = await recordCreditOutcome(db, actor.storeId, sessionId, studentId, priorConsume.packageId, priorConsume.id, 'CONSUMED', completedAt);
        creditResults.push({ studentId, status: 'ALREADY_RECORDED', packageId: priorConsume.packageId });
        continue;
      }
      if (priorConsume?.reversed) {
        outcome = await recordCreditOutcome(db, actor.storeId, sessionId, studentId, null, null, 'REVERSED', completedAt);
        creditResults.push({ studentId, status: 'REVERSED' });
        continue;
      }
      outcome = await recordCreditOutcome(db, actor.storeId, sessionId, studentId, null, null, 'NO_VALID_CREDITS', completedAt);
      creditResults.push({ studentId, status: outcome?.status === 'CONSUMED' ? 'ALREADY_RECORDED' : 'NO_VALID_CREDITS', packageId: outcome?.packageId ?? undefined });
    }
  }
  return creditResults;
}

async function recordCreditOutcome(db: D1Database, storeId: string, sessionId: string, studentId: string, packageId: string | null, ledgerId: string | null, status: 'CONSUMED' | 'NO_VALID_CREDITS' | 'REVERSED' | 'NOT_ATTENDED', resolvedAt: string) {
  if (status === 'CONSUMED') await db.prepare(`UPDATE lesson_credit_outcomes SET package_id=?,status='CONSUMED',credit_ledger_id=?,resolved_at=?
    WHERE store_id=? AND lesson_session_id=? AND student_id=? AND status='NO_VALID_CREDITS'`).bind(packageId, ledgerId, resolvedAt, storeId, sessionId, studentId).run();
  if (status === 'REVERSED') await db.prepare(`UPDATE lesson_credit_outcomes SET package_id=NULL,status='REVERSED',credit_ledger_id=NULL,resolved_at=?
    WHERE store_id=? AND lesson_session_id=? AND student_id=? AND status='NO_VALID_CREDITS'`).bind(resolvedAt, storeId, sessionId, studentId).run();
  await db.prepare(`INSERT OR IGNORE INTO lesson_credit_outcomes(lesson_session_id,store_id,student_id,package_id,status,credit_ledger_id,resolved_at)
    VALUES(?,?,?,?,?,?,?)`).bind(sessionId, storeId, studentId, packageId, status, ledgerId, resolvedAt).run();
  return one<any>(db, 'SELECT status,package_id AS packageId,credit_ledger_id AS creditLedgerId FROM lesson_credit_outcomes WHERE store_id=? AND lesson_session_id=? AND student_id=?', storeId, sessionId, studentId);
}

export function localDayUtc(at: Date, timezone: string) {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const date = formatter.format(at);
  return { start: localTimeUtc(date, '00:00', timezone), end: localTimeUtc(addDays(date, 1), '00:00', timezone) };
}
export function localTimeUtc(date: string, time: string, timezone: string) {
  const [year, month, day] = date.split('-').map(Number), [hour, minute] = time.split(':').map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  const formatter = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
    const seen = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    const delta = target - seen;
    guess += delta;
    if (!delta) break;
  }
  return new Date(guess).toISOString();
}
function addDays(date: string, days: number) { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); }
