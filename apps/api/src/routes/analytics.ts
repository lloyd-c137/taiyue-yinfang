import { Hono } from 'hono';
import { EventsReq } from '@taiyue/shared';
import { Env, Actor, all, one, stmt, now, id, getSettings, storeTz, tzOffsetMinutes, storeDate, auditStmt } from '../lib/core';
import { requireAuth, requireRole } from '../lib/auth';
import { itemLabel, TaskRow } from '../services/tasks';
import { lessonMetricRates, summarizeTeacherEfficiency } from '../services/lesson-metrics';
import { shopModelOutcomes } from '../services/shop-analytics';
import { csvCell } from '../lib/csv';

/**
 * 数据与埋点。
 * - 「上课」= 学生当天被老师登过分（加分或扣分，不含已撤回）。从积分账本实时推算，不用老师另外点名。
 * - 「兑换」= 一条打印任务（不含已取消、已驳回）。
 * - 埋点：前端批量上报到 events 表，用来看商城漏斗、搜索词、标签效果。
 */
export const analytics = new Hono<{ Bindings: Env; Variables: { actor: Actor } }>();
analytics.use('*', requireAuth());

const LIVE = "status NOT IN ('CANCELLED','REJECTED')";
const MAX_EXPORT_ROWS = 50_000;
const days = (a: string | null, b: string | null) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 86400_000 * 10) / 10 : null);

async function tzMod(db: D1Database, storeId: string) {
  const tz = await storeTz(db, storeId);
  const m = tzOffsetMinutes(tz);
  return { tz, mod: `${m >= 0 ? '+' : ''}${m} minutes`, today: storeDate(tz).iso };
}

/** 每个学生每天一条「上课」记录（SQL 片段，参数：?1 时区修正、?2 门店） */
const CLASS_DAYS = `cls AS (
  SELECT l.user_id AS sid, date(l.created_at, ?1) AS day, MIN(l.created_at) AS first_at, MAX(l.created_at) AS last_at,
    SUM(l.amount) AS net, COUNT(*) AS grants, group_concat(DISTINCT t.display_name) AS teachers
  FROM point_ledger l JOIN users u ON u.id=l.user_id LEFT JOIN users t ON t.id=l.actor_id AND t.store_id=u.store_id
  WHERE u.store_id=?2 AND u.role='STUDENT' AND l.kind IN ('GRANT','DEDUCT')
    AND NOT EXISTS (SELECT 1 FROM point_ledger r WHERE r.reverses_id=l.id)
  GROUP BY l.user_id, date(l.created_at, ?1)
), gaps AS (
  SELECT cls.*, LAG(day) OVER (PARTITION BY sid ORDER BY day) AS prev_day,
    ROW_NUMBER() OVER (PARTITION BY sid ORDER BY day DESC) AS rn FROM cls
)`;

const CLASS_NAMES = "(SELECT group_concat(c.name, '、') FROM class_members cm JOIN classes c ON c.id=cm.class_id AND c.store_id=u.store_id WHERE cm.user_id=u.id AND cm.member_role='STUDENT')";

// ---------- 埋点上报（老师、管理员页面）----------
analytics.post('/events', requireRole('TEACHER', 'ADMIN'), async (c) => {
  const a = c.get('actor');
  const b = EventsReq.parse(await c.req.json());
  const t = now();
  await c.env.DB.batch(b.events.map((e) => stmt(c.env.DB,
    'INSERT INTO events (id, store_id, user_id, role, session_id, name, student_id, model_id, props_json, client_ts, created_at, schema_version) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    id(), a.storeId, a.id, a.role, e.sessionId ?? null, e.name, null, e.modelId ?? null, JSON.stringify(e.props), null, t, e.schemaVersion)));
  return c.json({ ok: true, n: b.events.length });
});

analytics.use('/admin/analytics/*', requireRole('ADMIN'));

// Authoritative V2 attendance and package-consumption metrics; legacy point-derived sessions stay separate.
analytics.get('/admin/analytics/lessons', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, q = c.req.query();
  const days = q.days == null ? 30 : Number(q.days);
  if (![7, 30, 90].includes(days)) return c.json({ code: 'INVALID_RANGE', message: '时间范围只能选近 7、30 或 90 天' }, 400);
  if (q.classId && !(await one(db, "SELECT id FROM classes WHERE id=? AND store_id=?", q.classId, actor.storeId))) return c.json({ code: 'CLASS_NOT_FOUND', message: '找不到这个班级' }, 404);
  const timezone = await storeTz(db, actor.storeId);
  const to = new Date().toISOString(), from = new Date(Date.now() - days * 86400_000).toISOString();
  const classFilter = q.classId ? 'AND s.class_id=?' : '';
  const args = q.classId ? [actor.storeId, from, to, q.classId] : [actor.storeId, from, to];
  const counts = await one<any>(db, `SELECT COUNT(DISTINCT s.id) AS completedSessions,
      SUM(r.attendance_status='PRESENT') AS present,SUM(r.attendance_status='MAKEUP') AS makeup,
      SUM(r.attendance_status='ABSENT') AS absent,SUM(r.attendance_status='EXCUSED') AS excused,
      SUM(o.status='CONSUMED' AND (r.attendance_status='PRESENT' OR (r.attendance_status='MAKEUP' AND COALESCE(json_extract(s.credit_policy_json,'$.chargeMakeupLessonCredits'),1)=1))) AS consumedCredits,
      SUM(o.status='NO_VALID_CREDITS' AND (r.attendance_status='PRESENT' OR (r.attendance_status='MAKEUP' AND COALESCE(json_extract(s.credit_policy_json,'$.chargeMakeupLessonCredits'),1)=1))) AS noValidCredits,
      SUM(o.status='CONSUMED' AND r.attendance_status IN ('ABSENT','EXCUSED')) AS policyBilledNonAttendanceCredits,
      SUM((r.attendance_status='PRESENT' OR (r.attendance_status='MAKEUP' AND COALESCE(json_extract(s.credit_policy_json,'$.chargeMakeupLessonCredits'),1)=1)) AND (o.status IS NULL OR o.status IN ('REVERSED','NOT_ATTENDED'))) AS pendingCreditOutcomes
    FROM lesson_sessions s LEFT JOIN lesson_roster r ON r.lesson_session_id=s.id AND r.store_id=s.store_id
    LEFT JOIN lesson_credit_outcomes o ON o.lesson_session_id=s.id AND o.store_id=s.store_id AND o.student_id=r.student_id
    WHERE s.store_id=? AND s.starts_at>=? AND s.starts_at<? AND s.status='COMPLETED' AND s.source<>'LEGACY_PROXY' ${classFilter}`, ...args);
  const normalized = Object.fromEntries(['completedSessions','present','makeup','absent','excused','noValidCredits','consumedCredits','policyBilledNonAttendanceCredits','pendingCreditOutcomes']
    .map((key) => [key, Number(counts?.[key] ?? 0)])) as any;
  const rates = lessonMetricRates(normalized);
  return c.json({ window: { days, from, to, timezone }, counts: normalized, rates,
    definitions: {
      attendanceRate: '（正常到课 + 补课到课）÷（正常到课 + 补课到课 + 缺课）；请假、取消、未确认和未来课程不计入分母。',
      creditCoverageRate: '已有消课结果中，正常到课或按课包政策计费的补课所产生的实际扣课 ÷（上述实际扣课 + 无有效课时）；请假/缺课的政策扣课单独统计，不算有效消课。',
      source: 'lesson_sessions、lesson_roster、lesson_credit_outcomes 与课时账本；排除旧积分推算课堂。',
    } });
});

analytics.get('/admin/analytics/teacher-efficiency', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, q = c.req.query();
  const days = q.days == null ? 30 : Number(q.days);
  if (![7, 30, 90].includes(days)) return c.json({ code: 'INVALID_RANGE', message: '时间范围只能选近 7、30 或 90 天' }, 400);
  const from = new Date(Date.now() - days * 86400_000).toISOString();
  const rows = await all<any>(db, `SELECT session_id AS flowId,
      MAX(CASE WHEN name='classroom_completed' THEN CAST(json_extract(props_json,'$.durationSeconds') AS REAL) END) AS durationSeconds,
      MAX(CASE WHEN name IN ('classroom_open','classroom_completed') THEN CAST(json_extract(props_json,'$.rosterSize') AS REAL) END) AS rosterSize,
      MAX(name='classroom_failed') AS failed
    FROM events WHERE store_id=? AND role='TEACHER' AND created_at>=?
      AND name IN ('classroom_open','classroom_completed','classroom_failed') AND session_id IS NOT NULL
    GROUP BY session_id HAVING MAX(name='classroom_open')=1`, actor.storeId, from);
  const metrics = summarizeTeacherEfficiency(rows.map((row) => ({ durationSeconds: row.durationSeconds == null ? null : Number(row.durationSeconds),
    rosterSize: row.rosterSize == null ? null : Number(row.rosterSize), failed: !!row.failed })));
  const timezone = await storeTz(db, actor.storeId);
  return c.json({ window: { days, from, to: new Date().toISOString(), timezone }, metrics,
    note: '基于课堂页面开始/结束的浏览器计时，受暂停和设备时间影响；样本描述流程，不用于评价教师，也不证明改进因果。10 次以下样本不足。' });
});

// ---------- 上课：每个学生上次 / 这次 / 间隔 ----------
analytics.get('/admin/analytics/students', async (c) => {
  const a = c.get('actor'); const db = c.env.DB; const q = c.req.query();
  const { mod, today } = await tzMod(db, a.storeId);
  const s = await getSettings(db);
  const args: unknown[] = [mod, a.storeId];
  let filt = '';
  if (q.classId) { filt = " AND u.id IN (SELECT user_id FROM class_members WHERE class_id=?3 AND member_role='STUDENT')"; args.push(q.classId); }
  const rows = await all<any>(db, `WITH ${CLASS_DAYS}, agg AS (
      SELECT sid, COUNT(*) AS sessions, MIN(day) AS first_day, SUM(day >= date('now', ?1, '-29 days')) AS sessions30,
        AVG(julianday(day) - julianday(prev_day)) AS avg_gap FROM gaps GROUP BY sid)
    SELECT u.id, u.display_name AS name, u.login, ${CLASS_NAMES} AS classes,
      COALESCE(ag.sessions, 0) AS sessions, COALESCE(ag.sessions30, 0) AS sessions30, ag.first_day AS firstDay, ag.avg_gap AS avgGap,
      g.day AS lastDay, g.first_at AS lastAt, g.prev_day AS prevDay,
      (SELECT first_at FROM gaps p WHERE p.sid=u.id AND p.day=g.prev_day) AS prevAt,
      julianday(g.day) - julianday(g.prev_day) AS lastGap, julianday(date('now', ?1)) - julianday(g.day) AS daysSince,
      (SELECT COUNT(*) FROM print_tasks t WHERE t.student_id=u.id AND t.store_id=u.store_id AND t.${LIVE}) AS redemptions,
      (SELECT MAX(created_at) FROM print_tasks t WHERE t.student_id=u.id AND t.store_id=u.store_id AND t.${LIVE}) AS lastRedeemAt,
      COALESCE(w.balance - w.held, 0) AS available
    FROM users u LEFT JOIN agg ag ON ag.sid=u.id LEFT JOIN gaps g ON g.sid=u.id AND g.rn=1 LEFT JOIN wallets w ON w.user_id=u.id
    WHERE u.store_id=?2 AND u.role='STUDENT' AND u.status='ACTIVE'${filt}
    ORDER BY (g.day IS NULL), daysSince DESC, u.display_name`, ...args);
  const items = rows.map((r) => ({ ...r, avgGap: r.avgGap == null ? null : Math.round(r.avgGap * 10) / 10, absent: r.daysSince != null && r.daysSince >= s.absentAlertDays }));
  const withGap = items.filter((r) => r.avgGap != null).map((r) => r.avgGap as number).sort((x, y) => x - y);
  const active30 = items.filter((r) => r.sessions30 > 0);
  return c.json({
    today, absentAlertDays: s.absentAlertDays, items,
    summary: {
      students: items.length,
      active30: active30.length,
      never: items.filter((r) => !r.lastDay).length,
      absent: items.filter((r) => r.absent).length,
      medianGap: withGap.length ? withGap[Math.floor(withGap.length / 2)] : null,
      sessions30: active30.reduce((n, r) => n + r.sessions30, 0),
      redeemedActive30: active30.filter((r) => r.lastRedeemAt && Date.parse(r.lastRedeemAt) > Date.now() - 30 * 86400_000).length,
    },
  });
});

// ---------- 一个学生的完整时间线：每次上课 + 每次兑换 ----------
analytics.get('/admin/analytics/students/:id', async (c) => {
  const a = c.get('actor'); const db = c.env.DB; const sid = c.req.param('id');
  const { mod } = await tzMod(db, a.storeId);
  const u = await one<any>(db, `SELECT u.id, u.display_name AS name, u.login, ${CLASS_NAMES} AS classes FROM users u WHERE u.id=? AND u.store_id=? AND u.role='STUDENT'`, sid, a.storeId);
  if (!u) return c.json({ code: 'NOT_FOUND', message: '找不到这个学生' }, 404);
  const classes = await all<any>(db, `WITH ${CLASS_DAYS} SELECT day, first_at AS firstAt, last_at AS lastAt, net, grants, teachers, prev_day AS prevDay,
      julianday(day) - julianday(prev_day) AS gap FROM gaps WHERE sid=?3 ORDER BY day DESC LIMIT 300`, mod, a.storeId, sid);
  const tasks = await all<TaskRow>(db, `SELECT * FROM print_tasks WHERE student_id=? AND store_id=? AND ${LIVE} ORDER BY created_at`, sid, a.storeId);
  const classDays = classes.map((x) => x.day as string).sort();
  const offMin = tzOffsetMinutes(await storeTz(db, a.storeId));
  const localDay = (iso: string) => new Date(Date.parse(iso) + offMin * 60000).toISOString().slice(0, 10);
  const redemptions = tasks.map((t, i) => {
    const prev = i ? tasks[i - 1].created_at : null;
    const d = localDay(t.created_at);
    const lastClass = [...classDays].reverse().find((x) => x <= d) ?? null;
    return {
      id: t.id, taskNo: t.task_no, at: t.created_at, item: itemLabel(t), points: t.points_total, status: t.status,
      gapDays: days(prev, t.created_at),
      classesSincePrev: classDays.filter((x) => (!prev || x > localDay(prev)) && x <= d).length,
      daysAfterClass: lastClass ? days(`${lastClass}T00:00:00Z`, `${d}T00:00:00Z`) : null,
    };
  }).reverse();
  return c.json({ student: u, classes, redemptions });
});

// ---------- 兑换：每一次兑换时间、离上次多久、攒了几节课 ----------
analytics.get('/admin/analytics/redemptions', async (c) => {
  const a = c.get('actor'); const db = c.env.DB; const q = c.req.query();
  const { mod } = await tzMod(db, a.storeId);
  const from = q.from ?? new Date(Date.now() - 30 * 86400_000).toISOString(), to = q.to ?? new Date(Date.now() + 86400_000).toISOString();
  const rows = await all<any>(db, `WITH ${CLASS_DAYS}, x AS (
      SELECT t.*, LAG(t.created_at) OVER (PARTITION BY t.student_id ORDER BY t.created_at) AS prev_at FROM print_tasks t WHERE t.store_id=?2 AND t.${LIVE})
    SELECT x.id, x.task_no AS taskNo, x.created_at AS at, x.prev_at AS prevAt, x.points_total AS points, x.status, x.snapshot_json, x.created_by_role AS byRole,
      u.display_name AS student, u.login, cb.display_name AS byName,
      (SELECT MAX(day) FROM cls WHERE cls.sid=x.student_id AND cls.day <= date(x.created_at, ?1)) AS lastClassDay,
      (SELECT COUNT(*) FROM cls WHERE cls.sid=x.student_id AND cls.day <= date(x.created_at, ?1) AND (x.prev_at IS NULL OR cls.day > date(x.prev_at, ?1))) AS classesSincePrev,
      date(x.created_at, ?1) AS localDay
    FROM x JOIN users u ON u.id=x.student_id AND u.store_id=x.store_id LEFT JOIN users cb ON cb.id=x.created_by AND cb.store_id=x.store_id
    WHERE x.created_at >= ?3 AND x.created_at < ?4 ORDER BY x.created_at DESC LIMIT 1000`, mod, a.storeId, from, to);
  const items = rows.map((r) => {
    const s = JSON.parse(r.snapshot_json);
    return { id: r.id, taskNo: r.taskNo, at: r.at, student: r.student, login: r.login, by: r.byName, item: `${s.handle.title}${s.base ? ' + 底座' : ''}`, points: r.points, status: r.status,
      gapDays: days(r.prevAt, r.at), first: !r.prevAt, classesSincePrev: r.classesSincePrev,
      daysAfterClass: r.lastClassDay ? days(`${r.lastClassDay}T00:00:00Z`, `${r.localDay}T00:00:00Z`) : null };
  });
  const gaps = items.map((i) => i.gapDays).filter((g): g is number => g != null).sort((x, y) => x - y);
  const byHour = Array.from({ length: 24 }, () => 0);
  const offMin = tzOffsetMinutes(await storeTz(db, a.storeId));
  for (const i of items) byHour[new Date(Date.parse(i.at) + offMin * 60000).getUTCHours()]++;
  return c.json({
    items,
    summary: {
      count: items.length, students: new Set(items.map((i) => i.login)).size, points: items.reduce((n, i) => n + i.points, 0),
      firstTime: items.filter((i) => i.first).length,
      medianGap: gaps.length ? gaps[Math.floor(gaps.length / 2)] : null,
      sameDayAsClass: items.filter((i) => i.daysAfterClass === 0).length,
      avgClassesSincePrev: items.length ? Math.round(items.reduce((n, i) => n + i.classesSincePrev, 0) / items.length * 10) / 10 : null,
    },
    byHour,
  });
});

// ---------- 商城漏斗、搜索词、标签效果 ----------
analytics.get('/admin/analytics/shop', async (c) => {
  const a = c.get('actor'); const db = c.env.DB; const q = c.req.query();
  const from = q.from ?? new Date(Date.now() - 30 * 86400_000).toISOString(), to = q.to ?? new Date(Date.now() + 86400_000).toISOString();
  const W = 'store_id=? AND created_at >= ? AND created_at < ?'; const A = [a.storeId, from, to];
  const steps = await all<{ name: string; n: number }>(db, `SELECT name, COUNT(DISTINCT COALESCE(session_id, id)) AS n FROM events WHERE ${W} AND name IN ('shop_open','model_pick','base_step','confirm_view','redeem_submit') GROUP BY name`, ...A);
  const step = (n: string) => steps.find((s) => s.name === n)?.n ?? 0;
  const tasks = await one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM print_tasks WHERE store_id=? AND created_at >= ? AND created_at < ? AND ${LIVE}`, ...A);
  const models = await shopModelOutcomes(db, a.storeId, from, to);
  const searches = await all<any>(db, `SELECT lower(json_extract(props_json,'$.q')) AS q, COUNT(*) AS n, MIN(CAST(json_extract(props_json,'$.results') AS INTEGER)) AS minResults
    FROM events WHERE ${W} AND name='shop_search' AND json_extract(props_json,'$.q') <> '' GROUP BY 1 ORDER BY n DESC LIMIT 20`, ...A);
  const tags = await all<any>(db, `SELECT COALESCE(json_extract(p.props_json,'$.tag'),'none') AS tag, COUNT(*) AS picks,
      SUM(EXISTS (SELECT 1 FROM events s WHERE s.store_id=p.store_id AND s.session_id=p.session_id AND s.name='redeem_submit' AND s.model_id=p.model_id AND s.created_at>=? AND s.created_at<?)) AS redeemed,
      AVG(CAST(json_extract(p.props_json,'$.position') AS REAL)) AS avgPos
    FROM events p WHERE p.store_id=? AND p.created_at >= ? AND p.created_at < ? AND p.name='model_pick' GROUP BY 1`, from, to, ...A);
  const filters = await all<any>(db, `SELECT json_extract(props_json,'$.kind') AS kind, json_extract(props_json,'$.value') AS value, COUNT(*) AS n
    FROM events WHERE ${W} AND name='shop_filter' GROUP BY 1, 2 ORDER BY n DESC LIMIT 20`, ...A);
  const bases = await all<any>(db, `SELECT json_extract(props_json,'$.choice') AS choice, COUNT(*) AS n FROM events WHERE ${W} AND name='base_choice' GROUP BY 1`, ...A);
  const wishlist = await one<any>(db, `SELECT
    (SELECT COUNT(*) FROM student_wishlists w WHERE w.store_id=? AND w.created_at>=? AND w.created_at<?) AS selections,
    (SELECT COUNT(DISTINCT w.student_id) FROM student_wishlists w WHERE w.store_id=? AND w.created_at>=? AND w.created_at<?) AS students,
    (SELECT COUNT(*) FROM student_wishlists w WHERE w.store_id=? AND w.created_at>=? AND w.created_at<? AND EXISTS (
      SELECT 1 FROM print_tasks t WHERE t.store_id=w.store_id AND t.student_id=w.student_id AND t.handle_model_id=w.model_id
        AND t.created_at>=w.created_at AND t.created_at<? AND t.status NOT IN ('CANCELLED','REJECTED')
    )) AS redeemedAfterSelection,
    (SELECT COUNT(*) FROM student_wishlists w WHERE w.store_id=? AND w.status='ACTIVE') AS activeFavorites,
    (SELECT COUNT(*) FROM student_wishlists w WHERE w.store_id=? AND w.status='ACTIVE' AND w.is_goal=1) AS currentGoals`,
    a.storeId, from, to, a.storeId, from, to, a.storeId, from, to, to, a.storeId, a.storeId);
  return c.json({
    funnel: [
      { id: 'shop_open', label: '打开商城', n: step('shop_open') },
      { id: 'model_pick', label: '点了一个把手', n: step('model_pick') },
      { id: 'base_step', label: '到了选底座', n: step('base_step') },
      { id: 'confirm_view', label: '到了确认', n: step('confirm_view') },
      { id: 'redeem_submit', label: '兑换成功', n: step('redeem_submit') },
    ],
    tasks: tasks?.n ?? 0, models, searches, tags, filters, bases,
    wishlist: wishlist ?? { selections: 0, students: 0, redeemedAfterSelection: 0, activeFavorites: 0, currentGoals: 0 },
  });
});

// ---------- 导出 ----------
analytics.get('/admin/analytics/export', async (c) => {
  const a = c.get('actor'); const db = c.env.DB; const q = c.req.query(); const type = q.type ?? 'classes';
  if (!['classes', 'redemptions', 'events'].includes(type)) return c.json({ code: 'INVALID_EXPORT_TYPE', message: '不支持这种导出类型' }, 400);
  const { mod } = await tzMod(db, a.storeId);
  const from = q.from ?? '2000-01-01T00:00:00Z', to = q.to ?? new Date(Date.now() + 86400_000).toISOString();
  if (!Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to)) || Date.parse(from) >= Date.parse(to)) {
    return c.json({ code: 'INVALID_RANGE', message: '导出时间范围无效' }, 400);
  }
  let lines: string[]; let rowCount: number;
  if (type === 'classes') {
    const cap = await one<any>(db, `SELECT COUNT(*) AS n FROM (
      SELECT l.user_id, date(l.created_at, ?1) AS day, MIN(l.created_at) AS first_at
      FROM point_ledger l JOIN users u ON u.id=l.user_id
      WHERE u.store_id=?2 AND u.role='STUDENT' AND l.kind IN ('GRANT','DEDUCT')
        AND NOT EXISTS (SELECT 1 FROM point_ledger r WHERE r.reverses_id=l.id)
      GROUP BY l.user_id, date(l.created_at, ?1)
      HAVING first_at >= ?3 AND first_at < ?4 LIMIT ?5
    )`, mod, a.storeId, from, to, MAX_EXPORT_ROWS + 1);
    if ((cap?.n ?? 0) > MAX_EXPORT_ROWS) return c.json({ code: 'EXPORT_TOO_LARGE', message: '记录超过导出上限，请缩短时间范围后重试' }, 413);
    const rows = await all<any>(db, `WITH ${CLASS_DAYS} SELECT u.display_name, u.login, ${CLASS_NAMES} AS classes, g.day, g.first_at, g.last_at, g.prev_day, julianday(g.day)-julianday(g.prev_day) AS gap, g.net, g.teachers
      FROM gaps g JOIN users u ON u.id=g.sid WHERE g.first_at >= ?3 AND g.first_at < ?4 ORDER BY u.display_name, g.day LIMIT ?5`, mod, a.storeId, from, to, MAX_EXPORT_ROWS + 1);
    if (rows.length > MAX_EXPORT_ROWS) return c.json({ code: 'EXPORT_TOO_LARGE', message: '记录超过导出上限，请缩短时间范围后重试' }, 413);
    lines = ['学生,学号,班级,上课日期,第一次登分时间,最后一次登分时间,上一次上课日期,间隔天数,当天积分变化,登分老师', ...rows.map((r) => [r.display_name, r.login, r.classes, r.day, r.first_at, r.last_at, r.prev_day, r.gap, r.net, r.teachers].map(csvCell).join(','))];
    rowCount = rows.length;
  } else if (type === 'redemptions') {
    const rows = await all<any>(db, `WITH ordered AS (
        SELECT t.task_no, u.display_name, u.login, t.student_id, t.created_at,
          LAG(t.created_at) OVER (PARTITION BY t.student_id ORDER BY t.created_at) AS prev_at,
          t.points_total, t.status, t.snapshot_json, cb.display_name AS by_name
        FROM print_tasks t JOIN users u ON u.id=t.student_id AND u.store_id=t.store_id
        LEFT JOIN users cb ON cb.id=t.created_by AND cb.store_id=t.store_id
        WHERE t.store_id=? AND t.${LIVE}
      ) SELECT task_no, display_name, login, created_at, prev_at, points_total, status, snapshot_json, by_name
        FROM ordered WHERE created_at>=? AND created_at<? ORDER BY created_at LIMIT ?`, a.storeId, from, to, MAX_EXPORT_ROWS + 1);
    if (rows.length > MAX_EXPORT_ROWS) return c.json({ code: 'EXPORT_TOO_LARGE', message: '记录超过导出上限，请缩短时间范围后重试' }, 413);
    lines = ['任务号,学生,学号,兑换时间,上一次兑换时间,间隔天数,积分,状态,物品,经手人', ...rows.map((r) => { const s = JSON.parse(r.snapshot_json); return [r.task_no, r.display_name, r.login, r.created_at, r.prev_at, days(r.prev_at, r.created_at), r.points_total, r.status, `${s.handle.title}${s.base ? '+底座' : ''}`, r.by_name].map(csvCell).join(','); })];
    rowCount = lines.length - 1;
  } else {
    const rows = await all<any>(db, `SELECT e.created_at, e.schema_version, e.name, u.display_name, e.session_id, s.display_name AS student, m.title, e.props_json FROM events e LEFT JOIN users u ON u.id=e.user_id AND u.store_id=e.store_id LEFT JOIN users s ON s.id=e.student_id AND s.store_id=e.store_id LEFT JOIN models m ON m.id=e.model_id
      WHERE e.store_id=? AND e.created_at >= ? AND e.created_at < ? ORDER BY e.created_at LIMIT ?`, a.storeId, from, to, MAX_EXPORT_ROWS + 1);
    if (rows.length > MAX_EXPORT_ROWS) return c.json({ code: 'EXPORT_TOO_LARGE', message: '记录超过导出上限，请缩短时间范围后重试' }, 413);
    lines = ['时间,版本,事件,操作人,流程ID,学生,模型,参数', ...rows.map((r) => [r.created_at, r.schema_version, r.name, r.display_name, r.session_id, r.student, r.title, r.props_json].map(csvCell).join(','))];
    rowCount = rows.length;
  }
  await db.batch([auditStmt(db, a.id, 'data.export', 'analytics', type, { from, to, rowCount }, c.req.header('cf-connecting-ip'))]);
  return new Response('﻿' + lines.join('\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="taiyue-${type}.csv"` } });
});
