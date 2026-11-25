import { QueryClient } from '@tanstack/react-query';
import i18n from '../i18n';
import { onboardingStepsForOperation, OnboardingRole } from '@taiyue/shared';

let apiActorRole: OnboardingRole | null = null;
export const setApiActorRole = (role: OnboardingRole | null) => { apiActorRole = role; };

export class ApiErr extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) { super(message); }
}

const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData; idem?: boolean; idempotencyKey?: string } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET');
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
