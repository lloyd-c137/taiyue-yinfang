import { Hono } from 'hono';
import { z } from 'zod';
import { Actor, Env, all, auditStmt, domainEventStmt, getSettings, id, now, one } from '../lib/core';
import { requireAuth, requireModule, requireRole } from '../lib/auth';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
type Insight = { id: string; studentId: string; student: string; type: 'CONSECUTIVE_ABSENCE' | 'PACKAGE_EXPIRING'; fingerprint: string; issue: string; refs: string[]; facts: Record<string, unknown> };
export const followups = new Hono<H>();
followups.use('*', requireAuth(), requireRole('ADMIN'), requireModule('followups'));

async function collectInsights(db: D1Database, storeId: string): Promise<Insight[]> {
  const settings = await getSettings(db);
  const nowAt = new Date(), nowIso = nowAt.toISOString(), horizon = new Date(nowAt.getTime() + 30 * 86400_000).toISOString();
  const [attendance, packages] = await Promise.all([
    settings.modules.schedule ? all<any>(db, `WITH recent AS (
      SELECT r.student_id AS studentId,u.display_name AS student,s.id AS sessionId,s.starts_at AS startsAt,r.attendance_status AS status,
        ROW_NUMBER() OVER (PARTITION BY r.student_id ORDER BY s.starts_at DESC,s.id DESC) AS rn
      FROM lesson_roster r JOIN lesson_sessions s ON s.id=r.lesson_session_id AND s.store_id=r.store_id JOIN users u ON u.id=r.student_id AND u.store_id=r.store_id
      WHERE r.store_id=? AND s.store_id=? AND s.status='COMPLETED' AND s.starts_at<=? AND r.attendance_status IN ('PRESENT','MAKEUP','EXCUSED','ABSENT')
        AND u.status='ACTIVE' AND u.role='STUDENT'
    ) SELECT * FROM recent WHERE rn<=3 ORDER BY studentId,rn`, storeId, storeId, nowIso) : Promise.resolve([]),
    settings.modules.coursePackages ? all<any>(db, `SELECT p.id AS packageId,p.student_id AS studentId,u.display_name AS student,p.expires_at AS expiresAt,p.name,
      COALESCE((SELECT SUM(l.credits_delta) FROM course_credit_ledger l WHERE l.package_id=p.id),0) AS balance
      FROM course_packages p JOIN users u ON u.id=p.student_id AND u.store_id=p.store_id WHERE p.store_id=? AND u.status='ACTIVE' AND p.status='ACTIVE'
        AND p.expires_at>? AND p.expires_at<=?`, storeId, nowIso, horizon) : Promise.resolve([]),
  ]);
  const grouped = new Map<string, any[]>();
  for (const row of attendance) grouped.set(row.studentId, [...(grouped.get(row.studentId) ?? []), row]);
  const result: Insight[] = [];
  for (const [studentId, rows] of grouped) {
    if (rows.length >= 2 && rows[0].status === 'ABSENT' && rows[1].status === 'ABSENT') {
      const refs = rows.slice(0, 2).map((x) => x.sessionId);
      result.push({ id: `CONSECUTIVE_ABSENCE:${studentId}:${refs.join(':')}`, studentId, student: rows[0].student, type: 'CONSECUTIVE_ABSENCE',
        fingerprint: refs.join(':'), issue: '最近连续两节已完成课程记录为缺课', refs,
        facts: { latestAbsenceAt: rows[0].startsAt, previousAbsenceAt: rows[1].startsAt, checkedSessions: rows.slice(0, 3).map((x) => ({ sessionId: x.sessionId, at: x.startsAt, status: x.status })) } });
    }
  }
  for (const row of packages) {
    if (Number(row.balance) > 0) result.push({ id: `PACKAGE_EXPIRING:${row.studentId}:${row.packageId}`, studentId: row.studentId, student: row.student,
      type: 'PACKAGE_EXPIRING', fingerprint: row.packageId, issue: '有效课包将在 30 天内到期，仍有课时余额', refs: [row.packageId],
      facts: { packageId: row.packageId, packageName: row.name, expiresAt: row.expiresAt, remainingCredits: Number(row.balance) } });
  }
  return result;
}

followups.get('/insights', async (c) => {
  const actor = c.get('actor'), [insights, open] = await Promise.all([
    collectInsights(c.env.DB, actor.storeId),
    all<any>(c.env.DB, `SELECT student_id AS studentId,trigger_type AS type,trigger_fingerprint AS fingerprint FROM followup_records WHERE store_id=?`, actor.storeId),
  ]);
  const active = new Set(open.map((x) => `${x.studentId}|${x.type}|${x.fingerprint}`));
  return c.json({ generatedAt: now(), items: insights.filter((x) => !active.has(`${x.studentId}|${x.type}|${x.fingerprint}`)) });
});

followups.get('/metrics', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const totals = await one<any>(db, `SELECT COUNT(*) AS total,
    SUM(status IN ('OPEN','WAITING')) AS open,
    SUM(status='RESOLVED') AS resolved,
    SUM(status='CLOSED') AS closed
    FROM followup_records WHERE store_id=?`, actor.storeId);
  const observation = await one<any>(db, `SELECT COUNT(*) AS total,
    SUM(EXISTS(SELECT 1 FROM lesson_roster r JOIN lesson_sessions s ON s.id=r.lesson_session_id
      WHERE r.store_id=f.store_id AND r.student_id=f.student_id AND s.status='COMPLETED'
        AND r.attendance_status IN ('PRESENT','MAKEUP') AND julianday(s.starts_at)>julianday(f.resolved_at)
        AND julianday(s.starts_at)<=julianday(f.resolved_at)+30 AND julianday(s.starts_at)<=julianday(?))) AS resumed
    FROM followup_records f WHERE f.store_id=? AND f.trigger_type='CONSECUTIVE_ABSENCE' AND f.status='RESOLVED' AND f.resolved_at<=?`,
    new Date().toISOString(), actor.storeId, new Date(Date.now() - 30 * 86400_000).toISOString());
  return c.json({ total: totals?.total ?? 0, open: totals?.open ?? 0, resolved: totals?.resolved ?? 0, closed: totals?.closed ?? 0,
    absenceFollowupsWithFullWindow: observation?.total ?? 0, resumedWithin30Days: observation?.resumed ?? 0,
    evidence: observation?.total ? '按已完成跟进后的 30 天到课/补课记录计算；仅为后续观察，不证明因果。' : '样本不足，暂不能评估跟进后的到课变化。' });
});

followups.get('', async (c) => {
  const actor = c.get('actor'), status = c.req.query('status');
  if (status && !['OPEN', 'WAITING', 'RESOLVED', 'CLOSED'].includes(status)) return c.json({ code: 'INVALID_STATUS', message: '状态不正确' }, 400);
  const where = status ? 'AND f.status=?' : '';
  const args = status ? [actor.storeId, status] : [actor.storeId];
  const rows = await all<any>(c.env.DB, `SELECT f.id,f.student_id AS studentId,s.display_name AS student,f.trigger_type AS triggerType,
    f.trigger_refs_json AS triggerRefsJson,f.issue,f.action,f.status,f.result,f.next_followup_at AS nextFollowupAt,
    f.created_at AS createdAt,f.updated_at AS updatedAt,f.resolved_at AS resolvedAt,a.display_name AS assignee
    FROM followup_records f JOIN users s ON s.id=f.student_id AND s.store_id=f.store_id LEFT JOIN users a ON a.id=f.assignee_id AND a.store_id=f.store_id
    WHERE f.store_id=? ${where} ORDER BY CASE f.status WHEN 'OPEN' THEN 0 WHEN 'WAITING' THEN 1 ELSE 2 END,f.next_followup_at,f.updated_at DESC LIMIT 300`, ...args);
  return c.json({ items: rows.map((x) => ({ ...x, triggerRefs: JSON.parse(x.triggerRefsJson) })) });
});

const createInput = z.object({ insightId: z.string().min(1).max(500), action: z.string().trim().min(2).max(2000), assigneeId: z.string().min(1).optional(), nextFollowupAt: z.string().datetime({ offset: true }).nullable().optional() }).strict();
followups.post('/', async (c) => {
  const body = createInput.parse(await c.req.json()), actor = c.get('actor'), db = c.env.DB;
  const insight = (await collectInsights(db, actor.storeId)).find((x) => x.id === body.insightId);
  if (!insight) return c.json({ code: 'INSIGHT_STALE', message: '这条提醒已变化，请刷新后再创建跟进' }, 409);
  const assigneeId = body.assigneeId ?? actor.id;
  const assignee = await one<any>(db, "SELECT id FROM users WHERE id=? AND store_id=? AND role='ADMIN' AND status='ACTIVE'", assigneeId, actor.storeId);
  if (!assignee) return c.json({ code: 'ASSIGNEE_NOT_FOUND', message: '负责管理员无效' }, 400);
  const followupId = id(), at = now();
  try {
    await db.batch([
      db.prepare(`INSERT INTO followup_records(id,store_id,student_id,trigger_type,trigger_fingerprint,trigger_refs_json,issue,action,assignee_id,status,result,next_followup_at,created_by,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,'OPEN',NULL,?,?,?,?)`).bind(followupId, actor.storeId, insight.studentId, insight.type, insight.fingerprint, JSON.stringify(insight.refs), insight.issue, body.action, assigneeId, body.nextFollowupAt ?? null, actor.id, at, at),
      db.prepare(`INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail_json,created_at) VALUES(?,?,?,?,?,?,?)`)
        .bind(id(), actor.id, 'followup.created', 'followup', followupId, JSON.stringify({ studentId: insight.studentId, triggerType: insight.type, refs: insight.refs, facts: insight.facts }), at),
      domainEventStmt(db, { actor, type: 'followup.created', entityType: 'followup', entityId: followupId, studentId: insight.studentId,
        occurredAt: at, correlationId: c.get('requestId'), payload: { triggerType: insight.type, referenceCount: insight.refs.length } }),
    ]);
  } catch (e) {
    if (/UNIQUE constraint failed: followup_records/.test(String((e as any)?.message ?? e))) return c.json({ code: 'FOLLOWUP_ALREADY_OPEN', message: '这条提醒已经有未完成的跟进' }, 409);
    throw e;
  }
  return c.json({ id: followupId, status: 'OPEN' }, 201);
});

const updateInput = z.object({ action: z.string().trim().min(2).max(2000).optional(), status: z.enum(['OPEN', 'WAITING', 'RESOLVED', 'CLOSED']).optional(), result: z.string().trim().min(2).max(2000).nullable().optional(), nextFollowupAt: z.string().datetime({ offset: true }).nullable().optional() }).strict().refine((v) => Object.keys(v).length > 0);
followups.patch('/:id', async (c) => {
  const body = updateInput.parse(await c.req.json()), actor = c.get('actor'), db = c.env.DB, recordId = c.req.param('id');
  const existing = await one<any>(db, 'SELECT * FROM followup_records WHERE id=? AND store_id=?', recordId, actor.storeId);
  if (!existing) return c.json({ code: 'NOT_FOUND', message: '找不到这条跟进' }, 404);
  if (body.status === 'RESOLVED' && !body.result && !existing.result) return c.json({ code: 'RESULT_REQUIRED', message: '标记已解决前，请记录处理结果' }, 400);
  const at = now(), status = body.status ?? existing.status, resolvedAt = status === 'RESOLVED' ? existing.resolved_at ?? at : body.status ? null : existing.resolved_at;
  const assignments: string[] = [], values: unknown[] = [];
  if (body.action !== undefined) { assignments.push('action=?'); values.push(body.action); }
  if (body.status !== undefined) { assignments.push('status=?'); values.push(status); assignments.push('resolved_at=?'); values.push(resolvedAt); }
  if (body.result !== undefined) { assignments.push('result=?'); values.push(body.result); }
  if (body.nextFollowupAt !== undefined) { assignments.push('next_followup_at=?'); values.push(body.nextFollowupAt); }
  assignments.push('updated_at=?'); values.push(at, recordId, actor.storeId);
  await db.batch([
    db.prepare(`UPDATE followup_records SET ${assignments.join(',')} WHERE id=? AND store_id=?`).bind(...values),
    db.prepare(`INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail_json,created_at) VALUES(?,?,?,?,?,?,?)`)
      .bind(id(), actor.id, `followup.${body.status?.toLowerCase() ?? 'updated'}`, 'followup', recordId, JSON.stringify(body), at),
    domainEventStmt(db, { actor, type: body.status ? `followup.${body.status.toLowerCase()}` : 'followup.updated', entityType: 'followup', entityId: recordId,
      studentId: existing.student_id, occurredAt: at, correlationId: c.get('requestId'), payload: { status, hasActionUpdate: body.action !== undefined, hasResultUpdate: body.result !== undefined } }),
  ]);
  return c.json({ id: recordId, status, updatedAt: at, resolvedAt });
});
