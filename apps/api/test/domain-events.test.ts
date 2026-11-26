import { describe, expect, it } from 'vitest';
import { domainEventStmt, type Actor } from '../src/lib/core';

describe('domainEventStmt', () => {
  it('binds a versioned minimal event with the expected actor and correlation', () => {
    let capturedSql = '';
    let capturedArgs: unknown[] = [];
    const db = { prepare(sql: string) { capturedSql = sql; return { bind(...args: unknown[]) { capturedArgs = args; return {}; } }; } } as any;
    const actor: Actor = { id: 'admin-1', role: 'ADMIN', displayName: 'Admin', storeId: 'store-1', mustChangePassword: false, sessionId: 'session-1' };

    domainEventStmt(db, {
      actor, type: 'attendance.recorded', entityType: 'lesson_session', entityId: 'lesson-1', studentId: 'student-1',
      occurredAt: '2026-11-24T10:00:00.000Z', correlationId: 'request-1', payload: { from: 'UNCONFIRMED', to: 'PRESENT' },
    });

    expect(capturedSql).toContain('INSERT INTO domain_events');
    expect((capturedSql.match(/\?/g) ?? []).length).toBe(14);
    expect(capturedArgs).toHaveLength(14);
    expect(capturedArgs.slice(1, 2)).toEqual(['attendance.recorded']);
    expect(capturedArgs.slice(2, 10)).toEqual(['store-1', 'admin-1', 'ADMIN', 'lesson_session', 'lesson-1', 'student-1', null, '2026-11-24T10:00:00.000Z']);
    expect(capturedArgs[11]).toBe('request-1');
    expect(JSON.parse(String(capturedArgs[13]))).toEqual({ from: 'UNCONFIRMED', to: 'PRESENT' });
    expect(capturedArgs[13]).not.toContain('student-1');
  });
});
