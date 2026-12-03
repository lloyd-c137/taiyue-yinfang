import type { MiddlewareHandler } from 'hono';
import type { Actor, Env } from './core';
import { ApiError, idempotencyRecordKey, now, one } from './core';
import { getRequestToken, loadSession } from './auth';
import { sha256Hex } from './crypto';
import { ZodError } from 'zod';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };

/** Cache safe JSON write responses by authenticated user, method, route, and client key. */
export function idempotencyMiddleware(): MiddlewareHandler<H> {
  return async (c, next) => {
    const key = c.req.header('idempotency-key');
    if (!key || ['GET', 'HEAD'].includes(c.req.method) || key.length > 80) return next();
    // Uploads can be up to 100 MB. They must not be duplicated into memory just to fingerprint a retry.
    if ((c.req.header('content-type') ?? '').toLowerCase().startsWith('multipart/form-data')) return next();
    const session = await loadSession(c.env, getRequestToken(c));
    if (!session) return next();
    const recordKey = idempotencyRecordKey(c.req.method, c.req.path, key);
    const rawBody = await c.req.raw.clone().arrayBuffer();
    const url = new URL(c.req.url);
    const prefix = new TextEncoder().encode(`${url.pathname}${url.search}\n${c.req.header('content-type') ?? ''}\n`);
    const requestBytes = new Uint8Array(prefix.length + rawBody.byteLength);
    requestBytes.set(prefix); requestBytes.set(new Uint8Array(rawBody), prefix.length);
    const fingerprint = await sha256Hex(requestBytes.buffer);
    const timestamp = now();
    const reserve = await c.env.DB.prepare(`INSERT OR IGNORE INTO idempotency
      (user_id,key,status,body,created_at,request_fingerprint,state) VALUES(?,?,0,'',?,?,'IN_PROGRESS')`)
      .bind(session.user_id, recordKey, timestamp, fingerprint).run();
    const ownsReservation = Number(reserve.meta?.changes ?? 0) === 1;
    if (!ownsReservation) {
      const hit = await one<{ status: number; body: string; request_fingerprint: string | null; state: string; created_at: string }>(c.env.DB,
        'SELECT status,body,request_fingerprint,state,created_at FROM idempotency WHERE user_id=? AND key=?', session.user_id, recordKey);
      if (!hit) return next();
      if (!hit.request_fingerprint) return c.json({ code: 'IDEMPOTENCY_LEGACY', message: '这个幂等键来自旧版本，请刷新记录后再操作' }, 409);
      if (hit.request_fingerprint !== fingerprint) return c.json({ code: 'IDEMPOTENCY_CONFLICT', message: '同一个幂等键不能用于不同内容' }, 409);
      if (hit.state === 'COMPLETED') return new Response(hit.body, { status: hit.status,
        headers: { 'content-type': 'application/json', 'x-idempotent-replay': '1' } });
      if (hit.state === 'UNKNOWN') return c.json({ code: 'IDEMPOTENCY_UNKNOWN', message: '上次操作结果不确定，请刷新并核对记录后再继续' }, 409);

      const staleBefore = new Date(Date.now() - 10 * 60_000).toISOString();
      if (hit.created_at <= staleBefore) {
        await c.env.DB.prepare(`UPDATE idempotency SET state='UNKNOWN' WHERE user_id=? AND key=?
          AND state='IN_PROGRESS' AND created_at=? AND request_fingerprint=? AND created_at<=?`)
          .bind(session.user_id, recordKey, hit.created_at, fingerprint, staleBefore).run();
        return c.json({ code: 'IDEMPOTENCY_UNKNOWN', message: '上次操作结果不确定，请刷新并核对记录后再继续' }, 409);
      }
      return c.json({ code: 'IDEMPOTENCY_IN_PROGRESS', message: '相同操作正在处理，请稍后重试' }, 409);
    }

    try {
      await next();
    } catch (error) {
      // Validation/business errors happen before their writes; release the reservation so users can
      // correct the request. Keep unexpected failures leased because their write outcome is unknown.
      if (error instanceof ApiError || error instanceof ZodError) {
        await c.env.DB.prepare("DELETE FROM idempotency WHERE user_id=? AND key=? AND state='IN_PROGRESS' AND request_fingerprint=?")
          .bind(session.user_id, recordKey, fingerprint).run();
      }
      throw error;
    }
    if (c.res.status < 500 && c.res.headers.get('content-type')?.includes('application/json')) {
      let body = await c.res.clone().text();
      // Temporary credentials are returned once to the caller, never persisted in the replay cache.
      try {
        const payload = JSON.parse(body);
        if (payload && typeof payload === 'object' && Object.prototype.hasOwnProperty.call(payload, 'tempPassword') && payload.tempPassword) {
          body = JSON.stringify({ ...payload, tempPassword: null, passwordAvailable: false });
        }
      } catch { /* Non-JSON response: keep the existing bounded cache behavior. */ }
      if (body.length <= 100_000) {
        await c.env.DB.prepare(`UPDATE idempotency SET status=?,body=?,state='COMPLETED',created_at=?
          WHERE user_id=? AND key=? AND state='IN_PROGRESS' AND request_fingerprint=?`)
          .bind(c.res.status, body, now(), session.user_id, recordKey, fingerprint).run();
      } else {
        await c.env.DB.prepare("DELETE FROM idempotency WHERE user_id=? AND key=? AND state='IN_PROGRESS' AND request_fingerprint=?")
          .bind(session.user_id, recordKey, fingerprint).run();
      }
    } else {
      await c.env.DB.prepare("DELETE FROM idempotency WHERE user_id=? AND key=? AND state='IN_PROGRESS' AND request_fingerprint=?")
        .bind(session.user_id, recordKey, fingerprint).run();
    }
  };
}
