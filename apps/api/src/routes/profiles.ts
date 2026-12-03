import { Hono } from 'hono';
import { z } from 'zod';
import { Actor, Env, all, one, boundedListLimit, notFound, now, auditStmt, bad, storeTz } from '../lib/core';
import { requireAuth, requireRole } from '../lib/auth';
import { decrypt, encrypt } from '../lib/crypto';
import { itemLabel, TaskRow } from '../services/tasks';
import { currentStoreClasses, membershipHistory, teacherPointHistory } from '../services/profile';

type H = { Bindings: Env; Variables: { actor: Actor } };
export const profiles = new Hono<H>();
profiles.use('*', requireAuth(), requireRole('ADMIN'));

export function buildStudentTimelineQuery(storeId: string, studentId: string, limit: number, offset: number) {
  const source = `
    SELECT s.starts_at AS at,'ATTENDANCE' AS type,'课堂 · '||r.attendance_status AS label,COALESCE(c.name,s.source) AS detail,s.id AS referenceId
      FROM lesson_roster r JOIN lesson_sessions s ON s.id=r.lesson_session_id
      LEFT JOIN classes c ON c.id=r.snapshot_class_id AND c.store_id=s.store_id
      WHERE r.store_id=? AND r.student_id=?
    UNION ALL
    SELECT l.created_at,'POINTS','积分 · '||l.kind,l.reason_text,l.id FROM point_ledger l
      WHERE l.user_id=? AND EXISTS(SELECT 1 FROM users u WHERE u.id=l.user_id AND u.store_id=?)
    UNION ALL
    SELECT l.created_at,'COURSE_CREDIT','课时 · '||l.kind,
      CASE WHEN l.reason IS NOT NULL THEN (CASE WHEN l.credits_delta>0 THEN '+' ELSE '' END)||l.credits_delta||' · '||l.reason
           ELSE (CASE WHEN l.credits_delta>0 THEN '+' ELSE '' END)||l.credits_delta||' · '||p.name END,l.id
      FROM course_credit_ledger l JOIN course_packages p ON p.id=l.package_id AND p.store_id=l.store_id
      WHERE l.store_id=? AND l.student_id=?
    UNION ALL
    SELECT t.created_at,'ORDER','兑换 · '||t.status,COALESCE(json_extract(t.snapshot_json,'$.handle.title'),'作品'),t.id
      FROM print_tasks t WHERE t.store_id=? AND t.student_id=?
    UNION ALL
    SELECT e.enrolled_at,'ENROLLMENT','报名记录',e.course_type,e.id FROM enrollments e WHERE e.store_id=? AND e.student_id=?`;
  const wish = `SELECT w.created_at AS at,'WISHLIST' AS type,CASE WHEN w.is_goal=1 THEN '学习心愿目标' ELSE '收藏作品' END AS label,m.title AS detail,w.id AS referenceId
      FROM student_wishlists w JOIN models m ON m.id=w.model_id WHERE w.store_id=? AND w.student_id=?`;
  const args = [storeId, studentId, studentId, storeId, storeId, studentId, storeId, studentId, storeId, studentId];
  const wishArgs = [storeId, studentId];
  return {
    listSql: `SELECT at,type,label,detail,referenceId FROM (
      SELECT * FROM (SELECT * FROM (${source}) ORDER BY at DESC,type,referenceId LIMIT ?)
      UNION ALL
      SELECT * FROM (SELECT * FROM (${wish}) ORDER BY at DESC,type,referenceId LIMIT ?)
    ) ORDER BY at DESC,type,referenceId LIMIT ? OFFSET ?`,
    countSql: `SELECT (SELECT COUNT(*) FROM (${source})) + (SELECT COUNT(*) FROM (${wish})) AS total`,
    listArgs: [...args, offset + limit, ...wishArgs, offset + limit, limit, offset],
    countArgs: [...args, ...wishArgs],
  };
}

const studentDetailsInput = z.object({
  grade: z.string().trim().max(20).nullable().optional(),
  guardianName: z.string().trim().max(60).nullable().optional(),
  guardianPhone: z.string().trim().max(40).nullable().optional(),
  reason: z.enum(['信息核对', '年级更新', '联系信息更正', '隐私删除', '其他']),
}).strict();

profiles.patch('/students/:id/details', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, studentId = c.req.param('id');
  const body = studentDetailsInput.parse(await c.req.json());
  const student = await one<{ id: string }>(db, "SELECT id FROM users WHERE id=? AND store_id=? AND role='STUDENT'", studentId, actor.storeId);
  if (!student) throw notFound('找不到这个学生');
  const clean = (value: string | null | undefined) => value === undefined ? undefined : value?.trim() || null;
  const fields: Record<string, { column: string; value: string | null }> = {};
  if (body.grade !== undefined) fields.grade = { column: 'grade_label', value: clean(body.grade) ?? null };
  if (body.guardianName !== undefined) fields.guardianName = { column: 'guardian_name', value: clean(body.guardianName) ?? null };
  if (body.guardianPhone !== undefined) {
    const phone = clean(body.guardianPhone);
    fields.guardianPhone = { column: 'guardian_phone_enc', value: phone ? await encrypt(c.env.DATA_KEY, phone) : null };
  }
  const changes = Object.entries(fields);
  if (!changes.length) throw bad('至少修改一项资料');
  const columns = changes.map(([, field]) => field.column);
  const timestamp = now();
  await db.batch([
    db.prepare(`INSERT INTO student_profile_details(student_id,store_id,${columns.join(',')},updated_by,created_at,updated_at)
      SELECT ?,?,${columns.map(() => '?').join(',')},?,?,? WHERE EXISTS(SELECT 1 FROM users WHERE id=? AND store_id=? AND role='STUDENT')
      ON CONFLICT(student_id) DO UPDATE SET ${columns.map((column) => `${column}=excluded.${column}`).join(',')},updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
      .bind(studentId, actor.storeId, ...changes.map(([, field]) => field.value), actor.id, timestamp, timestamp, studentId, actor.storeId),
    auditStmt(db, actor.id, 'student.profile_details.update', 'student', studentId, {
      fields: changes.map(([name]) => name),
      reason: body.reason,
    }),
  ]);
  return c.json({ ok: true, updatedAt: timestamp });
});

profiles.get('/students/:id/timeline', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, studentId = c.req.param('id');
  if (!await one(db, "SELECT id FROM users WHERE id=? AND store_id=? AND role='STUDENT'", studentId, actor.storeId)) throw notFound('找不到这个学生');
  const limit = boundedListLimit(c.req.query('limit'), 50, 100);
  const rawOffset = Number(c.req.query('offset') ?? 0);
  const offset = Number.isSafeInteger(rawOffset) ? Math.max(0, Math.min(100_000, rawOffset)) : 0;
  const query = buildStudentTimelineQuery(actor.storeId, studentId, limit, offset);
  const [items, count] = await Promise.all([
    all<any>(db, query.listSql, ...query.listArgs),
    one<{ total: number }>(db, query.countSql, ...query.countArgs),
  ]);
  const total = count?.total ?? 0;
  return c.json({ items, total, limit, offset, hasPrevious: offset > 0, hasMore: offset + items.length < total });
});

profiles.get('/students/:id', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, studentId = c.req.param('id');
  const student = await one<any>(db, `SELECT id,login,display_name AS name,status,created_at AS createdAt,updated_at AS updatedAt
    FROM users WHERE id=? AND store_id=? AND role='STUDENT'`, studentId, actor.storeId);
  if (!student) return c.json({ code: 'NOT_FOUND', message: '找不到这个学生' }, 404);
  const nowAt = new Date().toISOString(), past7 = new Date(Date.now() - 7 * 86400_000).toISOString(), past30 = new Date(Date.now() - 30 * 86400_000).toISOString(), past90 = new Date(Date.now() - 90 * 86400_000).toISOString();
  const [classes, memberships, enrollments, packages, creditLedger, attendance, points, orders, wallet, wishlist, details] = await Promise.all([
    currentStoreClasses(db, actor.storeId, studentId, 'STUDENT'),
    membershipHistory(db, actor.storeId, studentId),
    all<any>(db, `SELECT id,course_type AS courseType,enrolled_at AS enrolledAt,status,note FROM enrollments WHERE store_id=? AND student_id=? ORDER BY enrolled_at DESC LIMIT 100`, actor.storeId, studentId),
    all<any>(db, `SELECT p.id,p.name,p.purchased_credits AS purchasedCredits,p.gifted_credits AS giftedCredits,p.paid_amount_cents AS paidAmountCents,
      p.purchased_at AS purchasedAt,p.valid_from AS validFrom,p.expires_at AS expiresAt,p.status,
      COALESCE((SELECT SUM(l.credits_delta) FROM course_credit_ledger l WHERE l.package_id=p.id),0) AS balance
      FROM course_packages p WHERE p.store_id=? AND p.student_id=? ORDER BY p.purchased_at DESC LIMIT 100`, actor.storeId, studentId),
    all<any>(db, `SELECT l.id,l.package_id AS packageId,p.name AS packageName,l.kind,l.credits_delta AS creditsDelta,l.amount_cents AS amountCents,
      l.reason,l.reference_type AS referenceType,l.reference_id AS referenceId,l.created_at AS at,u.display_name AS actor
      FROM course_credit_ledger l JOIN course_packages p ON p.id=l.package_id LEFT JOIN users u ON u.id=l.actor_id AND u.store_id=l.store_id
      WHERE l.store_id=? AND l.student_id=? ORDER BY l.created_at DESC LIMIT 300`, actor.storeId, studentId),
    all<any>(db, `SELECT s.id AS sessionId,s.starts_at AS startsAt,s.ends_at AS endsAt,s.status AS sessionStatus,s.source,s.note,
      r.attendance_status AS status,r.snapshot_class_id AS classId,r.snapshot_student_name AS studentName,r.note AS attendanceNote,
      (SELECT ml.status FROM lesson_makeup_links ml WHERE ml.store_id=s.store_id AND ml.original_session_id=s.id AND ml.student_id=r.student_id ORDER BY ml.created_at DESC,ml.rowid DESC LIMIT 1) AS makeupStatus,
      (SELECT ms.starts_at FROM lesson_makeup_links ml JOIN lesson_sessions ms ON ms.id=ml.makeup_session_id AND ms.store_id=ml.store_id
        WHERE ml.store_id=s.store_id AND ml.original_session_id=s.id AND ml.student_id=r.student_id ORDER BY ml.created_at DESC,ml.rowid DESC LIMIT 1) AS makeupStartsAt,
      c.name AS className FROM lesson_roster r JOIN lesson_sessions s ON s.id=r.lesson_session_id
      LEFT JOIN classes c ON c.id=r.snapshot_class_id AND c.store_id=s.store_id
      WHERE r.store_id=? AND r.student_id=? ORDER BY s.starts_at DESC LIMIT 300`, actor.storeId, studentId),
    all<any>(db, `SELECT l.id,l.kind,l.amount,l.balance_after AS balanceAfter,l.reason_text AS reason,l.task_id AS taskId,l.created_at AS at,u.display_name AS actor
      FROM point_ledger l LEFT JOIN users u ON u.id=l.actor_id AND u.store_id=? WHERE l.user_id=? ORDER BY l.created_at DESC LIMIT 300`, actor.storeId, studentId),
    all<TaskRow>(db, `SELECT * FROM print_tasks WHERE store_id=? AND student_id=? ORDER BY created_at DESC LIMIT 200`, actor.storeId, studentId),
    one<any>(db, 'SELECT balance,held,updated_at AS updatedAt FROM wallets WHERE user_id=?', studentId),
    all<any>(db, `SELECT w.id,w.model_id AS modelId,m.title,m.status AS modelStatus,w.is_goal AS isGoal,w.created_at AS selectedAt
      FROM student_wishlists w JOIN models m ON m.id=w.model_id WHERE w.store_id=? AND w.student_id=? AND w.status='ACTIVE'
      ORDER BY w.is_goal DESC,w.updated_at DESC LIMIT 100`, actor.storeId, studentId),
    one<any>(db, 'SELECT grade_label AS grade,guardian_name AS guardianName,guardian_phone_enc AS guardianPhoneEnc,updated_at AS detailsUpdatedAt FROM student_profile_details WHERE student_id=? AND store_id=?', studentId, actor.storeId),
  ]);
  student.grade = details?.grade ?? null;
  student.guardianName = details?.guardianName ?? null;
  student.guardianPhone = details?.guardianPhoneEnc ? await decrypt(c.env.DATA_KEY, details.guardianPhoneEnc) : null;
  student.detailsUpdatedAt = details?.detailsUpdatedAt ?? null;
  const sessions = attendance.filter((x) => x.sessionStatus === 'COMPLETED');
  const counted = sessions.filter((x) => ['PRESENT', 'MAKEUP', 'EXCUSED', 'ABSENT'].includes(x.status));
  const attendanceSummary = {
    totalRecorded: counted.length,
    present: counted.filter((x) => x.status === 'PRESENT').length,
    makeup: counted.filter((x) => x.status === 'MAKEUP').length,
    excused: counted.filter((x) => x.status === 'EXCUSED').length,
    absent: counted.filter((x) => x.status === 'ABSENT').length,
    last7Days: counted.filter((x) => x.startsAt >= past7).length,
    last30Days: counted.filter((x) => x.startsAt >= past30).length,
    last90Days: counted.filter((x) => x.startsAt >= past90).length,
    nextSession: attendance.filter((x) => x.startsAt > nowAt && x.sessionStatus === 'SCHEDULED').sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0] ?? null,
    lastSession: sessions[0] ?? null,
  };
  const taskItems = orders.map((task) => ({ id: task.id, taskNo: task.task_no, at: task.created_at, item: itemLabel(task), points: task.points_total, status: task.status, pickedUpAt: task.picked_up_at, failureCode: task.failure_code }));
  return c.json({ timezone: await storeTz(db, actor.storeId), student, classes, memberships, enrollments, packages, creditLedger, attendance, attendanceSummary,
    points: { balance: wallet?.balance ?? 0, held: wallet?.held ?? 0, available: (wallet?.balance ?? 0) - (wallet?.held ?? 0), ledger: points },
    orders: taskItems, wishlist: wishlist.map((x) => ({ ...x, isGoal: !!x.isGoal })) });
});

profiles.get('/teachers/:id', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, teacherId = c.req.param('id');
  const teacher = await one<any>(db, `SELECT id,login,display_name AS name,status,created_at AS createdAt,last_login_at AS lastLoginAt
    FROM users WHERE id=? AND store_id=? AND role='TEACHER'`, teacherId, actor.storeId);
  if (!teacher) return c.json({ code: 'NOT_FOUND', message: '找不到这位老师' }, 404);
  const [classes, history, attendanceActions, points, helpedOrders] = await Promise.all([
    currentStoreClasses(db, actor.storeId, teacherId, 'TEACHER'),
    membershipHistory(db, actor.storeId, teacherId, 'TEACHER'),
    all<any>(db, `SELECT a.id,a.lesson_session_id AS sessionId,a.student_id AS studentId,a.from_status AS fromStatus,a.to_status AS toStatus,a.reason,a.created_at AS at,
      s.starts_at AS lessonAt,s.class_id AS classId,c.name AS className FROM attendance_changes a JOIN lesson_sessions s ON s.id=a.lesson_session_id
      LEFT JOIN classes c ON c.id=s.class_id AND c.store_id=s.store_id WHERE a.store_id=? AND a.actor_id=? ORDER BY a.created_at DESC LIMIT 500`, actor.storeId, teacherId),
    teacherPointHistory(db, actor.storeId, teacherId),
    all<TaskRow>(db, `SELECT * FROM print_tasks WHERE store_id=? AND (created_by=? OR picked_up_by=?) ORDER BY created_at DESC LIMIT 300`, actor.storeId, teacherId, teacherId),
  ]);
  const bySession = new Map<string, any>();
  for (const change of attendanceActions) {
    const row = bySession.get(change.sessionId) ?? { sessionId: change.sessionId, lessonAt: change.lessonAt, classId: change.classId, className: change.className, studentsChanged: new Set<string>(), latestAt: change.at };
    row.studentsChanged.add(change.studentId); bySession.set(change.sessionId, row);
  }
  const classesTaught = [...bySession.values()].map((x) => ({ ...x, studentsChanged: x.studentsChanged.size }));
  return c.json({ timezone: await storeTz(db, actor.storeId), teacher, classes, history, teachingActions: classesTaught, attendanceActions, points,
    helpedOrders: helpedOrders.map((task) => ({ id: task.id, taskNo: task.task_no, studentId: task.student_id, at: task.created_at, item: itemLabel(task), status: task.status, pickedUpAt: task.picked_up_at, role: task.created_by === teacherId ? '协助兑换' : '成品交付' })) });
});
