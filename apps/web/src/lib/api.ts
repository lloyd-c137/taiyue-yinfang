import { QueryClient } from '@tanstack/react-query';
import i18n from '../i18n';
import { onboardingStepsForOperation, OnboardingRole } from '@taiyue/shared';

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
const practiceId = () => `practice-${crypto.randomUUID()}`;
export function resetPracticeDirectory() {
  practiceDirectory.classes = [];
  practiceDirectory.users = [];
}
export function resetPracticeClassroom() {
  practiceSession.status = 'IN_PROGRESS';
  for (const row of practiceSession.roster) row.status = 'UNCONFIRMED';
}

async function practiceApi(path: string, method: string, body?: unknown) {
  const route = path.split('?')[0];
  const attendance = path.match(/^\/teacher\/sessions\/([^/]+)\/attendance$/);
  const practiceProfile = route.match(/^\/admin\/courses\/students\/([^/]+)$/);
  const practiceAccount = route.match(/^\/admin\/accounts\/([^/]+)$/);
  const packageEntry = route.match(/^\/admin\/courses\/packages\/([^/]+)\/entries$/);
  const packageStatus = route.match(/^\/admin\/courses\/packages\/([^/]+)\/status$/);
  if (method === 'GET' && path === '/teacher/sessions/today') return { sessions: [structuredClone(practiceSession)], timezone: 'Asia/Singapore' };
  if (method === 'GET' && route === '/students') return { items: [structuredClone(practiceStudent)] };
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
  throw new ApiErr(403, 'PRACTICE_UNAVAILABLE', '练习模式只开放课堂签到模拟；不会连接真实业务数据。');
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData; idem?: boolean; idempotencyKey?: string } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET');
  if (inPracticeMode() && path !== '/auth/me') return await practiceApi(path, method, opts.body) as T;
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
