import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/lib/core';
import { sameOriginRequest } from '../src/lib/core';
import { realtime } from '../src/routes/gateway';

describe('browser realtime origin policy', () => {
  it('requires a same-origin browser request outside local development', () => {
    expect(sameOriginRequest(new Request('https://school.example/api/v1/realtime', {
      headers: { origin: 'https://school.example' },
    }), 'production')).toBe(true);
    expect(sameOriginRequest(new Request('https://school.example/api/v1/realtime', {
      headers: { origin: 'https://attacker.example' },
    }), 'production')).toBe(false);
    expect(sameOriginRequest(new Request('https://school.example/api/v1/realtime'), 'production')).toBe(false);
  });

  it('allows loopback aliases only in local development', () => {
    const request = new Request('http://localhost:8787/api/v1/realtime', {
      headers: { origin: 'http://127.0.0.1:5173' },
    });
    expect(sameOriginRequest(request, 'dev')).toBe(true);
    expect(sameOriginRequest(request, 'production')).toBe(false);
  });

  it('blocks missing or foreign Origin before session lookup and requires a session after same-origin validation', async () => {
    const env = { APP_ENV: 'production' } as any;
    realtime.onError((error, c) => c.json({ code: (error as ApiError).code }, (error as ApiError).status as any));
    const request = (origin?: string) => new Request('https://school.example/', {
      headers: { upgrade: 'websocket', ...(origin ? { origin } : {}) },
    });

    const missingOrigin = await realtime.fetch(request(), env);
    expect(missingOrigin.status).toBe(403);

    const foreignOrigin = await realtime.fetch(request('https://attacker.example'), env);
    expect(foreignOrigin.status).toBe(403);

    const sameOriginWithoutSession = await realtime.fetch(request('https://school.example'), env);
    expect(sameOriginWithoutSession.status).toBe(401);
  });
});
