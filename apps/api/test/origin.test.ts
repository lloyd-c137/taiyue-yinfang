import { describe, expect, it } from 'vitest';
import { sameOriginRequest } from '../src/lib/core';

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
});
