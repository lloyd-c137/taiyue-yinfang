import { Hono } from 'hono';
import { TaskCreateReq, CancelReq, ReviewReq, IssueReq, PickupLookupReq, PickupConfirmReq, ISSUE_TYPES } from '@taiyue/shared';
import { Env, Actor, one, all, stmt, now, id, bad, forbidden, notFound, unprocessable, auditStmt, notifyStmt, getSettings } from '../lib/core';
import { requireAuth, requireRole, teacherStudentIds, assertCanActOnStudent } from '../lib/auth';
import { createTask, loadTask, presentTask, cancelTask, transition, releaseStmts, adminNotifyStmts, itemLabel, TaskRow } from '../services/tasks';
import { invalidate, kick } from '../lib/hub';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const tasks = new Hono<H>();
tasks.use('*', requireAuth());

async function canSeeTask(db: D1Database, a: Actor, t: TaskRow) {
  if (a.role === 'ADMIN') return;
  if (a.role === 'STUDENT') { if (t.student_id !== a.id) throw forbidden(); return; }
  if (!(await teacherStudentIds(db, a.id)).has(t.student_id)) throw forbidden('只能看你班上学生的打印');
}

const wu = (c: any) => c.executionCtx.waitUntil.bind(c.executionCtx);

tasks.post('/tasks', async (c) => {
  const a = c.get('actor');
  if ((a.role as string) === 'STUDENT') throw forbidden('学生端暂不支持制作印章');
  const b = TaskCreateReq.parse(await c.req.json());
  const studentId = a.role === 'STUDENT' ? a.id : b.studentId;
  if (!studentId) throw bad('请选学生');
  if (b.fulfillmentType === 'STOCK' && a.role !== 'STUDENT') throw forbidden();
  await assertCanActOnStudent(c.env.DB, a, studentId);
  const s = await getSettings(c.env.DB);
  if (!b.handleModelId && !s.allowBaseOnlyTasks) throw bad('请先挑一个把手');
  let r;
  for (let i = 0; i < 3; i++) {
    try { r = await createTask(c.env, a, { ...b, studentId }); break; }
    catch (e) { if (i < 2 && /task_no/.test(String((e as any)?.message))) continue; throw e; }
  }
  invalidate(c.env, a.storeId, { users: [studentId], roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'wallet', ...(r!.fulfillmentType === 'STOCK' ? ['pickup', 'today'] : [])] }, wu(c));
  if (r!.status === 'QUEUED') kick(c.env, a.storeId, wu(c));
  return c.json(r);
});

tasks.get('/tasks', async (c) => {
  const a = c.get('actor');
  const q = c.req.query();
  const args: unknown[] = [a.storeId];
  let sql = `SELECT t.*, u.display_name AS student_name FROM print_tasks t JOIN users u ON u.id=t.student_id WHERE t.store_id=?`;
  if (a.role === 'STUDENT') { sql += ' AND t.student_id=?'; args.push(a.id); }
  if (q.studentId) { sql += ' AND t.student_id=?'; args.push(q.studentId); }
  if (q.status) { const ss = q.status.split(','); sql += ` AND t.status IN (${ss.map(() => '?').join(',')})`; args.push(...ss); }
  if (q.q) { sql += ' AND (t.task_no LIKE ? OR u.display_name LIKE ? OR u.pinyin_initials LIKE ?)'; args.push(`%${q.q}%`, `%${q.q}%`, `${q.q.toLowerCase()}%`); }
  if (q.cancelRequested) sql += ' AND t.cancel_requested_at IS NOT NULL';
  sql += ` ORDER BY CASE t.status WHEN 'COMPLETED' THEN 0 WHEN 'PRINTING' THEN 1 WHEN 'STARTING' THEN 1 WHEN 'PAUSED' THEN 1 ELSE 2 END, t.created_at DESC LIMIT ${Math.min(200, Number(q.limit) || 100)}`;
  let rows = await all<TaskRow & { student_name: string }>(c.env.DB, sql, ...args);
  if (a.role === 'TEACHER') { const mine = await teacherStudentIds(c.env.DB, a.id); rows = rows.filter((r) => mine.has(r.student_id)); }
  return c.json({ items: rows.map((t) => presentTask(t, a.role, { studentName: t.student_name })) });
});

tasks.get('/tasks/:id', async (c) => {
  const a = c.get('actor');
  const t = await loadTask(c.env.DB, c.req.param('id'));
  await canSeeTask(c.env.DB, a, t);
  const stu = await one<any>(c.env.DB, 'SELECT display_name, login FROM users WHERE id=?', t.student_id);
  const events = await all(c.env.DB, `SELECT e.to_status AS toStatus, e.from_status AS fromStatus, e.note, e.actor_type AS actorType, u.display_name AS actorName, e.created_at AS createdAt
    FROM task_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.task_id=? ORDER BY e.created_at`, t.id);
  const issues = await all(c.env.DB, 'SELECT i.id, i.type, i.description, i.status, i.resolution_note AS resolutionNote, u.display_name AS reporter, i.created_at AS createdAt FROM issues i JOIN users u ON u.id=i.reporter_id WHERE i.task_id=? ORDER BY i.created_at', t.id);
  const settings = await getSettings(c.env.DB);
  const printer = t.printer_id ? await one<any>(c.env.DB, 'SELECT name FROM printers WHERE id=?', t.printer_id) : null;
  const ahead = t.status === 'QUEUED' || t.status === 'READY' || t.status === 'PREPARING'
    ? (await one<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM print_tasks WHERE store_id=? AND status IN ('QUEUED','PREPARING','READY','STARTING','PRINTING','PAUSED') AND created_at < ?", t.store_id, t.created_at))?.n ?? 0 : null;
  return c.json({
    task: presentTask(t, a.role, { studentName: stu?.display_name, studentLogin: stu?.login, printerName: printer?.name ?? null, queueAhead: ahead }),
    events, issues,
    pickup: t.status === 'COMPLETED' && (a.role !== 'STUDENT' || t.student_id === a.id) ? { code: a.role === 'STUDENT' ? t.pickup_code : null, location: settings.pickupLocation, hours: settings.pickupHours } : null,
  });
});

tasks.post('/tasks/:id/cancel', async (c) => {
  const a = c.get('actor');
  const b = CancelReq.parse(await c.req.json().catch(() => ({})));
  const t = await loadTask(c.env.DB, c.req.param('id'));
  await canSeeTask(c.env.DB, a, t);
  const r = await cancelTask(c.env, a, t, b.reason);
  invalidate(c.env, a.storeId, { users: [t.student_id], roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'wallet', 'dispatch'] }, wu(c));
  return c.json(r);
});

tasks.get('/reviews', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  let rows = await all<TaskRow & { student_name: string }>(c.env.DB, "SELECT t.*, u.display_name AS student_name FROM print_tasks t JOIN users u ON u.id=t.student_id WHERE t.store_id=? AND t.status='PENDING_REVIEW' ORDER BY t.created_at", a.storeId);
  if (a.role === 'TEACHER') { const mine = await teacherStudentIds(c.env.DB, a.id); rows = rows.filter((r) => mine.has(r.student_id)); }
  return c.json({ items: rows.map((t) => presentTask(t, a.role, { studentName: t.student_name })) });
});

tasks.post('/tasks/:id/review', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const b = ReviewReq.parse(await c.req.json());
  const t = await loadTask(c.env.DB, c.req.param('id'));
  await canSeeTask(c.env.DB, a, t);
  if (b.decision === 'reject' && !b.reason) throw bad('不同意的话，写一句原因给学生');
  const label = itemLabel(t);
  if (b.decision === 'approve') {
    await transition(c.env.DB, t, 'approve', { type: 'USER', id: a.id }, { set: { reviewed_by: a.id, reviewed_at: now() }, note: `${a.displayName} 同意了`,
      extra: [notifyStmt(c.env.DB, t.student_id, 'task', `${a.displayName}同意了你的打印：${label}`, `/s/tasks/${t.id}`), auditStmt(c.env.DB, a.id, 'task.approve', 'print_task', t.id)] });
    kick(c.env, a.storeId, wu(c));
  } else {
    await transition(c.env.DB, t, 'reject', { type: 'USER', id: a.id }, { set: { reviewed_by: a.id, reviewed_at: now(), reject_reason: b.reason }, note: `${a.displayName} 没同意：${b.reason}`,
      extra: [...releaseStmts(c.env.DB, t, a.id), notifyStmt(c.env.DB, t.student_id, 'task', `${a.displayName}没同意：${b.reason}（积分已退回）`, `/s/tasks/${t.id}`), auditStmt(c.env.DB, a.id, 'task.reject', 'print_task', t.id)] });
  }
  invalidate(c.env, a.storeId, { users: [t.student_id], roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'wallet', 'reviews'] }, wu(c));
  return c.json({ ok: true });
});

// ---------- 问题反馈（T-06）----------
tasks.post('/tasks/:id/issues', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const b = IssueReq.parse(await c.req.json());
  const t = await loadTask(c.env.DB, c.req.param('id'));
  await canSeeTask(c.env.DB, a, t);
  const iid = id();
  const label = ISSUE_TYPES.find((x) => x.id === b.type)?.label ?? '';
  await c.env.DB.batch([
    stmt(c.env.DB, 'INSERT INTO issues (id, task_id, reporter_id, type, description, created_at) VALUES (?,?,?,?,?,?)', iid, t.id, a.id, b.type, b.description ?? null, now()),
    stmt(c.env.DB, 'INSERT INTO task_events (id, task_id, from_status, to_status, actor_type, actor_id, note, created_at) VALUES (?,?,?,?,?,?,?,?)', id(), t.id, t.status, t.status, 'USER', a.id, `${a.displayName} 反馈：${label}${b.description ? `，${b.description}` : ''}`, now()),
    ...(await adminNotifyStmts(c.env.DB, a.storeId, `${a.displayName}反馈 ${t.task_no}：${label}`, `/a/print?tab=problem`)),
    auditStmt(c.env.DB, a.id, 'issue.create', 'issue', iid),
  ]);
  invalidate(c.env, a.storeId, { roles: ['ADMIN'], keys: ['issues', 'tasks', 'today'] }, wu(c));
  return c.json({ id: iid });
});

// ---------- 取件（T-07 / A-09）----------
tasks.post('/pickups/lookup', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const { code } = PickupLookupReq.parse(await c.req.json());
  const t = await one<TaskRow>(c.env.DB, "SELECT * FROM print_tasks WHERE store_id=? AND status='COMPLETED' AND pickup_code=?", a.storeId, code);
  if (!t) throw notFound('没找到这个取件码，请再核对一下');
  await canSeeTask(c.env.DB, a, t);
  const stu = await one<any>(c.env.DB, `SELECT u.display_name AS name, u.login, (SELECT GROUP_CONCAT(cl.name,'、') FROM class_members m JOIN classes cl ON cl.id=m.class_id WHERE m.user_id=u.id AND m.member_role='STUDENT') AS classes FROM users u WHERE u.id=?`, t.student_id);
  return c.json({ task: presentTask(t, a.role, { studentName: stu?.name, studentLogin: stu?.login, studentClasses: stu?.classes }) });
});

tasks.post('/pickups/confirm', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const { taskIds } = PickupConfirmReq.parse(await c.req.json());
  const done: string[] = [];
  const users: string[] = [];
  for (const tid of taskIds) {
    const t = await loadTask(c.env.DB, tid);
    await canSeeTask(c.env.DB, a, t);
    await transition(c.env.DB, t, 'pickup', { type: 'USER', id: a.id }, { set: { picked_up_at: now(), picked_up_by: a.id }, note: `${a.displayName} 交给了学生`,
      extra: [notifyStmt(c.env.DB, t.student_id, 'picked', `已领取：${itemLabel(t)}`, `/s/tasks/${t.id}`), auditStmt(c.env.DB, a.id, 'pickup.confirm', 'print_task', t.id)] });
    done.push(t.id); users.push(t.student_id);
  }
  invalidate(c.env, a.storeId, { users, roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'pickup', 'today'] }, wu(c));
  return c.json({ done });
});

export { unprocessable };
