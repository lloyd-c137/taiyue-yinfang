/**
 * 数据埋点：攒一批再发（每 4 秒、攒够 20 条或页面隐藏时），失败就丢掉，不影响老师操作。
 * 只记操作本身（打开商城、点了哪个把手、搜了什么、走到哪一步），不记屏幕内容。
 */
type Ev = { name: string; sessionId?: string; studentId?: string; modelId?: string; props?: Record<string, string | number | boolean | null>; ts?: string };
let queue: Ev[] = [];
let timer: number | null = null;

function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!queue.length) return;
  const batch = queue.splice(0, 50);
  fetch('/api/v1/events', { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-requested-with': 'taiyue' }, body: JSON.stringify({ events: batch }) }).catch(() => { /* 埋点丢了就算了 */ });
  if (queue.length) flush();
}

export function track(name: string, data: Omit<Ev, 'name' | 'ts'> = {}) {
  queue.push({ name, ...data, ts: new Date().toISOString() });
  if (queue.length >= 20) flush();
  else if (!timer) timer = window.setTimeout(flush, 4000);
}

/** 一次「帮兑换」流程一个 ID，用来算漏斗 */
export const newFlowId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).slice(0, 36);

if (typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('pagehide', flush);
}
