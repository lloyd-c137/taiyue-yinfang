import type { MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import type { Actor, Env } from './core';
import { idempotencyRecordKey, now, one } from './core';
import { COOKIE, loadSession } from './auth';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };

/** Cache safe JSON write responses by authenticated user, method, route, and client key. */
export function idempotencyMiddleware(): MiddlewareHandler<H> {
  return async (c, next) => {
    const key = c.req.header('idempotency-key');
    if (!key || ['GET', 'HEAD'].includes(c.req.method) || key.length > 80) return next();
    const session = await loadSession(c.env, getCookie(c, COOKIE));
    if (!session) return next();
    const recordKey = idempotencyRecordKey(c.req.method, c.req.path, key);
    const hit = await one<{ status: number; body: string }>(c.env.DB,
      'SELECT status, body FROM idempotency WHERE user_id=? AND key=?', session.user_id, recordKey);
    if (hit) return new Response(hit.body, { status: hit.status,
      headers: { 'content-type': 'application/json', 'x-idempotent-replay': '1' } });
    await next();
    if (c.res.status < 500 && c.res.headers.get('content-type')?.includes('application/json')) {
      const body = await c.res.clone().text();
      await c.env.DB.prepare('INSERT OR IGNORE INTO idempotency (user_id, key, status, body, created_at) VALUES (?,?,?,?,?)')
        .bind(session.user_id, recordKey, c.res.status, body.slice(0, 100_000), now()).run();
    }
  };
}
