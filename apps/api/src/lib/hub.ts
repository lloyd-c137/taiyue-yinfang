import type { Env } from './core';

export const hubStub = (env: Env, storeId: string) => env.HUB.get(env.HUB.idFromName(storeId));

export async function hubCall(env: Env, storeId: string, path: string, body?: unknown) {
  return hubStub(env, storeId).fetch(`https://hub${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-store-id': storeId },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** 通知前端「什么变了」（非阻塞） */
export function invalidate(env: Env, storeId: string, inv: { users?: string[]; roles?: string[]; keys: string[] }, waitUntil?: (p: Promise<unknown>) => void) {
  const p = hubCall(env, storeId, '/notify', inv).catch(() => undefined);
  if (waitUntil) waitUntil(p); return p;
}
export function kick(env: Env, storeId: string, waitUntil?: (p: Promise<unknown>) => void) {
  const p = hubCall(env, storeId, '/kick', {}).catch(() => undefined);
  if (waitUntil) waitUntil(p); return p;
}
