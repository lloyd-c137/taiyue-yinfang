import { Actor, ApiError, all, conflict, domainEventStmt, id, isGuardFailure, now, one, stmt, unprocessable } from '../lib/core';

export type CourseCreditKind = 'CONSUME' | 'REFUND' | 'EXPIRE' | 'ADJUSTMENT' | 'REVERSAL';
type PackageRow = { id: string; store_id: string; student_id: string; status: string; version: number; valid_from: string; expires_at: string | null };

export async function appendCourseCredit(db: D1Database, actor: Actor, input: {
  packageId: string; kind: CourseCreditKind; creditsDelta: number; reason: string;
  idempotencyKey: string; amountCents?: number | null; referenceType?: string; referenceId?: string; reversesId?: string; occurredAt?: string;
  onAppend?: (entry: { id: string; createdAt: string }) => D1PreparedStatement[];
}) {
  const p = await one<PackageRow>(db, 'SELECT id,store_id,student_id,status,version,valid_from,expires_at FROM course_packages WHERE id=? AND store_id=?', input.packageId, actor.storeId);
  if (!p) throw new ApiError(404, 'PACKAGE_NOT_FOUND', '找不到这个课包');
  const prior = await one<any>(db, 'SELECT id,package_id,kind,credits_delta,amount_cents,reason FROM course_credit_ledger WHERE idempotency_key=?', input.idempotencyKey);
  if (prior) {
    if (prior.package_id !== p.id || prior.kind !== input.kind || prior.credits_delta !== input.creditsDelta || prior.amount_cents !== (input.amountCents ?? null) || prior.reason !== input.reason) throw conflict('幂等键已用于另一笔记录', 'IDEMPOTENCY_CONFLICT');
    return { id: prior.id, duplicate: true };
  }
  if (input.kind === 'CONSUME') {
    let timestamp = Date.now();
    if (input.occurredAt) {
      const lesson = input.referenceType === 'lesson_session' && input.referenceId
        ? await one<any>(db, "SELECT updated_at FROM lesson_sessions WHERE id=? AND store_id=? AND status='COMPLETED'", input.referenceId, actor.storeId)
        : null;
      if (!lesson || lesson.updated_at !== input.occurredAt || !Number.isFinite(Date.parse(input.occurredAt))) throw conflict('消课时间与已完成课堂不匹配', 'LESSON_TIME_MISMATCH');
      timestamp = Date.parse(input.occurredAt);
    }
    if (p.status !== 'ACTIVE') throw conflict('只有有效课包可以消耗课时');
    if (Date.parse(p.valid_from) > timestamp || (p.expires_at && Date.parse(p.expires_at) < timestamp)) throw conflict('课包当前不在有效期内', 'PACKAGE_OUT_OF_DATE');
  }
  if (input.kind === 'EXPIRE' && (!p.expires_at || Date.parse(p.expires_at) > Date.now())) throw conflict('课包还没有到期，暂时不能记为过期', 'PACKAGE_NOT_EXPIRED');
  if (input.kind === 'REFUND') {
    const paid = await one<any>(db, `SELECT p.paid_amount_cents AS paid,COALESCE((SELECT SUM(COALESCE(l.amount_cents,0)-COALESCE(r.amount_cents,0))
      FROM course_credit_ledger l LEFT JOIN course_credit_ledger r ON r.reverses_id=l.id AND r.kind='REVERSAL'
      WHERE l.package_id=p.id AND l.kind='REFUND'),0) AS refunded FROM course_packages p WHERE p.id=?`, p.id);
    if (paid?.paid == null || (paid.refunded ?? 0) + (input.amountCents ?? 0) > paid.paid) throw conflict('退款金额不能超过课包实际记录的付款金额', 'REFUND_EXCEEDS_PAYMENT');
  }
  if (input.kind === 'REVERSAL') {
    if (!input.reversesId) throw new ApiError(400, 'REVERSAL_REQUIRED', '冲正需要指定原始流水');
    const original = await one<any>(db, 'SELECT id,package_id,kind,credits_delta,amount_cents FROM course_credit_ledger WHERE id=? AND store_id=?', input.reversesId, actor.storeId);
    if (!original || original.package_id !== p.id || original.kind === 'REVERSAL' || original.credits_delta !== -input.creditsDelta || original.amount_cents !== (input.amountCents ?? null)) throw conflict('冲正必须与原流水属于同一课包且金额相反');
  } else if (input.reversesId) throw new ApiError(400, 'INVALID_REVERSAL', '只有冲正流水可以引用原流水');

  const balance = await one<{ credits: number }>(db, 'SELECT COALESCE(SUM(credits_delta),0) AS credits FROM course_credit_ledger WHERE package_id=?', p.id);
  if ((balance?.credits ?? 0) + input.creditsDelta < 0) throw unprocessable('课时余额不足，不能减少课时', 'INSUFFICIENT_COURSE_CREDITS');
  const fullyRefunded = input.kind === 'REFUND' && (balance?.credits ?? 0) + input.creditsDelta === 0;
  const entryId = id(), timestamp = now();
  const followupStatements = input.onAppend?.({ id: entryId, createdAt: timestamp }) ?? [];
  try {
    await db.batch([
      stmt(db, `UPDATE course_packages SET version=version+1,updated_at=?,status=CASE
          WHEN ?=1 THEN 'REFUNDED'
          WHEN status IN ('COMPLETED','REFUNDED') AND (SELECT COALESCE(SUM(credits_delta),0)+? FROM course_credit_ledger WHERE package_id=?) > 0 THEN 'ACTIVE'
          ELSE status END
        WHERE id=? AND store_id=? AND version=? AND (SELECT COALESCE(SUM(credits_delta),0)+? FROM course_credit_ledger WHERE package_id=?) >= 0`,
        timestamp, fullyRefunded ? 1 : 0, input.creditsDelta, p.id, p.id, actor.storeId, p.version, input.creditsDelta, p.id),
      stmt(db, 'INSERT INTO guard_fail (x) SELECT 0 WHERE changes() = 0'),
      stmt(db, `INSERT INTO course_credit_ledger
        (id,store_id,student_id,package_id,kind,credits_delta,amount_cents,reference_type,reference_id,reason,actor_id,reverses_id,idempotency_key,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, entryId, actor.storeId, p.student_id, p.id, input.kind, input.creditsDelta, input.amountCents ?? null,
        input.referenceType ?? null, input.referenceId ?? null, input.reason, actor.id, input.reversesId ?? null, input.idempotencyKey, timestamp),
      stmt(db, 'INSERT INTO audit_logs (id,actor_id,action,entity_type,entity_id,detail_json,created_at) VALUES (?,?,?,?,?,?,?)',
        id(), actor.id, `course_credit.${input.kind.toLowerCase()}`, 'course_package', p.id,
        JSON.stringify({ ledgerId: entryId, creditsDelta: input.creditsDelta, amountCents: input.amountCents ?? null, reason: input.reason, referenceType: input.referenceType ?? null, referenceId: input.referenceId ?? null }), timestamp),
      domainEventStmt(db, { actor, type: `course.credit.${input.kind.toLowerCase()}`, entityType: 'course_package', entityId: p.id,
        studentId: p.student_id, occurredAt: input.occurredAt ?? timestamp, correlationId: input.referenceId ?? input.idempotencyKey,
        payload: { creditsDelta: input.creditsDelta, referenceType: input.referenceType ?? null } }),
      ...followupStatements,
    ]);
    return { id: entryId, duplicate: false };
  } catch (e) {
    const message = String((e as any)?.message ?? e);
    if (isGuardFailure(e)) throw conflict('课包状态已变化，请刷新后重试', 'STALE_PACKAGE');
    if (/UNIQUE constraint failed: course_credit_ledger\.reverses_id/.test(message)) throw conflict('这笔课时流水已经冲正过了', 'ALREADY_REVERSED');
    if (/UNIQUE constraint failed: course_credit_ledger\.idempotency_key/.test(message)) {
      const raced = await one<any>(db, 'SELECT id,package_id,kind,credits_delta,amount_cents,reason FROM course_credit_ledger WHERE idempotency_key=?', input.idempotencyKey);
      if (raced && raced.package_id === p.id && raced.kind === input.kind && raced.credits_delta === input.creditsDelta && raced.amount_cents === (input.amountCents ?? null) && raced.reason === input.reason) return { id: raced.id, duplicate: true };
      throw conflict('幂等键已用于另一笔记录', 'IDEMPOTENCY_CONFLICT');
    }
    throw e;
  }
}

export async function getCourseCreditBalance(db: D1Database, packageIds: string[]) {
  if (!packageIds.length) return new Map<string, number>();
  const placeholders = packageIds.map(() => '?').join(',');
  const rows = await all<{ package_id: string; balance: number }>(db,
    `SELECT package_id,COALESCE(SUM(credits_delta),0) AS balance FROM course_credit_ledger WHERE package_id IN (${placeholders}) GROUP BY package_id`, ...packageIds);
  return new Map(rows.map((row) => [row.package_id, Number(row.balance)]));
}
