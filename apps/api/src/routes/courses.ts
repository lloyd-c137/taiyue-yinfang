import { Hono } from 'hono';
import { z } from 'zod';
import { Actor, Env, all, auditStmt, bad, conflict, domainEventStmt, id, isGuardFailure, now, one } from '../lib/core';
import { requireAuth, requireModule, requireRole } from '../lib/auth';
import { appendCourseCredit, getCourseCreditBalance } from '../services/course-ledger';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const courses = new Hono<H>();
courses.use('*', requireAuth(), requireRole('ADMIN'), requireModule('coursePackages'));

const enrollmentInput = z.object({ studentId: z.string().min(1).max(80), courseType: z.string().trim().min(1).max(80), enrolledAt: z.string().datetime({ offset: true }), note: z.string().trim().max(1000).optional() }).strict();
const packageInput = z.object({
  studentId: z.string().min(1).max(80), enrollmentId: z.string().min(1).max(80).optional(), name: z.string().trim().min(1).max(100),
  purchasedCredits: z.number().int().min(0).max(10000), giftedCredits: z.number().int().min(0).max(10000), paidAmountCents: z.number().int().min(0).max(100000000).nullable().optional(),
  purchasedAt: z.string().datetime({ offset: true }), validFrom: z.string().datetime({ offset: true }), expiresAt: z.string().datetime({ offset: true }).nullable().optional(), note: z.string().trim().max(1000).optional(),
}).strict().refine((v) => v.purchasedCredits + v.giftedCredits > 0, '课包课时不能为零').refine((v) => !v.expiresAt || Date.parse(v.expiresAt) > Date.parse(v.validFrom), '有效期必须晚于开始时间');
const entryInput = z.object({ kind: z.enum(['REFUND', 'EXPIRE', 'ADJUSTMENT', 'REVERSAL']), creditsDelta: z.number().int().min(-10000).max(10000).refine((n) => n !== 0), amountCents: z.number().int().min(0).max(100000000).nullable().optional(), reason: z.string().trim().min(1).max(500), reversesId: z.string().min(1).max(80).optional(), referenceType: z.string().max(60).optional(), referenceId: z.string().max(80).optional() }).strict();
const statusInput = z.object({ status: z.enum(['ACTIVE', 'PAUSED', 'COMPLETED', 'REFUNDED']) }).strict();

async function assertStudent(db: D1Database, storeId: string, studentId: string) {
  const student = await one(db, "SELECT id FROM users WHERE id=? AND store_id=? AND role='STUDENT'", studentId, storeId);
  if (!student) throw bad('找不到这个门店的学生', 'STUDENT_NOT_FOUND');
}

courses.post('/enrollments', async (c) => {
  const body = enrollmentInput.parse(await c.req.json());
  const actor = c.get('actor'), db = c.env.DB, enrollmentId = id(), timestamp = now();
  await assertStudent(db, actor.storeId, body.studentId);
  await db.batch([
    db.prepare(`INSERT INTO enrollments (id,store_id,student_id,course_type,enrolled_at,note,created_by,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).bind(enrollmentId, actor.storeId, body.studentId, body.courseType, body.enrolledAt, body.note ?? null, actor.id, timestamp, timestamp),
    auditStmt(db, actor.id, 'enrollment.created', 'enrollment', enrollmentId, { studentId: body.studentId, courseType: body.courseType, enrolledAt: body.enrolledAt }),
    domainEventStmt(db, { actor, type: 'enrollment.created', entityType: 'enrollment', entityId: enrollmentId, studentId: body.studentId, occurredAt: body.enrolledAt, payload: { courseType: body.courseType } }),
  ]);
  return c.json({ id: enrollmentId }, 201);
});

courses.get('/students/:studentId', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, studentId = c.req.param('studentId');
  await assertStudent(db, actor.storeId, studentId);
  const [enrollments, packages, ledger] = await Promise.all([
    all<any>(db, 'SELECT id,course_type AS courseType,enrolled_at AS enrolledAt,status,note FROM enrollments WHERE store_id=? AND student_id=? ORDER BY enrolled_at DESC,id', actor.storeId, studentId),
    all<any>(db, `SELECT id,enrollment_id AS enrollmentId,name,purchased_credits AS purchasedCredits,gifted_credits AS giftedCredits,
      paid_amount_cents AS paidAmountCents,purchased_at AS purchasedAt,valid_from AS validFrom,expires_at AS expiresAt,status,note,version
      FROM course_packages WHERE store_id=? AND student_id=? ORDER BY purchased_at DESC,id`, actor.storeId, studentId),
    all<any>(db, `SELECT id,package_id AS packageId,kind,credits_delta AS creditsDelta,amount_cents AS amountCents,reference_type AS referenceType,
      reference_id AS referenceId,reason,actor_id AS actorId,reverses_id AS reversesId,created_at AS createdAt
      FROM course_credit_ledger WHERE store_id=? AND student_id=? ORDER BY created_at DESC,id DESC LIMIT 500`, actor.storeId, studentId),
  ]);
  const balances = await getCourseCreditBalance(db, packages.map((p) => p.id));
  return c.json({ enrollments, packages: packages.map((p) => ({ ...p, balance: balances.get(p.id) ?? 0 })), ledger });
});

courses.post('/packages', async (c) => {
  const body = packageInput.parse(await c.req.json());
  const key = (c.req.header('idempotency-key') ?? '').trim();
  if (!/^[A-Za-z0-9._:-]{8,120}$/.test(key)) throw bad('请提供有效的幂等键', 'IDEMPOTENCY_KEY_REQUIRED');
  const actor = c.get('actor'), db = c.env.DB;
  await assertStudent(db, actor.storeId, body.studentId);
  if (body.enrollmentId) {
    const enrollment = await one(db, 'SELECT id FROM enrollments WHERE id=? AND store_id=? AND student_id=?', body.enrollmentId, actor.storeId, body.studentId);
    if (!enrollment) throw bad('报名记录与学生不匹配', 'ENROLLMENT_MISMATCH');
  }
  const canonical = { ...body, paidAmountCents: body.paidAmountCents ?? null, expiresAt: body.expiresAt ?? null, note: body.note ?? null };
  const fingerprint = JSON.stringify(canonical);
  const previous = await one<any>(db, 'SELECT id,request_fingerprint FROM course_packages WHERE store_id=? AND create_key=?', actor.storeId, key);
  if (previous) {
    if (previous.request_fingerprint !== fingerprint) throw conflict('幂等键已用于另一份课包', 'IDEMPOTENCY_CONFLICT');
    return c.json({ id: previous.id, duplicate: true });
  }
  const packageId = id(), timestamp = now();
  try {
    await db.batch([
      db.prepare(`INSERT INTO course_packages (id,store_id,student_id,enrollment_id,name,purchased_credits,gifted_credits,paid_amount_cents,purchased_at,valid_from,expires_at,note,create_key,request_fingerprint,created_by,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(packageId, actor.storeId, body.studentId, body.enrollmentId ?? null, body.name, body.purchasedCredits, body.giftedCredits,
          body.paidAmountCents ?? null, body.purchasedAt, body.validFrom, body.expiresAt ?? null, body.note ?? null, key, fingerprint, actor.id, timestamp, timestamp),
      ...(body.purchasedCredits > 0 ? [db.prepare(`INSERT INTO course_credit_ledger (id,store_id,student_id,package_id,kind,credits_delta,amount_cents,reason,actor_id,idempotency_key,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(id(), actor.storeId, body.studentId, packageId, 'PURCHASE', body.purchasedCredits, body.paidAmountCents ?? null, '课包购买', actor.id, `package:${key}:purchase`, timestamp)] : []),
      ...(body.purchasedCredits > 0 ? [domainEventStmt(db, { actor, type: 'course.credit.purchase', entityType: 'course_package', entityId: packageId, studentId: body.studentId, occurredAt: timestamp, payload: { creditsDelta: body.purchasedCredits } })] : []),
      ...(body.giftedCredits > 0 ? [db.prepare(`INSERT INTO course_credit_ledger (id,store_id,student_id,package_id,kind,credits_delta,reason,actor_id,idempotency_key,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
        .bind(id(), actor.storeId, body.studentId, packageId, 'GIFT', body.giftedCredits, '课包赠送', actor.id, `package:${key}:gift`, timestamp)] : []),
      ...(body.giftedCredits > 0 ? [domainEventStmt(db, { actor, type: 'course.credit.gift', entityType: 'course_package', entityId: packageId, studentId: body.studentId, occurredAt: timestamp, payload: { creditsDelta: body.giftedCredits } })] : []),
      auditStmt(db, actor.id, 'course_package.created', 'course_package', packageId, { studentId: body.studentId, purchasedCredits: body.purchasedCredits, giftedCredits: body.giftedCredits, paidAmountCents: body.paidAmountCents ?? null }),
      domainEventStmt(db, { actor, type: 'course.package.created', entityType: 'course_package', entityId: packageId, studentId: body.studentId, occurredAt: body.purchasedAt, payload: { purchasedCredits: body.purchasedCredits, giftedCredits: body.giftedCredits } }),
    ]);
  } catch (error) {
    const raced = await one<any>(db, 'SELECT id,request_fingerprint FROM course_packages WHERE store_id=? AND create_key=?', actor.storeId, key);
    if (raced?.request_fingerprint === fingerprint) return c.json({ id: raced.id, duplicate: true });
    throw error;
  }
  return c.json({ id: packageId, duplicate: false }, 201);
});

courses.post('/packages/:packageId/entries', async (c) => {
  const body = entryInput.parse(await c.req.json());
  const key = (c.req.header('idempotency-key') ?? '').trim();
  if (!/^[A-Za-z0-9._:-]{8,120}$/.test(key)) throw bad('请提供有效的幂等键', 'IDEMPOTENCY_KEY_REQUIRED');
  if (body.kind === 'REFUND' || body.kind === 'EXPIRE') {
    if (body.creditsDelta >= 0) throw bad('退款或过期必须减少课时');
    if (body.kind === 'REFUND' && body.amountCents == null) throw bad('退款需要记录退回金额');
    if (body.kind === 'EXPIRE' && body.amountCents != null) throw bad('课时过期不应填写退款金额');
  } else if (body.kind === 'REVERSAL') {
    if (!body.reversesId || body.creditsDelta === 0) throw bad('冲正必须指定原流水和相反课时');
    if (body.amountCents === undefined) throw bad('冲正需要原流水对应的金额');
  } else if (body.reversesId || body.amountCents != null) throw bad('只有退款记录可以填写退款金额或冲正记录可以引用原流水');
  const actor = c.get('actor'), db = c.env.DB;
  const reversalSource = body.kind === 'REVERSAL' && body.reversesId
    ? await one<any>(db, `SELECT id,student_id AS studentId,reference_type AS referenceType,reference_id AS referenceId
        FROM course_credit_ledger WHERE id=? AND package_id=? AND store_id=?`, body.reversesId, c.req.param('packageId'), actor.storeId)
    : null;
  const currentOutcome = reversalSource && ['lesson_session','attendance_correction'].includes(reversalSource.referenceType)
    ? await one<any>(db, `SELECT status,credit_ledger_id AS creditLedgerId FROM lesson_credit_outcomes
        WHERE lesson_session_id=? AND store_id=? AND student_id=?`, reversalSource.referenceId, actor.storeId, reversalSource.studentId)
    : null;
  const result = await appendCourseCredit(db, actor, { packageId: c.req.param('packageId'), ...body, idempotencyKey: key,
    ...(currentOutcome?.status === 'CONSUMED' && currentOutcome.creditLedgerId === reversalSource?.id ? {
      onAppend: ({ createdAt }) => [
        db.prepare(`UPDATE lesson_credit_outcomes SET status='REVERSED',package_id=NULL,credit_ledger_id=NULL,resolved_at=?
          WHERE lesson_session_id=? AND store_id=? AND student_id=? AND status='CONSUMED' AND credit_ledger_id=?`)
          .bind(createdAt, reversalSource!.referenceId, actor.storeId, reversalSource!.studentId, reversalSource!.id),
        db.prepare('INSERT INTO guard_fail (x) SELECT 0 WHERE changes() = 0'),
      ],
    } : {}) });
  return c.json(result, result.duplicate ? 200 : 201);
});

courses.post('/packages/:packageId/status', async (c) => {
  const body = statusInput.parse(await c.req.json()), actor = c.get('actor'), db = c.env.DB;
  const pkg = await one<any>(db, 'SELECT id,status,version FROM course_packages WHERE id=? AND store_id=?', c.req.param('packageId'), actor.storeId);
  if (!pkg) throw bad('找不到这个课包', 'PACKAGE_NOT_FOUND');
  const allowed: Record<string, string[]> = { ACTIVE: ['PAUSED', 'COMPLETED', 'REFUNDED'], PAUSED: ['ACTIVE', 'COMPLETED', 'REFUNDED'], COMPLETED: [], REFUNDED: [] };
  if (!allowed[pkg.status]?.includes(body.status)) throw conflict('当前课包状态不能这样变更');
  if (body.status === 'REFUNDED' || body.status === 'COMPLETED') {
    const balance = await one<{ credits: number }>(db, 'SELECT COALESCE(SUM(credits_delta),0) AS credits FROM course_credit_ledger WHERE package_id=?', pkg.id);
    if ((balance?.credits ?? 0) !== 0) throw conflict('课时余额清零后才能结束或标记退款完成');
  }
  const timestamp = now();
  try {
    await db.batch([
      db.prepare('UPDATE course_packages SET status=?,version=version+1,updated_at=? WHERE id=? AND store_id=? AND version=?').bind(body.status, timestamp, pkg.id, actor.storeId, pkg.version),
      db.prepare('INSERT INTO guard_fail (x) SELECT 0 WHERE changes() = 0'),
      auditStmt(db, actor.id, 'course_package.status_changed', 'course_package', pkg.id, { from: pkg.status, to: body.status }),
      domainEventStmt(db, { actor, type: 'course.package.status_changed', entityType: 'course_package', entityId: pkg.id, occurredAt: timestamp,
        payload: { from: pkg.status, to: body.status } }),
    ]);
  } catch (error) {
    if (isGuardFailure(error)) throw conflict('课包状态已变化，请刷新后重试', 'STALE_PACKAGE');
    throw error;
  }
  return c.json({ ok: true, status: body.status });
});
