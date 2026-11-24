import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { idempotencyRecordKey } from '../src/lib/core';
import { idempotencyMiddleware } from '../src/lib/idempotency';

describe('request idempotency scope and payload binding', () => {
  it('scopes a client key to method and exact route', () => {
    const key = 'client-retry-1';
    const record = idempotencyRecordKey('POST', '/api/v1/admin/courses/packages', key);
    expect(idempotencyRecordKey('POST', '/api/v1/admin/courses/packages', key)).toBe(record);
    expect(idempotencyRecordKey('PATCH', '/api/v1/admin/courses/packages', key)).not.toBe(record);
    expect(idempotencyRecordKey('POST', '/api/v1/admin/courses/packages/pkg-1/entries', key)).not.toBe(record);
  });

  function harness() {
    const saved = new Map<string, any>();
    const writes: string[] = [];
    let releaseSlow!: () => void;
    let signalSlow!: () => void;
    const slowStarted = new Promise<void>((resolve) => { signalSlow = resolve; });
    const slowGate = new Promise<void>((resolve) => { releaseSlow = resolve; });
    const session = {
      id: 'synthetic-session', user_id: 'synthetic-admin', last_seen_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 60_000).toISOString(), role: 'ADMIN', display_name: '本地验收管理员',
      store_id: 'synthetic-store', status: 'ACTIVE', must_change_password: 0,
    };
    const DB = {
      prepare(sql: string) {
        return {
          sql,
          bind(...args: unknown[]) {
            return {
              sql, args,
              first: async () => {
                if (sql.includes('FROM sessions s JOIN users u')) return session;
                if (sql.includes('FROM idempotency WHERE user_id=? AND key=?')) return saved.get(`${args[0]}:${args[1]}`) ?? null;
                return null;
              },
              run: async () => {
                const mapKey = sql.includes('UPDATE idempotency SET status=?') ? `${args[3]}:${args[4]}` : `${args[0]}:${args[1]}`;
                if (sql.includes('INSERT OR IGNORE INTO idempotency')) {
                  if (saved.has(mapKey)) return { success: true, meta: { changes: 0 } };
                  saved.set(mapKey, { status: 0, body: '', created_at: args[2], request_fingerprint: args[3], state: 'IN_PROGRESS' });
                  return { success: true, meta: { changes: 1 } };
                }
                const row = saved.get(mapKey);
                if (sql.includes("UPDATE idempotency SET status=?")) {
                  if (row?.state === 'IN_PROGRESS' && row.request_fingerprint === args[5]) {
                    Object.assign(row, { status: args[0], body: args[1], state: 'COMPLETED', created_at: args[2] });
                    return { success: true, meta: { changes: 1 } };
                  }
                } else if (sql.includes("UPDATE idempotency SET state='UNKNOWN'")) {
                  if (row?.state === 'IN_PROGRESS' && row.created_at === args[2] && row.request_fingerprint === args[3]) {
                    row.state = 'UNKNOWN'; return { success: true, meta: { changes: 1 } };
                  }
                } else if (sql.includes('DELETE FROM idempotency')) {
                  if (row?.state === 'IN_PROGRESS' && row.request_fingerprint === args[2]) {
                    saved.delete(mapKey); return { success: true, meta: { changes: 1 } };
                  }
                }
                return { success: true, meta: { changes: 0 } };
              },
            };
          },
        };
      },
    } as any;
    const env = { DB, APP_ENV: 'test', STORE_ID: 'synthetic-store', DATA_KEY: '', FILES: {}, HUB: {} } as any;
    const app = new Hono();
    app.onError((error, c) => c.json({ code: (error as any).code ?? 'ERROR' }, (error as any).status ?? 500));
    app.use('/api/v1/*', idempotencyMiddleware() as any);
    app.post('/api/v1/test/write', async (c) => {
      writes.push(await c.req.text());
      return c.json({ ok: true, value: writes[writes.length - 1] });
    });
    app.put('/api/v1/test/other', async (c) => { writes.push(await c.req.text()); return c.json({ other: true }); });
    app.post('/api/v1/test/slow', async (c) => {
      await c.req.text();
      writes.push('slow-started');
      signalSlow();
      await slowGate;
      return c.json({ ok: true });
    });
    const call = (path: string, body: string, key = 'same-client-key', method = 'POST') => app.fetch(new Request(`https://local.test${path}`, {
      method, body, headers: { cookie: '__Host-ty_sid=synthetic-token', 'content-type': 'application/json', 'x-requested-with': 'taiyue', 'idempotency-key': key },
    }), env, {} as any);
    return { app, call, saved, writes, slowStarted, releaseSlow: () => releaseSlow() };
  }

  it('replays identical requests and rejects changed payloads without repeating the write', async () => {
    const { call, saved, writes } = harness();
    const first = await call('/api/v1/test/write', '{"value":1}');
    expect(first.status).toBe(200);
    const retry = await call('/api/v1/test/write', '{"value":1}');
    expect(retry.status).toBe(200);
    expect(retry.headers.get('x-idempotent-replay')).toBe('1');
    const changed = await call('/api/v1/test/write', '{"value":2}');
    expect(changed.status).toBe(409);
    expect(await changed.json()).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    expect(writes).toEqual(['{"value":1}']);
    expect(saved.size).toBe(1);
  });

  it('uses the same client key independently on another endpoint', async () => {
    const { call, saved, writes } = harness();
    const first = await call('/api/v1/test/write', '{"value":1}');
    expect(first.status).toBe(200);
    const otherRoute = await call('/api/v1/test/other', '{"value":1}', 'same-client-key', 'PUT');
    expect(otherRoute.status).toBe(200);
    expect(saved.size).toBe(2);
    expect(writes).toHaveLength(2);
  });

  it('rejects concurrent duplicate work while the first request owns the key', async () => {
    const { call, slowStarted, releaseSlow } = harness();
    const original = call('/api/v1/test/slow', '{"value":1}');
    await slowStarted;
    const duplicate = await call('/api/v1/test/slow', '{"value":1}');
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ code: 'IDEMPOTENCY_IN_PROGRESS' });
    releaseSlow();
    const first = await original;
    expect(first.status).toBe(200);
  });

  it('marks a stale in-flight request unknown instead of executing it again', async () => {
    const { call, saved, writes } = harness();
    const key = 'stale-request-key';
    expect((await call('/api/v1/test/write', '{"value":1}', key)).status).toBe(200);
    const recordKey = idempotencyRecordKey('POST', '/api/v1/test/write', key);
    const row = saved.get(`synthetic-admin:${recordKey}`);
    Object.assign(row, { state: 'IN_PROGRESS', status: 0, body: '', created_at: new Date(Date.now() - 11 * 60_000).toISOString() });
    const retry = await call('/api/v1/test/write', '{"value":1}', key);
    expect(retry.status).toBe(409);
    expect(await retry.json()).toMatchObject({ code: 'IDEMPOTENCY_UNKNOWN' });
    expect(writes).toHaveLength(1);
  });

  it('fails closed on a pre-migration response with no request fingerprint', async () => {
    const { call, saved, writes } = harness();
    const key = 'legacy-key';
    const recordKey = idempotencyRecordKey('POST', '/api/v1/test/write', key);
    saved.set(`synthetic-admin:${recordKey}`, { status: 200, body: '{"ok":true}', created_at: new Date().toISOString(), request_fingerprint: null, state: 'COMPLETED' });
    const response = await call('/api/v1/test/write', '{"value":1}', key);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'IDEMPOTENCY_LEGACY' });
    expect(writes).toHaveLength(0);
  });
});
