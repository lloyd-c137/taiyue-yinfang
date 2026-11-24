import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { idempotencyRecordKey } from '../src/lib/core';
import { idempotencyMiddleware } from '../src/lib/idempotency';

describe('request idempotency scope', () => {
  it('replays only within the same method and exact route', () => {
    const key = 'client-retry-1';
    const record = idempotencyRecordKey('POST', '/api/v1/admin/courses/packages', key);

    expect(idempotencyRecordKey('POST', '/api/v1/admin/courses/packages', key)).toBe(record);
    expect(idempotencyRecordKey('PATCH', '/api/v1/admin/courses/packages', key)).not.toBe(record);
    expect(idempotencyRecordKey('POST', '/api/v1/admin/courses/packages/pkg-1/entries', key)).not.toBe(record);
  });

  it('replays an identical route retry but lets another endpoint process the same client key', async () => {
    const saved = new Map<string, { status: number; body: string }>();
    let notificationWrites = 0;
    const session = {
      id: 'synthetic-session', user_id: 'synthetic-admin', last_seen_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 60_000).toISOString(), role: 'ADMIN', display_name: '本地验收管理员',
      store_id: 'synthetic-store', status: 'ACTIVE', must_change_password: 0,
    };
    const DB = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              first: async () => {
                if (sql.includes('FROM sessions s JOIN users u')) return session;
                if (sql.includes('SELECT status, body FROM idempotency')) return saved.get(String(args[1])) ?? null;
                return null;
              },
              all: async () => ({ results: [] }),
              run: async () => {
                if (sql.includes('INSERT OR IGNORE INTO idempotency')) {
                  saved.set(String(args[1]), { status: Number(args[2]), body: String(args[3]) });
                }
                return { success: true };
              },
            };
          },
        };
      },
    } as any;
    const env = { DB, APP_ENV: 'test', STORE_ID: 'synthetic-store', DATA_KEY: '', FILES: {}, HUB: {} } as any;
    const app = new Hono();
    app.use('/api/v1/*', idempotencyMiddleware() as any);
    app.post('/api/v1/test/notifications-read', (c) => { notificationWrites++; return c.json({ ok: true }); });
    app.put('/api/v1/test/locale', (c) => c.json({ code: 'INVALID_LOCALE' }, 400));
    const call = (path: string, method: string, body: string) => app.fetch(new Request(`https://local.test${path}`, {
      method, body, headers: { cookie: '__Host-ty_sid=synthetic-token', 'x-requested-with': 'taiyue', 'idempotency-key': 'same-client-key' },
    }), env, {} as any);

    const first = await call('/api/v1/test/notifications-read', 'POST', '{}');
    expect(first.status).toBe(200);
    const retry = await call('/api/v1/test/notifications-read', 'POST', '{}');
    expect(retry.status).toBe(200);
    expect(retry.headers.get('x-idempotent-replay')).toBe('1');

    const otherRoute = await call('/api/v1/test/locale', 'PUT', JSON.stringify({ locale: 'fr' }));
    expect(otherRoute.status).toBe(400);
    expect(await otherRoute.json()).toMatchObject({ code: 'INVALID_LOCALE' });
    expect(notificationWrites).toBe(1);
    expect(saved.size).toBe(2);
  });
});
