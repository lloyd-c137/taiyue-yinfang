import { QueryClient } from '@tanstack/react-query';
import i18n from '../i18n';
import { basePointsFor, buildDesign, CsvParseError, DEFAULT_RULE, DesignSaveReq, handlePointsFor, ModelPatchReq, onboardingStepsForOperation, OnboardingRole, parseCsvRows, PricingRule, PricingSaveReq, quote as priceQuote, SEAL_STYLES, TaskCreateReq, validateDesign } from '@taiyue/shared';

let apiActorRole: OnboardingRole | null = null;
export const setApiActorRole = (role: OnboardingRole | null) => { apiActorRole = role; };
export const inPracticeMode = () => typeof window !== 'undefined' && window.location.pathname.startsWith('/practice/');

export class ApiErr extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) { super(message); }
}

const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());

type PracticeRosterRow = { studentId: string; studentName: string; status: string };
const practiceSession = {
  id: 'practice-session', className: '练习班',
  startsAt: new Date(Date.now() - 20 * 60_000).toISOString(), endsAt: new Date(Date.now() + 40 * 60_000).toISOString(),
  status: 'IN_PROGRESS', roster: [
    { studentId: 'practice-student-1', studentName: '练习学员一', status: 'UNCONFIRMED' },
    { studentId: 'practice-student-2', studentName: '练习学员二', status: 'UNCONFIRMED' },
    { studentId: 'practice-student-3', studentName: '练习学员三', status: 'UNCONFIRMED' },
  ] as PracticeRosterRow[],
};
const practiceClassroomPoints = { granted: 0, dailyLimit: 100, balances: [42, 27, 5] };
const practiceStudent = { id: 'practice-student-1', name: '练习学员一', login: 'practice-student', classes: '练习班' };
const practiceAdmin = {
  enrollments: [] as { id: string; courseType: string; enrolledAt: string; status: string; note: string | null }[],
  packages: [] as { id: string; enrollmentId: string | null; name: string; purchasedCredits: number; giftedCredits: number; paidAmountCents: number | null; purchasedAt: string; validFrom: string; expiresAt: string | null; status: string; note: string | null; balance: number }[],
  ledger: [] as { id: string; packageId: string; kind: string; creditsDelta: number; reason: string | null; actorId: string; createdAt: string; reversesId: string | null }[],
};
type PracticeDirectoryUser = { id: string; login: string; name: string; role: 'STUDENT' | 'TEACHER'; status: 'ACTIVE' | 'DISABLED'; classIds: string[] };
const practiceDirectory = {
  classes: [] as { id: string; name: string }[],
  users: [] as PracticeDirectoryUser[],
};
type PracticeScheduleRule = { id: string; classId: string | null; studentId: string | null; className: string | null; studentName: string | null; weekday: number; startsLocal: string; durationMinutes: number; validFrom: string; validUntil: string | null; status: 'ACTIVE' | 'ENDED' };
type PracticeScheduledSession = { id: string; classId: string | null; className: string | null; studentId: string | null; studentName: string | null; source: 'MAKEUP' | 'EXTRA' | 'SCHEDULED'; startsAt: string; endsAt: string; rosterSize: number; status: 'SCHEDULED' | 'CANCELLED' };
const practiceSchedule = { rules: [] as PracticeScheduleRule[], sessions: [] as PracticeScheduledSession[], timezone: 'Asia/Singapore' };
type PracticeFollowupInsight = { id: string; studentId: string; student: string; type: 'CONSECUTIVE_ABSENCE'; issue: string; refs: string[]; facts: { latestAbsenceAt: string; previousAbsenceAt: string } };
type PracticeFollowup = { id: string; studentId: string; student: string; triggerType: 'CONSECUTIVE_ABSENCE'; issue: string; action: string; status: 'OPEN' | 'WAITING' | 'RESOLVED' | 'CLOSED'; result: string | null; nextFollowupAt: string | null; createdAt: string; assignee: string; triggerRefs: string[] };
const practiceFollowupStudent = { id: 'practice-followup-student', name: '练习学员一' };
const practiceFollowup = { insights: [] as PracticeFollowupInsight[], records: [] as PracticeFollowup[] };
const practiceProfileStudentId = 'practice-profile-student';
let practiceProfileDetails: { grade: string | null; guardianName: string | null; guardianPhone: string | null; detailsUpdatedAt: string | null } = { grade: '三年级', guardianName: '练习监护人', guardianPhone: null, detailsUpdatedAt: null };
const practiceProfileTeacherId = 'practice-profile-teacher';
const practicePickups = { items: [] as any[] };
const practiceCatalog = { items: [] as any[] };
const practiceRedemption = { students: [] as any[], models: [] as any[], fonts: [] as any[], designs: [] as any[], wishes: [] as any[], orders: [] as any[] };
let practicePricingRule: PricingRule = structuredClone(DEFAULT_RULE);
let practicePricingVersion = 1;
const practicePoints = {
  classId: 'practice-points-class', className: '登分练习班', granted: 0, dailyLimit: 100,
  students: [
    { id: 'practice-points-student-1', name: '练习学员一', login: 'practice-points-1', py: 'lxy', available: 42 },
    { id: 'practice-points-student-2', name: '练习学员二', login: 'practice-points-2', py: 'lxe', available: 27 },
    { id: 'practice-points-student-3', name: '练习学员三', login: 'practice-points-3', py: 'lxs', available: 5 },
  ],
  reasons: [
    { id: 'practice-reason-1', direction: 'ADD', label: '课堂表现好', defaultAmount: 10 },
    { id: 'practice-reason-2', direction: 'ADD', label: '书写进步', defaultAmount: 20 },
    { id: 'practice-reason-3', direction: 'ADD', label: '作业完成', defaultAmount: 5 },
    { id: 'practice-reason-4', direction: 'ADD', label: '作品获奖', defaultAmount: 50 },
    { id: 'practice-reason-5', direction: 'DEDUCT', label: '作业没写完', defaultAmount: 5 },
  ],
};
const practiceId = () => `practice-${crypto.randomUUID()}`;
const practiceTasks = { items: [] as { task: any; events: any[]; issues: any[]; pickup: null }[] };
export function resetPracticeTasks() {
  const now = Date.now();
  const makeTask = (id: string, friendly: string, status: string, progress: number) => ({
    id, taskNo: id === 'practice-task-queue' ? '练习订单-001' : '练习订单-002', status,
    friendly, friendlyLabel: ({ queue: '排队中', print: '正在做' } as Record<string, string>)[friendly],
    studentName: id === 'practice-task-queue' ? '练习学生林林' : '练习学生小悦', studentId: id === 'practice-task-queue' ? 'practice-task-student-1' : 'practice-task-student-2',
    handle: { title: id === 'practice-task-queue' ? '梅花练习把手' : '云纹练习把手', color: '#d94b45', coverKey: null },
    base: { name: '练习方章底座', text: id === 'practice-task-queue' ? '林' : '悦', style: 'square', shape: 'square', engraving: id === 'practice-task-queue' ? '林' : '悦', color: '#d94b45' },
    quantity: 1, pointsTotal: id === 'practice-task-queue' ? 28 : 36, captured: friendly === 'print', progress,
    remainingMin: friendly === 'print' ? 18 : null, proofKey: null, cancelRequested: false, createdAt: new Date(now - 20 * 60_000).toISOString(),
    queueAhead: friendly === 'queue' ? 1 : null, failureCode: null, reviewRequired: false,
  });
  const queue = makeTask('practice-task-queue', 'queue', 'QUEUED', 0);
  const printing = makeTask('practice-task-print', 'print', 'PRINTING', 62);
  practiceTasks.items = [
    { task: queue, events: [{ fromStatus: 'PENDING', toStatus: 'QUEUED', note: '练习订单已确认，等平台开始做。', actorName: '系统', createdAt: new Date(now - 20 * 60_000).toISOString() }], issues: [], pickup: null },
    { task: printing, events: [{ fromStatus: 'QUEUED', toStatus: 'PRINTING', note: '练习作品开始做了。', actorName: '练习管理员', createdAt: new Date(now - 8 * 60_000).toISOString() }], issues: [], pickup: null },
  ];
}
export function resetPracticeDirectory() {
  practiceDirectory.classes = [];
  practiceDirectory.users = [];
}
export function resetPracticeSchedule() {
  resetPracticeDirectory();
  practiceDirectory.classes = [{ id: 'practice-schedule-class', name: '排课练习班' }];
  practiceDirectory.users = [
    { id: practiceStudent.id, login: practiceStudent.login, name: practiceStudent.name, role: 'STUDENT', status: 'ACTIVE', classIds: ['practice-schedule-class'] },
    { id: 'practice-schedule-student-2', login: 'practice-student-2', name: '练习学员二', role: 'STUDENT', status: 'ACTIVE', classIds: ['practice-schedule-class'] },
    { id: 'practice-schedule-teacher', login: 'practice-teacher', name: '练习老师', role: 'TEACHER', status: 'ACTIVE', classIds: ['practice-schedule-class'] },
  ];
  practiceSchedule.rules = [];
  practiceSchedule.sessions = [];
}
export function resetPracticePoints() {
  practicePoints.granted = 0;
  practicePoints.students[0].available = 42;
  practicePoints.students[1].available = 27;
  practicePoints.students[2].available = 5;
}
export function resetPracticeFollowups() {
  const now = Date.now();
  practiceFollowup.insights = [{
    id: 'practice-absence-insight', studentId: practiceFollowupStudent.id, student: practiceFollowupStudent.name,
    type: 'CONSECUTIVE_ABSENCE', issue: '最近连续两节已完成课程记录为缺课', refs: ['practice-session-1', 'practice-session-2'],
    facts: { latestAbsenceAt: new Date(now - 7 * 86400_000).toISOString(), previousAbsenceAt: new Date(now - 14 * 86400_000).toISOString() },
  }];
  practiceFollowup.records = [];
}
export function resetPracticeStudentProfile() {
  practiceProfileDetails = { grade: '三年级', guardianName: '练习监护人', guardianPhone: null, detailsUpdatedAt: null };
}
export function resetPracticeTeacherProfile() {
  resetPracticeDirectory();
  practiceDirectory.classes = [{ id: 'practice-profile-class-current', name: '练习篆刻班' }];
  practiceDirectory.users = [{ id: practiceProfileTeacherId, login: 'practice-teacher-001', name: '练习老师 · 王老师', role: 'TEACHER', status: 'ACTIVE', classIds: ['practice-profile-class-current'] }];
}
export function resetPracticePickup() {
  practicePickups.items = [
    { id: 'practice-pickup-1', studentId: 'practice-pickup-student-1', studentName: '练习学员一', studentLogin: 'practice-student-1', studentClasses: '练习班', handle: { title: '练习山水章', color: '#d6a66b', coverKey: null }, base: null, quantity: 1, finishedAt: new Date(Date.now() - 2 * 3600_000).toISOString(), proofKey: null },
    { id: 'practice-pickup-2', studentId: 'practice-pickup-student-2', studentName: '练习学员二', studentLogin: 'practice-student-2', studentClasses: '练习班', handle: { title: '练习姓名章', color: '#8bb6cd', coverKey: null }, base: null, quantity: 1, finishedAt: new Date(Date.now() - 5 * 3600_000).toISOString(), proofKey: null },
  ];
}
export function resetPracticePricing() {
  practicePricingRule = structuredClone(DEFAULT_RULE);
  practicePricingVersion = 1;
  practiceCatalog.items = [
    { id: 'practice-model-listed-1', title: '练习山水章', category: '动物', coverKey: null, price: 30, estGrams: 10, estSeconds: 1800, status: 'LISTED', gradeBand: 'BOTH', sourceUrl: null, sourceAuthor: '虚构作者', sourceRating: null, sourceRank: null, licenseNote: '仅练习示例', invalidReason: null, customPrice: false, points: null, autoList: false, popular30: 0, classmates: 0, mine: 0, hotRank: null },
    { id: 'practice-model-listed-2', title: '练习姓名章', category: '动物', coverKey: null, price: 40, estGrams: 16, estSeconds: 2400, status: 'LISTED', gradeBand: 'LOW', sourceUrl: null, sourceAuthor: '虚构作者', sourceRating: null, sourceRank: null, licenseNote: '仅练习示例', invalidReason: null, customPrice: true, points: 40, autoList: false, popular30: 0, classmates: 0, mine: 0, hotRank: null },
    { id: 'practice-model-ready', title: '待上架练习模型', category: '动物', coverKey: null, price: 30, estGrams: 10, estSeconds: 1800, status: 'READY', gradeBand: 'BOTH', sourceUrl: null, sourceAuthor: '虚构作者', sourceRating: null, sourceRank: null, licenseNote: '仅练习示例', invalidReason: null, customPrice: false, points: null, autoList: false, popular30: 0, classmates: 0, mine: 0, hotRank: null },
  ];
}
export function resetPracticeRedemption() {
  practiceRedemption.students = [
    { id: 'practice-redeem-student-1', name: '练习学员 · 林小悦', login: 'practice-redeem-1', py: 'lxy', available: 80, classes: '兑换练习班' },
    { id: 'practice-redeem-student-2', name: '练习学员 · 陈星', login: 'practice-redeem-2', py: 'cx', available: 24, classes: '兑换练习班' },
  ];
  practiceRedemption.models = [
    { id: 'practice-redeem-model-1', title: '练习山水章', category: '动物', coverKey: null, estGrams: 10, estSeconds: 1800, status: 'LISTED', gradeBand: 'BOTH', sourceUrl: null, sourceAuthor: '虚构作者', sourceRating: null, sourceRank: 1, licenseNote: '仅供练习', invalidReason: null, customPrice: false, points: null, autoList: false, popular30: 0, classmates: 0, mine: 0, hotRank: null },
    { id: 'practice-redeem-model-2', title: '练习星球章', category: '交通和太空', coverKey: null, estGrams: 16, estSeconds: 2400, status: 'LISTED', gradeBand: 'BOTH', sourceUrl: null, sourceAuthor: '虚构作者', sourceRating: null, sourceRank: 2, licenseNote: '仅供练习', invalidReason: null, customPrice: true, points: 46, autoList: false, popular30: 0, classmates: 0, mine: 0, hotRank: null },
  ].map((model) => ({ ...model, price: handlePointsFor(DEFAULT_RULE, model.estGrams, 'PLA', model.points) }));
  practiceRedemption.fonts = [
    { id: 'practice-font-seal', name: '练习篆体', styleTag: '篆' },
    { id: 'practice-font-kai', name: '练习楷体', styleTag: '楷' },
    { id: 'practice-font-li', name: '练习隶书', styleTag: '隶' },
    { id: 'practice-font-song', name: '练习宋体', styleTag: '宋' },
  ];
  practiceRedemption.designs = [{ id: 'practice-redeem-design-1', studentId: practiceRedemption.students[0].id, name: '小悦', design: buildDesign('小悦', SEAL_STYLES[1], 'practice-font-kai'), updatedAt: new Date().toISOString() }];
  practiceRedemption.wishes = [{ id: 'practice-redeem-wish-1', studentId: practiceRedemption.students[0].id, modelId: 'practice-redeem-model-2', isGoal: true }];
  practiceRedemption.orders = [];
}
function practicePricingExamples(rule: PricingRule) {
  const models = practiceCatalog.items.filter((model) => model.status === 'LISTED').map((model) => ({ title: model.title, est_grams: model.estGrams, points: model.points }));
  return {
    handles: models.map((model) => ({ title: model.title, grams: model.est_grams, points: handlePointsFor(rule, model.est_grams, 'PLA', model.points), custom: model.points != null })),
    bases: [{ label: '3 厘米方章底座', widthMm: 32 }, { label: '5 厘米方章底座', widthMm: 50 }].map((base) => ({ label: base.label, points: basePointsFor(rule, { widthMm: base.widthMm, heightMm: base.widthMm, baseMm: 5, reliefMm: 1.5 }) })),
  };
}
export function resetPracticeClassroom() {
  practiceSession.status = 'IN_PROGRESS';
  for (const row of practiceSession.roster) row.status = 'UNCONFIRMED';
  practiceClassroomPoints.granted = 0;
  practiceClassroomPoints.balances = [42, 27, 5];
}

async function practiceApi(path: string, method: string, body?: unknown) {
  const route = path.split('?')[0];
  const pointsPractice = typeof window !== 'undefined' && window.location.pathname === '/practice/teacher/points';
  const classroomPractice = typeof window !== 'undefined' && window.location.pathname === '/practice/teacher/classroom';
  const followupsPractice = typeof window !== 'undefined' && window.location.pathname === '/practice/admin/followups';
  const pickupPractice = typeof window !== 'undefined' && ['/practice/admin/delivery', '/practice/teacher/handout'].includes(window.location.pathname);
  const pricingPractice = typeof window !== 'undefined' && window.location.pathname === '/practice/admin/catalog';
  const redemptionPractice = typeof window !== 'undefined' && window.location.pathname === '/practice/teacher/redemption';
  const tasksPractice = typeof window !== 'undefined' && window.location.pathname.startsWith('/practice/teacher/tasks');
  const attendance = path.match(/^\/teacher\/sessions\/([^/]+)\/attendance$/);
  const practiceTask = route.match(/^\/tasks\/([^/]+)$/);
  const practiceTaskCancel = route.match(/^\/tasks\/([^/]+)\/cancel$/);
  const practiceTaskIssue = route.match(/^\/tasks\/([^/]+)\/issues$/);
  const practiceProfile = route.match(/^\/admin\/courses\/students\/([^/]+)$/);
  const practiceAccount = route.match(/^\/admin\/accounts\/([^/]+)$/);
  const packageEntry = route.match(/^\/admin\/courses\/packages\/([^/]+)\/entries$/);
  const packageStatus = route.match(/^\/admin\/courses\/packages\/([^/]+)\/status$/);
  const scheduleGenerate = route.match(/^\/admin\/schedule-rules\/([^/]+)\/generate$/);
  const scheduleStop = route.match(/^\/admin\/schedule-rules\/([^/]+)\/stop$/);
  const sessionCancel = route.match(/^\/admin\/sessions\/([^/]+)\/cancel$/);
  const practiceFollowupRecord = route.match(/^\/admin\/followups\/([^/]+)$/);
  const practiceProfileTimeline = route.match(/^\/admin\/profiles\/students\/([^/]+)\/timeline$/);
  const practiceDynamicProfile = route.match(/^\/admin\/profiles\/students\/([^/]+)$/);
  const practiceProfileDetailsRoute = route.match(/^\/admin\/profiles\/students\/([^/]+)\/details$/);
  if (tasksPractice && method === 'GET' && route === '/tasks') {
    const q = (new URLSearchParams(path.split('?')[1] ?? '').get('q') ?? '').trim().toLowerCase();
    return { items: practiceTasks.items.map(({ task }) => task).filter((task) => !q || `${task.taskNo} ${task.studentName} ${task.handle.title}`.toLowerCase().includes(q)).map((task) => structuredClone({ ...task, studentName: task.studentName })) };
  }
  if (tasksPractice && method === 'GET' && practiceTask) {
    const item = practiceTasks.items.find(({ task }) => task.id === practiceTask[1]);
    if (!item) throw new ApiErr(404, 'NOT_FOUND', '练习订单不存在。');
    return structuredClone(item);
  }
  if (tasksPractice && method === 'POST' && practiceTaskIssue) {
    const item = practiceTasks.items.find(({ task }) => task.id === practiceTaskIssue[1]);
    const input = body as { type?: string; description?: string } | undefined;
    if (!item) throw new ApiErr(404, 'NOT_FOUND', '练习订单不存在。');
    if (!['BAD_PRINT', 'BROKEN', 'WRONG_TEXT', 'OTHER'].includes(input?.type ?? '') || (input?.description?.length ?? 0) > 200) throw new ApiErr(400, 'PRACTICE_INVALID', '请选择问题类型，说明不超过 200 个字。');
    const createdAt = new Date().toISOString(), label: Record<string, string> = { BAD_PRINT: '做得效果不好', BROKEN: '作品损坏', WRONG_TEXT: '文字不对', OTHER: '其他问题' };
    item.issues.unshift({ id: practiceId(), type: input!.type, description: input?.description ?? null, status: 'OPEN', reporter: '练习老师', createdAt });
    item.events.unshift({ fromStatus: item.task.status, toStatus: item.task.status, note: `练习老师反馈：${label[input!.type!]}${input?.description ? `，${input.description}` : ''}`, actorName: '练习老师', createdAt });
    return { id: item.issues[0].id, practiceOnly: true };
  }
  if (tasksPractice && method === 'POST' && practiceTaskCancel) {
    const item = practiceTasks.items.find(({ task }) => task.id === practiceTaskCancel[1]);
    if (!item) throw new ApiErr(404, 'NOT_FOUND', '练习订单不存在。');
    if (item.task.friendly === 'print' && !item.task.cancelRequested) {
      item.task.cancelRequested = true;
      item.events.unshift({ fromStatus: item.task.status, toStatus: item.task.status, note: '练习老师已申请取消，等待管理员处理。', actorName: '练习老师', createdAt: new Date().toISOString() });
      return { requested: true, practiceOnly: true };
    }
    if (['wait', 'queue'].includes(item.task.friendly)) {
      item.task.status = 'CANCELLED'; item.task.friendly = 'cancelled'; item.task.friendlyLabel = '已取消';
      item.events.unshift({ fromStatus: 'QUEUED', toStatus: 'CANCELLED', note: '练习订单已取消。', actorName: '练习老师', createdAt: new Date().toISOString() });
      return { cancelled: true, practiceOnly: true };
    }
    throw new ApiErr(409, 'PRACTICE_INVALID', '这个练习订单当前不能申请取消。');
  }
  if (classroomPractice && method === 'GET' && route === '/reason-templates') return { items: structuredClone(practicePoints.reasons.filter((item) => item.direction === 'ADD')) };
  if (classroomPractice && method === 'GET' && route === '/points/quota') return { granted: practiceClassroomPoints.granted, limit: practiceClassroomPoints.dailyLimit };
  if (classroomPractice && method === 'POST' && route === '/points/grants') {
    const input = body as { studentIds?: string[]; direction?: string; amount?: number; reason?: string } | undefined;
    const ids = [...new Set(input?.studentIds ?? [])], attending = practiceSession.roster.filter((row) => ['PRESENT', 'MAKEUP'].includes(row.status));
    const selected = ids.map((studentId) => attending.find((row) => row.studentId === studentId));
    const reason = practicePoints.reasons.find((item) => item.direction === 'ADD' && item.label === input?.reason);
    if (practiceSession.status !== 'COMPLETED' || !ids.length || ids.length !== (input?.studentIds?.length ?? 0) || selected.some((row) => !row) || input?.direction !== 'ADD' || !Number.isInteger(input?.amount) || input!.amount! < 1 || input!.amount! > 50 || !reason) throw new ApiErr(400, 'PRACTICE_INVALID', '只能给已结束课堂中的到课学员发放有效积分。');
    if (practiceClassroomPoints.granted + input!.amount! * ids.length > practiceClassroomPoints.dailyLimit) throw new ApiErr(422, 'PRACTICE_QUOTA', '练习额度不足，请减少人数或分值。');
    practiceClassroomPoints.granted += input!.amount! * ids.length;
    const results = selected.map((row) => {
      const index = practiceSession.roster.findIndex((item) => item.studentId === row!.studentId);
      practiceClassroomPoints.balances[index] += input!.amount!;
      return { studentId: row!.studentId, name: row!.studentName, available: practiceClassroomPoints.balances[index] };
    });
    return { batchId: practiceId(), total: input!.amount! * ids.length, results, practiceOnly: true };
  }
  if (redemptionPractice && method === 'GET' && route === '/classes') return { items: [{ id: 'practice-redeem-class', name: '兑换练习班', students: practiceRedemption.students.length }] };
  if (redemptionPractice && method === 'GET' && route === '/students') {
    const params = new URLSearchParams(path.split('?')[1] ?? ''), q = (params.get('q') ?? '').trim().toLowerCase(), classId = params.get('classId');
    const items = classId && classId !== 'practice-redeem-class' ? [] : practiceRedemption.students.filter((student) => !q || `${student.name} ${student.login} ${student.py}`.toLowerCase().includes(q));
    return { items: structuredClone(items) };
  }
  if (redemptionPractice && method === 'GET' && route === '/models') return { items: structuredClone(practiceRedemption.models.filter((model) => model.status === 'LISTED')) };
  if (redemptionPractice && method === 'GET' && route === '/fonts') return { items: structuredClone(practiceRedemption.fonts) };
  if (redemptionPractice && method === 'GET' && route === '/designs') {
    const studentId = new URLSearchParams(path.split('?')[1] ?? '').get('studentId');
    if (!studentId || !practiceRedemption.students.some((student) => student.id === studentId)) throw new ApiErr(400, 'PRACTICE_INVALID', '请选择练习学生。');
    return { items: structuredClone(practiceRedemption.designs.filter((design) => design.studentId === studentId)) };
  }
  if (redemptionPractice && method === 'POST' && route === '/designs') {
    const parsed = DesignSaveReq.safeParse(body);
    if (!parsed.success || !practiceRedemption.students.some((student) => student.id === parsed.data?.studentId)) throw new ApiErr(400, 'PRACTICE_INVALID', '请检查练习学生和印章设计。');
    const designError = validateDesign(parsed.data.design);
    if (designError) throw new ApiErr(422, 'PRACTICE_INVALID', designError);
    if (parsed.data.design.layers.some((layer) => !practiceRedemption.fonts.some((font) => font.id === layer.font_id))) throw new ApiErr(422, 'PRACTICE_INVALID', '练习字体不可用，请重新选择样式。');
    const design = { id: practiceId(), studentId: parsed.data.studentId, name: parsed.data.name, design: parsed.data.design, updatedAt: new Date().toISOString() };
    practiceRedemption.designs.unshift(design);
    return { id: design.id, practiceOnly: true };
  }
  const practiceDesignDelete = redemptionPractice && route.match(/^\/designs\/([^/]+)$/);
  if (practiceDesignDelete && method === 'DELETE') {
    practiceRedemption.designs = practiceRedemption.designs.filter((design) => design.id !== practiceDesignDelete[1]);
    return { ok: true, practiceOnly: true };
  }
  if (redemptionPractice && method === 'GET' && route === '/wishlist') {
    const studentId = new URLSearchParams(path.split('?')[1] ?? '').get('studentId'), student = practiceRedemption.students.find((item) => item.id === studentId);
    if (!student) throw new ApiErr(400, 'PRACTICE_INVALID', '请选择练习学生。');
    return { studentId, available: student.available, items: practiceRedemption.wishes.filter((wish) => wish.studentId === studentId).map((wish) => {
      const model = practiceRedemption.models.find((item) => item.id === wish.modelId)!;
      return { id: wish.id, modelId: model.id, title: model.title, price: model.price, gap: Math.max(0, model.price - student.available), isGoal: wish.isGoal };
    }) };
  }
  if (redemptionPractice && method === 'POST' && route === '/wishlist') {
    const input = body as { studentId?: string; modelId?: string } | undefined, student = practiceRedemption.students.find((item) => item.id === input?.studentId), model = practiceRedemption.models.find((item) => item.id === input?.modelId && item.status === 'LISTED');
    if (!student || !model) throw new ApiErr(400, 'MODEL_UNAVAILABLE', '这个练习作品当前不能收藏。');
    const existing = practiceRedemption.wishes.find((wish) => wish.studentId === student.id && wish.modelId === model.id);
    if (existing) return { id: existing.id, duplicate: true, practiceOnly: true };
    const wish = { id: practiceId(), studentId: student.id, modelId: model.id, isGoal: false };
    practiceRedemption.wishes.push(wish);
    return { id: wish.id, duplicate: false, practiceOnly: true };
  }
  const practiceGoalClear = redemptionPractice && route.match(/^\/wishlist\/goal\/([^/]+)$/);
  if (practiceGoalClear && method === 'DELETE') {
    for (const wish of practiceRedemption.wishes) if (wish.studentId === practiceGoalClear[1]) wish.isGoal = false;
    return { ok: true, changed: true, practiceOnly: true };
  }
  const practiceWishGoal = redemptionPractice && route.match(/^\/wishlist\/([^/]+)\/goal$/);
  if (practiceWishGoal && method === 'POST') {
    const goal = practiceRedemption.wishes.find((wish) => wish.id === practiceWishGoal[1]);
    if (!goal) throw new ApiErr(400, 'WISHLIST_NOT_FOUND', '先把练习作品加入心愿。');
    for (const wish of practiceRedemption.wishes) if (wish.studentId === goal.studentId) wish.isGoal = wish.id === goal.id;
    return { id: goal.id, changed: true, practiceOnly: true };
  }
  const practiceWishDelete = redemptionPractice && route.match(/^\/wishlist\/([^/]+)$/);
  if (practiceWishDelete && method === 'DELETE') {
    practiceRedemption.wishes = practiceRedemption.wishes.filter((wish) => wish.id !== practiceWishDelete[1]);
    return { ok: true, practiceOnly: true };
  }
  if (redemptionPractice && method === 'POST' && route === '/quotes') {
    const input = body as { studentId?: string; handleModelId?: string; baseDesignId?: string | null; quantity?: number } | undefined;
    const student = practiceRedemption.students.find((item) => item.id === input?.studentId), model = practiceRedemption.models.find((item) => item.id === input?.handleModelId && item.status === 'LISTED');
    const design = input?.baseDesignId ? practiceRedemption.designs.find((item) => item.id === input.baseDesignId && item.studentId === input.studentId) : null;
    if (!student || !model || (input?.baseDesignId && !design)) throw new ApiErr(400, 'PRACTICE_INVALID', '请重新选择练习学生、把手或底座。');
    const quantity = Math.max(1, Math.min(8, Math.round(Number(input?.quantity) || 1)));
    const basePoints = design ? basePointsFor(DEFAULT_RULE, { widthMm: design.design.width, heightMm: design.design.height, baseMm: design.design.base, reliefMm: design.design.relief }) : null;
    const total = priceQuote(model.price, basePoints, quantity);
    return { ...total, available: student.available, after: student.available - total.total, enough: student.available >= total.total, practiceOnly: true };
  }
  if (redemptionPractice && method === 'POST' && route === '/tasks') {
    const parsed = TaskCreateReq.safeParse(body);
    if (!parsed.success) throw new ApiErr(400, 'PRACTICE_INVALID', '请检查练习兑换信息。');
    const input = parsed.data, student = practiceRedemption.students.find((item) => item.id === input.studentId), model = practiceRedemption.models.find((item) => item.id === input.handleModelId && item.status === 'LISTED');
    const design = input.baseDesignId ? practiceRedemption.designs.find((item) => item.id === input.baseDesignId && item.studentId === input.studentId) : null;
    if (!student || !model || (input.baseDesignId && !design)) throw new ApiErr(400, 'PRACTICE_INVALID', '请重新选择练习学生、把手或底座。');
    const basePoints = design ? basePointsFor(DEFAULT_RULE, { widthMm: design.design.width, heightMm: design.design.height, baseMm: design.design.base, reliefMm: design.design.relief }) : null;
    const total = priceQuote(model.price, basePoints, input.quantity).total;
    if (input.expectedTotal !== total) throw new ApiErr(409, 'PRICE_CHANGED', `价格刚刚变了，现在需要 ${total} 分。`);
    if (student.available < total) throw new ApiErr(409, 'INSUFFICIENT_POINTS', `练习积分不够，需要 ${total} 分。`);
    student.available -= total;
    const order = { id: practiceId(), studentId: student.id, modelId: model.id, designId: input.baseDesignId ?? null, total, quantity: input.quantity, createdAt: new Date().toISOString() };
    practiceRedemption.orders.unshift(order);
    return { id: order.id, status: 'QUEUED', total, practiceOnly: true };
  }
  if (method === 'GET' && practiceDynamicProfile?.[1] === practiceProfileStudentId) {
    const now = Date.now(), at = (daysAgo: number) => new Date(now - daysAgo * 86400_000).toISOString();
    return structuredClone({
      student: { id: practiceProfileStudentId, login: 'practice-profile-001', name: '练习学员 · 林小悦', status: 'ACTIVE', createdAt: at(90), updatedAt: at(7), ...practiceProfileDetails },
      classes: [{ id: 'practice-profile-class', name: '练习书法班', role: 'STUDENT' }],
      memberships: [{ classId: 'practice-profile-class', className: '练习书法班', role: 'STUDENT', fromAt: at(90), untilAt: null, source: 'V2' }],
      enrollments: [{ id: 'practice-profile-enrollment', courseType: '书法基础', enrolledAt: at(90), status: 'ACTIVE', note: '仅供操作练习' }],
      packages: [{ id: 'practice-profile-package', name: '练习课包', purchasedCredits: 4, giftedCredits: 0, paidAmountCents: 48000, purchasedAt: at(90), validFrom: at(90), expiresAt: null, status: 'ACTIVE', balance: 3 }],
      creditLedger: [
        { id: 'practice-profile-credit-purchase', packageId: 'practice-profile-package', packageName: '练习课包', kind: 'PURCHASE', creditsDelta: 4, amountCents: 48000, reason: '练习样例', referenceType: 'ENROLLMENT', referenceId: 'practice-profile-enrollment', at: at(90), actor: '练习管理员' },
        { id: 'practice-profile-credit-consume', packageId: 'practice-profile-package', packageName: '练习课包', kind: 'CONSUME', creditsDelta: -1, amountCents: null, reason: null, referenceType: 'LESSON', referenceId: 'practice-profile-session-1', at: at(7), actor: '练习老师' },
      ],
      attendance: [
        { sessionId: 'practice-profile-session-1', startsAt: at(7), endsAt: at(7), sessionStatus: 'COMPLETED', source: 'SCHEDULED', status: 'PRESENT', classId: 'practice-profile-class', studentName: '练习学员 · 林小悦', attendanceNote: null, className: '练习书法班' },
        { sessionId: 'practice-profile-session-2', startsAt: at(14), endsAt: at(14), sessionStatus: 'COMPLETED', source: 'SCHEDULED', status: 'ABSENT', classId: 'practice-profile-class', studentName: '练习学员 · 林小悦', attendanceNote: null, className: '练习书法班' },
      ],
      attendanceSummary: { totalRecorded: 2, present: 1, makeup: 0, excused: 0, absent: 1, last7Days: 1, last30Days: 2, last90Days: 2, nextSession: null, lastSession: null },
      points: { balance: 42, held: 0, available: 42, ledger: [] }, orders: [], wishlist: [],
    });
  }
  if (method === 'GET' && practiceProfileTimeline?.[1] === practiceProfileStudentId) {
    const now = Date.now(), at = (daysAgo: number) => new Date(now - daysAgo * 86400_000).toISOString();
    const items = [
      { type: 'ATTENDANCE', referenceId: 'practice-profile-session-1', at: at(7), label: '课堂到课', detail: '练习书法班 · 正常到课' },
      { type: 'COURSE_CREDIT', referenceId: 'practice-profile-credit-consume', at: at(7), label: '课包消耗', detail: '练习课包 · -1 节' },
      { type: 'POINTS', referenceId: 'practice-profile-points-1', at: at(8), label: '获得积分', detail: '课堂练习 · +7 分' },
      { type: 'ATTENDANCE', referenceId: 'practice-profile-session-2', at: at(14), label: '课堂缺课', detail: '练习书法班 · 已记录缺课' },
      { type: 'ENROLLMENT', referenceId: 'practice-profile-enrollment', at: at(90), label: '报名记录', detail: '书法基础 · 仅供操作练习' },
    ];
    const params = new URLSearchParams(path.split('?')[1] ?? ''), limit = Math.min(100, Math.max(1, Number(params.get('limit')) || 50)), offset = Math.max(0, Number(params.get('offset')) || 0);
    return { items: items.slice(offset, offset + limit), total: items.length, limit, offset, hasPrevious: offset > 0, hasMore: offset + limit < items.length };
  }
  if (method === 'GET' && route === `/admin/profiles/teachers/${practiceProfileTeacherId}`) {
    const at = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400_000).toISOString();
    return structuredClone({
      teacher: { id: practiceProfileTeacherId, login: 'practice-teacher-001', name: '练习老师 · 王老师', status: 'ACTIVE', createdAt: at(180), lastLoginAt: at(1) },
      classes: [{ id: 'practice-profile-class-current', name: '练习篆刻班' }],
      history: [
        { classId: 'practice-profile-class-current', className: '练习篆刻班', fromAt: at(60), untilAt: null, source: 'V2' },
        { classId: 'practice-profile-class-history', className: '练习书法启蒙班', fromAt: at(180), untilAt: at(65), source: 'V2' },
      ],
      teachingActions: [
        { sessionId: 'practice-profile-teaching-1', lessonAt: at(3), className: '练习篆刻班', studentsChanged: 4 },
        { sessionId: 'practice-profile-teaching-2', lessonAt: at(10), className: '练习篆刻班', studentsChanged: 3 },
      ],
      attendanceActions: [],
      points: [{ id: 'practice-profile-point-1', reason: '课堂鼓励', amount: 10, at: at(3) }],
      helpedOrders: [{ id: 'practice-profile-order-1', role: '协助兑换', item: '练习姓名章', status: '已交付', at: at(8) }],
    });
  }
  if (pickupPractice && method === 'GET' && route === '/tasks') return { items: structuredClone(practicePickups.items) };
  if (pickupPractice && method === 'POST' && route === '/pickups/confirm') {
    const taskIds = (body as { taskIds?: string[] } | undefined)?.taskIds;
    if (!Array.isArray(taskIds) || !taskIds.length || taskIds.length > 50 || new Set(taskIds).size !== taskIds.length || taskIds.some((id) => typeof id !== 'string' || !practicePickups.items.some((task) => task.id === id))) throw new ApiErr(400, 'PRACTICE_INVALID', '请重新选择练习成品。');
    const ids = taskIds;
    practicePickups.items = practicePickups.items.filter((task) => !ids.includes(task.id));
    return { done: ids, practiceOnly: true };
  }
  if (pricingPractice && method === 'GET' && route === '/pricing') {
    return { version: practicePricingVersion, rule: structuredClone(practicePricingRule), examples: practicePricingExamples(practicePricingRule) };
  }
  if (pricingPractice && method === 'GET' && route === '/models') return { items: structuredClone(practiceCatalog.items) };
  const practiceModelAction = pricingPractice && route.match(/^\/admin\/models\/([^/]+)\/(list|unlist)$/);
  const practiceModelEdit = pricingPractice && route.match(/^\/admin\/models\/([^/]+)$/);
  if (practiceModelAction && method === 'POST') {
    const model = practiceCatalog.items.find((item) => item.id === practiceModelAction[1]);
    const next = practiceModelAction[2] === 'list' ? 'LISTED' : 'UNLISTED';
    if (!model || (next === 'LISTED' && !['READY', 'UNLISTED'].includes(model.status)) || (next === 'UNLISTED' && model.status !== 'LISTED')) throw new ApiErr(400, 'PRACTICE_INVALID', '练习模型状态无法这样调整。');
    model.status = next;
    return { status: next, practiceOnly: true };
  }
  if (practiceModelEdit && method === 'PATCH') {
    const parsed = ModelPatchReq.safeParse(body), model = practiceCatalog.items.find((item) => item.id === practiceModelEdit[1]);
    if (!parsed.success || !model) throw new ApiErr(400, 'PRACTICE_INVALID', '请检查练习模型信息。');
    Object.assign(model, parsed.data);
    if (parsed.data.points !== undefined) { model.points = parsed.data.points; model.customPrice = parsed.data.points != null; }
    model.price = handlePointsFor(practicePricingRule, model.estGrams ?? 10, 'PLA', model.points);
    return { model: structuredClone(model), practiceOnly: true };
  }
  if (pricingPractice && method === 'POST' && route === '/admin/pricing/preview') {
    const parsed = PricingSaveReq.safeParse(body);
    if (!parsed.success) throw new ApiErr(400, 'PRACTICE_INVALID', '价格规则不正确。');
    const next = parsed.data;
    return { before: practicePricingExamples(practicePricingRule), after: practicePricingExamples(next), practiceOnly: true };
  }
  if (pricingPractice && method === 'PUT' && route === '/admin/pricing') {
    const parsed = PricingSaveReq.safeParse(body);
    if (!parsed.success) throw new ApiErr(400, 'PRACTICE_INVALID', '价格规则不正确。');
    practicePricingRule = structuredClone(parsed.data);
    practicePricingVersion += 1;
    return { version: practicePricingVersion, practiceOnly: true };
  }
  if (method === 'PATCH' && practiceProfileDetailsRoute?.[1] === practiceProfileStudentId) {
    const input = body as { grade?: string | null; guardianName?: string | null; guardianPhone?: string | null; reason?: string };
    if (!input || !['信息核对', '年级更新', '联系信息更正', '隐私删除', '其他'].includes(input.reason ?? '') || ['grade', 'guardianName', 'guardianPhone'].some((key) => typeof input[key as keyof typeof input] === 'string' && (input[key as keyof typeof input] as string).length > (key === 'grade' ? 20 : key === 'guardianName' ? 60 : 40))) throw new ApiErr(400, 'PRACTICE_INVALID', '请检查练习资料和修改原因。');
    if (input.grade !== undefined) practiceProfileDetails.grade = input.grade?.trim() || null;
    if (input.guardianName !== undefined) practiceProfileDetails.guardianName = input.guardianName?.trim() || null;
    if (input.guardianPhone !== undefined) practiceProfileDetails.guardianPhone = input.guardianPhone?.trim() || null;
    practiceProfileDetails.detailsUpdatedAt = new Date().toISOString();
    return { ok: true, updatedAt: practiceProfileDetails.detailsUpdatedAt, practiceOnly: true };
  }
  if (followupsPractice && method === 'GET' && route === '/admin/followups/insights') return { generatedAt: new Date().toISOString(), items: structuredClone(practiceFollowup.insights) };
  if (followupsPractice && method === 'GET' && route === '/admin/followups/metrics') return {
    total: practiceFollowup.records.length,
    open: practiceFollowup.records.filter((item) => item.status === 'OPEN' || item.status === 'WAITING').length,
    resolved: practiceFollowup.records.filter((item) => item.status === 'RESOLVED').length,
    closed: practiceFollowup.records.filter((item) => item.status === 'CLOSED').length,
    absenceFollowupsWithFullWindow: 0, resumedWithin30Days: 0,
    evidence: '练习记录不会进入正式经营数据；此练习不模拟后续到课结果。',
  };
  if (followupsPractice && method === 'GET' && route === '/admin/followups') return { items: structuredClone(practiceFollowup.records) };
  if (followupsPractice && method === 'POST' && route === '/admin/followups') {
    const input = body as { insightId?: string; action?: string; nextFollowupAt?: string | null } | undefined;
    const insightIndex = practiceFollowup.insights.findIndex((item) => item.id === input?.insightId);
    const action = input?.action?.trim();
    if (insightIndex < 0 || !action || action.length < 2 || action.length > 2000 || (input?.nextFollowupAt && !Number.isFinite(Date.parse(input.nextFollowupAt)))) throw new ApiErr(400, 'PRACTICE_INVALID', '请检查练习提醒、行动内容和下次跟进时间。');
    const insight = practiceFollowup.insights.splice(insightIndex, 1)[0], id = practiceId(), createdAt = new Date().toISOString();
    practiceFollowup.records.unshift({ id, studentId: insight.studentId, student: insight.student, triggerType: insight.type, issue: insight.issue, action, status: 'OPEN', result: null, nextFollowupAt: input?.nextFollowupAt ?? null, createdAt, assignee: '练习管理员', triggerRefs: [...insight.refs] });
    return { id, status: 'OPEN', practiceOnly: true };
  }
  if (followupsPractice && method === 'PATCH' && practiceFollowupRecord) {
    const record = practiceFollowup.records.find((item) => item.id === practiceFollowupRecord[1]);
    const input = body as { status?: PracticeFollowup['status']; result?: string | null } | undefined;
    if (!record || !input || !['OPEN', 'WAITING', 'RESOLVED', 'CLOSED'].includes(input.status ?? '') || (input.result != null && (input.result.trim().length < 2 || input.result.length > 2000))) throw new ApiErr(400, 'PRACTICE_INVALID', '请检查练习跟进状态和处理结果。');
    if (input.status === 'RESOLVED' && !(input.result?.trim() || record.result)) throw new ApiErr(400, 'RESULT_REQUIRED', '标记已解决前，请记录处理结果。');
    record.status = input.status!;
    if (input.result !== undefined) record.result = input.result?.trim() || null;
    return { id: record.id, status: record.status, practiceOnly: true };
  }
  if (pointsPractice && method === 'GET' && route === '/classes') return { items: [{ id: practicePoints.classId, name: practicePoints.className, students: practicePoints.students.length, teachers: '练习老师' }] };
  if (pointsPractice && method === 'GET' && route === '/students') {
    const params = new URLSearchParams(path.split('?')[1] ?? ''), q = (params.get('q') ?? '').trim().toLowerCase(), classId = params.get('classId');
    const rows = classId && classId !== practicePoints.classId ? [] : practicePoints.students.filter((student) => !q || `${student.name} ${student.login} ${student.py}`.toLowerCase().includes(q));
    return { items: rows.map((student) => ({ ...student, classes: practicePoints.className })) };
  }
  if (pointsPractice && method === 'GET' && route === '/reason-templates') return { items: structuredClone(practicePoints.reasons) };
  if (pointsPractice && method === 'GET' && route === '/points/quota') return { granted: practicePoints.granted, limit: practicePoints.dailyLimit };
  if (pointsPractice && method === 'POST' && route === '/points/grants') {
    const input = body as { studentIds?: string[]; direction?: string; amount?: number; reason?: string } | undefined;
    const ids = [...new Set(input?.studentIds ?? [])], selected = ids.map((studentId) => practicePoints.students.find((student) => student.id === studentId));
    const reason = practicePoints.reasons.find((item) => item.direction === input?.direction && item.label === input.reason);
    if (!ids.length || ids.length !== (input?.studentIds?.length ?? 0) || selected.some((student) => !student) || !Number.isInteger(input?.amount) || (input!.amount! < 1 || input!.amount! > 50) || !reason || !['ADD', 'DEDUCT'].includes(input?.direction ?? '')) throw new ApiErr(400, 'PRACTICE_INVALID', '请检查练习学生、分值和奖励原因。');
    if (input!.direction === 'ADD' && practicePoints.granted + input!.amount! * ids.length > practicePoints.dailyLimit) throw new ApiErr(422, 'PRACTICE_QUOTA', '练习额度不足，请减少人数或分值。');
    if (input!.direction === 'DEDUCT' && selected.some((student) => student!.available < input!.amount!)) throw new ApiErr(409, 'PRACTICE_INSUFFICIENT_POINTS', '练习学生可用积分不足，不能扣成负数。');
    for (const student of selected) student!.available += input!.direction === 'ADD' ? input!.amount! : -input!.amount!;
    if (input!.direction === 'ADD') practicePoints.granted += input!.amount! * ids.length;
    return { batchId: practiceId(), total: input!.amount! * ids.length, results: selected.map((student) => ({ studentId: student!.id, name: student!.name, available: student!.available })), practiceOnly: true };
  }
  if (method === 'GET' && path === '/teacher/sessions/today') return { sessions: [structuredClone(practiceSession)], timezone: 'Asia/Singapore' };
  if (method === 'GET' && route === '/students') {
    const virtualStudents = practiceDirectory.users.filter((user) => user.role === 'STUDENT');
    return { items: virtualStudents.length ? virtualStudents.map((user) => ({ id: user.id, name: user.name, login: user.login, classes: practiceDirectory.classes.filter((klass) => user.classIds.includes(klass.id)).map((klass) => klass.name).join('、') || null })) : [structuredClone(practiceStudent)] };
  }
  if (method === 'GET' && route === '/classes') return { items: practiceDirectory.classes.map((klass) => ({
    ...klass,
    students: practiceDirectory.users.filter((user) => user.role === 'STUDENT' && user.classIds.includes(klass.id)).length,
    teachers: practiceDirectory.users.filter((user) => user.role === 'TEACHER' && user.classIds.includes(klass.id)).map((user) => user.name).join('、') || null,
  })) };
  if (method === 'GET' && route === '/admin/accounts') {
    const params = new URLSearchParams(path.split('?')[1] ?? ''), q = (params.get('q') ?? '').trim().toLowerCase(), role = params.get('role') ?? '';
    return { items: practiceDirectory.users.filter((user) => (!q || `${user.name} ${user.login}`.toLowerCase().includes(q)) && (!role || user.role === role || user.status === role)).map((user) => ({
      ...user, classes: practiceDirectory.classes.filter((klass) => user.classIds.includes(klass.id)).map((klass) => klass.name).join('、') || null,
      lastLoginAt: null, mustChange: user.role === 'TEACHER',
    })) };
  }
  if (method === 'GET' && route === '/admin/schedule-rules') return { rules: structuredClone(practiceSchedule.rules), timezone: practiceSchedule.timezone };
  if (method === 'GET' && route === '/admin/sessions/upcoming') return { sessions: structuredClone(practiceSchedule.sessions.filter((session) => session.status === 'SCHEDULED').sort((a, b) => a.startsAt.localeCompare(b.startsAt))), days: 14 };
  if (method === 'GET' && route === '/admin/sessions/completed') return { sessions: [], days: 30 };
  if (method === 'POST' && route === '/admin/schedule-rules') {
    const input = body as Partial<PracticeScheduleRule> | undefined;
    const classId = input?.classId ?? null, studentId = input?.studentId ?? null;
    const klass = practiceDirectory.classes.find((item) => item.id === classId);
    const student = practiceDirectory.users.find((item) => item.id === studentId && item.role === 'STUDENT');
    if ((!!klass === !!student) || (classId && !klass) || (studentId && !student) || !Number.isInteger(input?.weekday) || (input!.weekday! < 0 || input!.weekday! > 6) || !/^\d{2}:\d{2}$/.test(input?.startsLocal ?? '') || !Number.isInteger(input?.durationMinutes) || (input!.durationMinutes! < 15 || input!.durationMinutes! > 480) || !input?.validFrom) {
      throw new ApiErr(400, 'PRACTICE_INVALID', '请填写练习班级或学生、星期、时间和有效日期。');
    }
    const rule: PracticeScheduleRule = { id: practiceId(), classId, studentId, className: klass?.name ?? null, studentName: student?.name ?? null, weekday: input!.weekday!, startsLocal: input!.startsLocal!, durationMinutes: input!.durationMinutes!, validFrom: input!.validFrom!, validUntil: input!.validUntil ?? null, status: 'ACTIVE' };
    practiceSchedule.rules.unshift(rule);
    return { id: rule.id, rule, practiceOnly: true };
  }
  if (method === 'POST' && scheduleGenerate) {
    const rule = practiceSchedule.rules.find((item) => item.id === scheduleGenerate[1]);
    const input = body as { from?: string; through?: string } | undefined;
    if (!rule || rule.status !== 'ACTIVE' || !input?.from || !input.through || input.from > input.through) throw new ApiErr(400, 'PRACTICE_INVALID', '练习排课规则或日期范围无效。');
    let created = 0, skipped = 0;
    const start = new Date(`${input.from}T12:00:00+08:00`), end = new Date(`${input.through}T12:00:00+08:00`);
    for (let day = new Date(start); day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
      if (day.getUTCDay() !== rule.weekday) continue;
      const date = new Intl.DateTimeFormat('en-CA', { timeZone: practiceSchedule.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(day);
      if (date < rule.validFrom || (rule.validUntil && date > rule.validUntil)) { skipped++; continue; }
      const startsAt = new Date(`${date}T${rule.startsLocal}:00+08:00`).toISOString();
      if (practiceSchedule.sessions.some((session) => session.startsAt === startsAt && session.status === 'SCHEDULED')) { skipped++; continue; }
      const endsAt = new Date(Date.parse(startsAt) + rule.durationMinutes * 60_000).toISOString();
      practiceSchedule.sessions.push({ id: practiceId(), classId: rule.classId, className: rule.className, studentId: rule.studentId, studentName: rule.studentName, source: 'SCHEDULED', startsAt, endsAt, rosterSize: rule.classId ? practiceDirectory.users.filter((user) => user.role === 'STUDENT' && user.classIds.includes(rule.classId!)).length : 1, status: 'SCHEDULED' });
      created++;
    }
    return { created, skipped, timezone: practiceSchedule.timezone, practiceOnly: true };
  }
  if (method === 'POST' && scheduleStop) {
    const rule = practiceSchedule.rules.find((item) => item.id === scheduleStop[1]);
    if (!rule) throw new ApiErr(404, 'PRACTICE_NOT_FOUND', '练习排课规则不存在。');
    if (rule.status === 'ENDED') return { changed: false, cancelledSessions: 0, practiceOnly: true };
    rule.status = 'ENDED';
    const cancelledSessions = practiceSchedule.sessions.filter((session) => session.classId === rule.classId && session.studentId === rule.studentId && session.status === 'SCHEDULED' && Date.parse(session.startsAt) > Date.now()).map((session) => { session.status = 'CANCELLED'; return session.id; }).length;
    return { changed: true, cancelledSessions, practiceOnly: true };
  }
  if (method === 'POST' && route === '/admin/sessions') {
    const input = body as { classId?: string; studentId?: string; source?: string; localDate?: string; startsLocal?: string; durationMinutes?: number } | undefined;
    const klass = practiceDirectory.classes.find((item) => item.id === input?.classId);
    const student = practiceDirectory.users.find((item) => item.id === input?.studentId && item.role === 'STUDENT');
    if ((!!klass === !!student) || (input?.classId && !klass) || (input?.studentId && !student) || !['MAKEUP', 'EXTRA'].includes(input?.source ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(input?.localDate ?? '') || !/^\d{2}:\d{2}$/.test(input?.startsLocal ?? '') || !Number.isInteger(input?.durationMinutes) || (input!.durationMinutes! < 15 || input!.durationMinutes! > 480)) throw new ApiErr(400, 'PRACTICE_INVALID', '请填写有效的练习课程信息。');
    const startsAt = new Date(`${input!.localDate}T${input!.startsLocal}:00+08:00`), endsAt = new Date(startsAt.getTime() + input!.durationMinutes! * 60_000);
    const roster = klass ? practiceDirectory.users.filter((user) => user.role === 'STUDENT' && user.classIds.includes(klass.id)) : [student!];
    const overlap = practiceSchedule.sessions.some((session) => session.status === 'SCHEDULED' && roster.some((member) => (session.classId ? practiceDirectory.users.some((user) => user.role === 'STUDENT' && user.classIds.includes(session.classId!) && user.id === member.id) : session.studentId === member.id)) && startsAt < new Date(session.endsAt) && endsAt > new Date(session.startsAt));
    if (overlap) throw new ApiErr(409, 'PRACTICE_CONFLICT', '练习课程时段冲突，请换一个时间。');
    const session: PracticeScheduledSession = { id: practiceId(), classId: klass?.id ?? null, className: klass?.name ?? null, studentId: student?.id ?? null, studentName: student?.name ?? null, source: input!.source as PracticeScheduledSession['source'], startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), rosterSize: roster.length, status: 'SCHEDULED' };
    practiceSchedule.sessions.unshift(session);
    return { id: session.id, rosterSize: session.rosterSize, practiceOnly: true };
  }
  if (method === 'POST' && sessionCancel) {
    const session = practiceSchedule.sessions.find((item) => item.id === sessionCancel[1]);
    if (!session) throw new ApiErr(404, 'PRACTICE_NOT_FOUND', '练习课程不存在。');
    if (Date.parse(session.startsAt) <= Date.now()) throw new ApiErr(409, 'PRACTICE_CONFLICT', '已经开始的练习课堂不能取消。');
    session.status = 'CANCELLED';
    return { changed: true, practiceOnly: true };
  }
  if (method === 'POST' && route === '/admin/classes') {
    const input = body as { name?: string } | undefined, name = input?.name?.trim();
    if (!name || practiceDirectory.classes.some((klass) => klass.name.toLowerCase() === name.toLowerCase())) throw new ApiErr(400, 'PRACTICE_INVALID', '请填写没有重复的练习班级名称。');
    const klass = { id: practiceId(), name };
    practiceDirectory.classes.unshift(klass);
    return { id: klass.id, practiceOnly: true };
  }
  if (method === 'POST' && route === '/admin/accounts') {
    const input = body as { login?: string; displayName?: string; role?: string; classIds?: string[] } | undefined;
    const login = input?.login?.trim(), name = input?.displayName?.trim(), classIds = input?.classIds ?? [];
    if (!login || !name || !['STUDENT', 'TEACHER'].includes(input?.role ?? '') || new Set(classIds).size !== classIds.length || classIds.some((classId) => !practiceDirectory.classes.some((klass) => klass.id === classId))) {
      throw new ApiErr(400, 'PRACTICE_INVALID', '练习中只能创建虚构学生或老师，并选择当前练习班级。');
    }
    if (practiceDirectory.users.some((user) => user.login.toLowerCase() === login.toLowerCase())) throw new ApiErr(409, 'PRACTICE_DUPLICATE', '练习名单里已有这个账号。');
    const user: PracticeDirectoryUser = { id: practiceId(), login, name, role: input!.role as PracticeDirectoryUser['role'], status: 'ACTIVE', classIds };
    practiceDirectory.users.unshift(user);
    return { id: user.id, tempPassword: null, practiceOnly: true };
  }
  if (method === 'POST' && route === '/admin/accounts/import') {
    const input = body as { csv?: unknown; commit?: boolean } | undefined;
    if (typeof input?.csv !== 'string' || !input.csv.trim()) throw new ApiErr(400, 'IMPORT_EMPTY', '请粘贴或选择学生名单');
    if (new TextEncoder().encode(input.csv).byteLength > 1_000_000) throw new ApiErr(413, 'IMPORT_TOO_LARGE', '名单文件不能超过 1 MB');
    let parsed: ReturnType<typeof parseCsvRows>;
    try { parsed = parseCsvRows(input.csv); } catch (error) {
      if (error instanceof CsvParseError) throw new ApiErr(400, 'IMPORT_CSV_INVALID', error.message);
      throw error;
    }
    if (parsed[0] && /学号|login/i.test(parsed[0].cells[0] ?? '')) parsed.shift();
    if (!parsed.length) throw new ApiErr(400, 'IMPORT_EMPTY', '名单里没有学生记录');
    if (parsed.length > 100) throw new ApiErr(413, 'IMPORT_ROW_LIMIT', '每次最多导入 100 名学生，请分批处理');
    const existing = new Set(practiceDirectory.users.map((user) => user.login));
    const seen = new Set<string>();
    const rows = parsed.map(({ line, cells }) => {
      const [login = '', name = '', className = ''] = cells;
      let error: string | null = null;
      const klass = className ? practiceDirectory.classes.find((item) => item.name === className) : null;
      if (cells.length < 2 || cells.length > 3) error = '每行需要学号、姓名和可选班级，共 2 或 3 列';
      else if (!login || !/^[A-Za-z0-9_.-]{2,32}$/.test(login)) error = '学号格式不对';
      else if (!name) error = '没有名字';
      else if (name.length > 80) error = '姓名不能超过 80 个字符';
      else if (existing.has(login) || seen.has(login)) error = '学号重复';
      else if (className && !klass) error = `没有「${className}」这个班`;
      if (login) seen.add(login);
      return { line, login, name, className, classId: klass?.id ?? null, error };
    });
    if (!input.commit || rows.some((row) => row.error)) return { rows, ok: !rows.some((row) => row.error), practiceOnly: true };
    const created = rows.map((row) => ({
      id: practiceId(), login: row.login, name: row.name, role: 'STUDENT' as const,
      status: 'ACTIVE' as const, classIds: row.classId ? [row.classId] : [],
    }));
    practiceDirectory.users.unshift(...created);
    return { created: created.map(({ login, name }) => ({ login, name })), practiceOnly: true };
  }
  if (method === 'PATCH' && practiceAccount) {
    const user = practiceDirectory.users.find((entry) => entry.id === practiceAccount[1]);
    const input = body as { role?: string; status?: string; classIds?: string[] } | undefined;
    if (!user) throw new ApiErr(404, 'PRACTICE_NOT_FOUND', '练习名单里没有找到这个人。');
    if (input?.role !== undefined && !['STUDENT', 'TEACHER'].includes(input.role)) throw new ApiErr(400, 'PRACTICE_INVALID', '练习账号只支持学生或老师。');
    if (input?.status !== undefined && !['ACTIVE', 'DISABLED'].includes(input.status)) throw new ApiErr(400, 'PRACTICE_INVALID', '练习状态无效。');
    if (input?.classIds && (new Set(input.classIds).size !== input.classIds.length || input.classIds.some((classId) => !practiceDirectory.classes.some((klass) => klass.id === classId)))) throw new ApiErr(400, 'PRACTICE_INVALID', '班级必须来自当前练习名单。');
    if (input?.role !== undefined) user.role = input.role as PracticeDirectoryUser['role'];
    if (input?.status !== undefined) user.status = input.status as PracticeDirectoryUser['status'];
    if (input?.classIds !== undefined) user.classIds = [...input.classIds];
    return { ok: true, practiceOnly: true };
  }
  if (method === 'GET' && practiceProfile?.[1] === practiceStudent.id) return structuredClone({ enrollments: practiceAdmin.enrollments, packages: practiceAdmin.packages, ledger: practiceAdmin.ledger });
  if (method === 'POST' && route === '/admin/courses/enrollments') {
    const input = body as { studentId?: string; courseType?: string; enrolledAt?: string; note?: string } | undefined;
    if (input?.studentId !== practiceStudent.id || !input.courseType?.trim() || !input.enrolledAt) throw new ApiErr(400, 'PRACTICE_INVALID', '请填写练习报名信息。');
    const enrollment = { id: practiceId(), courseType: input.courseType.trim(), enrolledAt: input.enrolledAt, status: 'ACTIVE', note: input.note?.trim() || null };
    practiceAdmin.enrollments.unshift(enrollment);
    return { enrollment };
  }
  if (method === 'POST' && route === '/admin/courses/packages') {
    const input = body as { studentId?: string; enrollmentId?: string; name?: string; purchasedCredits?: number; giftedCredits?: number; paidAmountCents?: number | null; purchasedAt?: string; validFrom?: string; expiresAt?: string | null; note?: string } | undefined;
    if (input?.studentId !== practiceStudent.id || !input.name?.trim() || !Number.isSafeInteger(input.purchasedCredits) || !Number.isSafeInteger(input.giftedCredits) || (input.purchasedCredits ?? -1) < 0 || (input.giftedCredits ?? -1) < 0 || !input.purchasedAt || !input.validFrom) throw new ApiErr(400, 'PRACTICE_INVALID', '请核对练习课包信息。');
    const item = { id: practiceId(), enrollmentId: input.enrollmentId ?? null, name: input.name.trim(), purchasedCredits: input.purchasedCredits!, giftedCredits: input.giftedCredits!, paidAmountCents: input.paidAmountCents ?? null, purchasedAt: input.purchasedAt, validFrom: input.validFrom, expiresAt: input.expiresAt ?? null, status: 'ACTIVE', note: input.note?.trim() || null, balance: input.purchasedCredits! + input.giftedCredits! };
    practiceAdmin.packages.unshift(item);
    for (const [kind, credits] of [['PURCHASE', item.purchasedCredits], ['GIFT', item.giftedCredits]] as const) if (credits > 0) practiceAdmin.ledger.unshift({ id: practiceId(), packageId: item.id, kind, creditsDelta: credits, reason: null, actorId: 'practice-admin', createdAt: new Date().toISOString(), reversesId: null });
    return { package: item };
  }
  if (method === 'POST' && packageEntry) {
    const item = practiceAdmin.packages.find((row) => row.id === packageEntry[1]);
    const input = body as { kind?: string; creditsDelta?: number; amountCents?: number; reason?: string } | undefined;
    if (!item || !['ACTIVE', 'PAUSED'].includes(item.status) || !Number.isSafeInteger(input?.creditsDelta) || !input?.creditsDelta || !input.reason?.trim() || !['ADJUSTMENT', 'REFUND'].includes(input.kind ?? '')) throw new ApiErr(400, 'PRACTICE_INVALID', '请核对练习课时纠正记录。');
    if (item.balance + input.creditsDelta! < 0) throw new ApiErr(409, 'PRACTICE_INSUFFICIENT_CREDITS', '练习课包余额不足，不能扣减这么多课时。');
    if (input.kind === 'REFUND' && input.creditsDelta! >= 0) throw new ApiErr(400, 'PRACTICE_INVALID', '练习退款课时必须为负数。');
    item.balance += input.creditsDelta!;
    practiceAdmin.ledger.unshift({ id: practiceId(), packageId: item.id, kind: input.kind!, creditsDelta: input.creditsDelta!, reason: input.reason.trim(), actorId: 'practice-admin', createdAt: new Date().toISOString(), reversesId: null });
    return { ok: true };
  }
  if (method === 'POST' && packageStatus) {
    const item = practiceAdmin.packages.find((row) => row.id === packageStatus[1]);
    const status = (body as { status?: string } | undefined)?.status;
    if (!item || !['ACTIVE', 'PAUSED', 'COMPLETED'].includes(status ?? '')) throw new ApiErr(400, 'PRACTICE_INVALID', '练习课包状态无效。');
    item.status = status!;
    return { package: item };
  }
  if (attendance?.[1] === practiceSession.id && method === 'POST') {
    const records = (body as { records?: { studentId: string; status: string }[] } | undefined)?.records ?? [];
    for (const record of records) {
      const row = practiceSession.roster.find((student) => student.studentId === record.studentId);
      if (row && ['PRESENT', 'EXCUSED', 'ABSENT', 'MAKEUP', 'CANCELLED', 'UNCONFIRMED'].includes(record.status)) row.status = record.status;
    }
    return { ok: true, practiceOnly: true };
  }
  if (method === 'POST' && path === `/teacher/sessions/${practiceSession.id}/close`) {
    practiceSession.status = 'COMPLETED';
    return { practiceOnly: true, creditResults: practiceSession.roster.filter((row) => ['PRESENT', 'MAKEUP'].includes(row.status)).map((row) => ({ studentId: row.studentId, status: 'PRACTICE_ONLY' })) };
  }
  throw new ApiErr(403, 'PRACTICE_UNAVAILABLE', '当前练习没有开放这个操作，不会连接真实业务数据。');
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData; idem?: boolean; idempotencyKey?: string } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET');
  if (inPracticeMode() && !['/auth/me', '/auth/login'].includes(path)) return await practiceApi(path, method, opts.body) as T;
  const headers: Record<string, string> = { 'x-requested-with': 'taiyue' };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET' && opts.idem !== false && !opts.form) headers['idempotency-key'] = opts.idempotencyKey ?? newKey();
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { method, headers, credentials: 'same-origin', body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined) });
  } catch {
    throw new ApiErr(0, 'NETWORK', '网络不太好，请检查后再试');
  }
  const ct = res.headers.get('content-type') ?? '';
  const data = ct.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    const code = data?.code ?? 'ERROR';
    const message = i18n.t(code, { ns: 'errors', defaultValue: data?.message ?? '出了点问题，请再试一次' });
    const e = new ApiErr(res.status, code, message, data?.details);
    if (e.code === 'UNAUTHENTICATED' || e.code === 'MUST_CHANGE_PASSWORD') window.dispatchEvent(new CustomEvent('taiyue:auth', { detail: e.code }));
    throw e;
  }
  const steps = onboardingStepsForOperation(apiActorRole, method, path, opts.body, data);
  if (steps.length) {
    void Promise.all(steps.map((stepId) => api(`/onboarding/steps/${encodeURIComponent(stepId)}`, { body: { action: 'verify' }, idem: false })))
      .then(() => qc.invalidateQueries({ queryKey: ['onboarding'] }))
      .catch(() => { /* The business write is already complete; manual verification remains available. */ });
  }
  return data as T;
}

export const fileUrl = (key?: string | null) => (key ? `/api/v1/files/${key.split('/').map(encodeURIComponent).join('/')}` : '');

export const qc = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: (n, e: any) => n < 2 && !(e instanceof ApiErr && e.status >= 400 && e.status < 500), refetchOnWindowFocus: true },
  },
});

/** 实时：服务端只推「什么变了」，这里让对应查询失效重取。 */
export function connectRealtime() {
  let ws: WebSocket | null = null; let stop = false; let delay = 1000; let ping: any;
  const open = () => {
    if (stop) return;
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/v1/realtime`);
    ws.onopen = () => { delay = 1000; qc.invalidateQueries(); ping = setInterval(() => ws?.readyState === 1 && ws.send('ping'), 25_000); };
    ws.onmessage = (ev) => {
      try {
        const m = JSON.parse(ev.data);
        if (m.type !== 'invalidate') return;
        for (const k of m.keys as string[]) {
          const [root, id] = k.split(':');
          qc.invalidateQueries({ queryKey: id ? [root, id] : [root] });
          if (root === 'task' || root === 'tasks') { qc.invalidateQueries({ queryKey: ['task'] }); qc.invalidateQueries({ queryKey: ['tasks'] }); }
          if (root === 'wallet') qc.invalidateQueries({ queryKey: ['me'] });
          if (['dispatch', 'printers', 'pickup', 'issues', 'reviews'].includes(root)) qc.invalidateQueries({ queryKey: ['today'] });
        }
      } catch { /* ignore */ }
    };
    ws.onclose = (event) => {
      clearInterval(ping);
      if (event.code === 4001) { window.dispatchEvent(new CustomEvent('taiyue:auth', { detail: 'UNAUTHENTICATED' })); return; }
      if (!stop) setTimeout(open, delay);
      delay = Math.min(30_000, delay * 2);
    };
  };
  open();
  return () => { stop = true; clearInterval(ping); ws?.close(); };
}
