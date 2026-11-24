import { Hono } from 'hono';
import { Actor, Env, all, one } from '../lib/core';
import { requireAuth, requireRole } from '../lib/auth';
import { itemLabel, TaskRow } from '../services/tasks';

type H = { Bindings: Env; Variables: { actor: Actor } };
export const profiles = new Hono<H>();
profiles.use('*', requireAuth(), requireRole('ADMIN'));

profiles.get('/students/:id', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, studentId = c.req.param('id');
  const student = await one<any>(db, `SELECT id,login,display_name AS name,status,created_at AS createdAt,updated_at AS updatedAt
    FROM users WHERE id=? AND store_id=? AND role='STUDENT'`, studentId, actor.storeId);
  if (!student) return c.json({ code: 'NOT_FOUND', message: '找不到这个学生' }, 404);
  const nowAt = new Date().toISOString(), past7 = new Date(Date.now() - 7 * 86400_000).toISOString(), past30 = new Date(Date.now() - 30 * 86400_000).toISOString(), past90 = new Date(Date.now() - 90 * 86400_000).toISOString();
  const [classes, memberships, enrollments, packages, creditLedger, attendance, points, orders, wallet, wishlist] = await Promise.all([
    all<any>(db, `SELECT c.id,c.name,c.status FROM class_members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.member_role='STUDENT' AND c.store_id=? ORDER BY c.name`, studentId, actor.storeId),
    all<any>(db, `SELECT h.class_id AS classId,c.name AS className,h.member_role AS role,h.valid_from AS fromAt,h.valid_until AS untilAt,h.source
      FROM class_membership_history h JOIN classes c ON c.id=h.class_id WHERE h.user_id=? AND h.store_id=? ORDER BY h.valid_from DESC LIMIT 200`, studentId, actor.storeId),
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
  ]);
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
  const timeline = [
    ...attendance.map((x) => ({ at: x.startsAt, type: 'ATTENDANCE', label: `课堂 · ${x.status}`, detail: x.className ?? x.source, referenceId: x.sessionId })),
    ...points.map((x) => ({ at: x.at, type: 'POINTS', label: `积分 · ${x.kind}`, detail: x.reason, referenceId: x.id })),
    ...creditLedger.map((x) => ({ at: x.at, type: 'COURSE_CREDIT', label: `课时 · ${x.kind}`, detail: `${x.creditsDelta > 0 ? '+' : ''}${x.creditsDelta} · ${x.reason ?? x.packageName}`, referenceId: x.id })),
    ...taskItems.map((x) => ({ at: x.at, type: 'ORDER', label: `兑换 · ${x.status}`, detail: x.item, referenceId: x.id })),
    ...enrollments.map((x) => ({ at: x.enrolledAt, type: 'ENROLLMENT', label: '报名记录', detail: x.courseType, referenceId: x.id })),
    ...wishlist.map((x) => ({ at: x.selectedAt, type: 'WISHLIST', label: x.isGoal ? '学习心愿目标' : '收藏作品', detail: x.title, referenceId: x.id })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 500);
  return c.json({ student, classes, memberships, enrollments, packages, creditLedger, attendance, attendanceSummary,
    points: { balance: wallet?.balance ?? 0, held: wallet?.held ?? 0, available: (wallet?.balance ?? 0) - (wallet?.held ?? 0), ledger: points },
    orders: taskItems, wishlist: wishlist.map((x) => ({ ...x, isGoal: !!x.isGoal })), timeline });
});

profiles.get('/teachers/:id', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, teacherId = c.req.param('id');
  const teacher = await one<any>(db, `SELECT id,login,display_name AS name,status,created_at AS createdAt,last_login_at AS lastLoginAt
    FROM users WHERE id=? AND store_id=? AND role='TEACHER'`, teacherId, actor.storeId);
  if (!teacher) return c.json({ code: 'NOT_FOUND', message: '找不到这位老师' }, 404);
  const [classes, history, attendanceActions, points, helpedOrders] = await Promise.all([
    all<any>(db, `SELECT c.id,c.name,c.status FROM class_members m JOIN classes c ON c.id=m.class_id WHERE m.user_id=? AND m.member_role='TEACHER' AND c.store_id=? ORDER BY c.name`, teacherId, actor.storeId),
    all<any>(db, `SELECT h.class_id AS classId,c.name AS className,h.valid_from AS fromAt,h.valid_until AS untilAt,h.source
      FROM class_membership_history h JOIN classes c ON c.id=h.class_id WHERE h.user_id=? AND h.store_id=? AND h.member_role='TEACHER' ORDER BY h.valid_from DESC LIMIT 200`, teacherId, actor.storeId),
    all<any>(db, `SELECT a.id,a.lesson_session_id AS sessionId,a.student_id AS studentId,a.from_status AS fromStatus,a.to_status AS toStatus,a.reason,a.created_at AS at,
      s.starts_at AS lessonAt,s.class_id AS classId,c.name AS className FROM attendance_changes a JOIN lesson_sessions s ON s.id=a.lesson_session_id
      LEFT JOIN classes c ON c.id=s.class_id AND c.store_id=s.store_id WHERE a.store_id=? AND a.actor_id=? ORDER BY a.created_at DESC LIMIT 500`, actor.storeId, teacherId),
    all<any>(db, `SELECT id,user_id AS studentId,kind,amount,reason_text AS reason,task_id AS taskId,created_at AS at
      FROM point_ledger WHERE actor_id=? AND kind IN ('GRANT','DEDUCT','REVERSAL') ORDER BY created_at DESC LIMIT 500`, teacherId),
    all<TaskRow>(db, `SELECT * FROM print_tasks WHERE store_id=? AND (created_by=? OR picked_up_by=?) ORDER BY created_at DESC LIMIT 300`, actor.storeId, teacherId, teacherId),
  ]);
  const bySession = new Map<string, any>();
  for (const change of attendanceActions) {
    const row = bySession.get(change.sessionId) ?? { sessionId: change.sessionId, lessonAt: change.lessonAt, classId: change.classId, className: change.className, studentsChanged: new Set<string>(), latestAt: change.at };
    row.studentsChanged.add(change.studentId); bySession.set(change.sessionId, row);
  }
  const classesTaught = [...bySession.values()].map((x) => ({ ...x, studentsChanged: x.studentsChanged.size }));
  return c.json({ teacher, classes, history, teachingActions: classesTaught, attendanceActions, points,
    helpedOrders: helpedOrders.map((task) => ({ id: task.id, taskNo: task.task_no, studentId: task.student_id, at: task.created_at, item: itemLabel(task), status: task.status, pickedUpAt: task.picked_up_at, role: task.created_by === teacherId ? '协助兑换' : '成品交付' })) });
});
