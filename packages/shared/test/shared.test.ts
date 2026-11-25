import { describe, expect, it } from 'vitest';
import { EVENT_SCHEMA_VERSION, EventsReq, TASK_STATUSES, TASK_TRANSITIONS, nextStatus, friendlyStatus, quote, basePointsFor, DEFAULT_RULE, arrange, buildDesign, SEAL_STYLES, validateDesign } from '../src';

describe('task state machine', () => {
  it('only allows listed transitions', () => {
    expect(nextStatus('READY', 'start')).toBe('STARTING');
    expect(nextStatus('QUEUED', 'start')).toBeNull();
    expect(nextStatus('STARTING', 'cancel')).toBeNull(); // 开始后不能直接取消
    expect(nextStatus('PRINTING', 'finish')).toBe('COMPLETED');
    expect(nextStatus('COMPLETED', 'pickup')).toBe('PICKED_UP');
  });
  it('terminal states have no exits', () => {
    for (const s of ['PICKED_UP', 'CANCELLED', 'REJECTED', 'CLOSED'] as const) expect(Object.keys(TASK_TRANSITIONS[s])).toHaveLength(0);
  });
  it('every status maps to a friendly status', () => {
    for (const s of TASK_STATUSES) expect(friendlyStatus(s)).toBeTruthy();
  });
});

describe('pricing', () => {
  it('quote = (handle + base) × sets', () => {
    expect(quote(30, 58, 2).total).toBe(176);
    expect(quote(30, null, 3).total).toBe(90);
  });
  it('large base gets surcharge', () => {
    const small = basePointsFor(DEFAULT_RULE, { widthMm: 32, heightMm: 32, baseMm: 5, reliefMm: 1.5 });
    const big = basePointsFor(DEFAULT_RULE, { widthMm: 50, heightMm: 50, baseMm: 5, reliefMm: 1.5 });
    expect(big).toBeGreaterThan(small + 19);
  });
});

describe('seal design', () => {
  it('arranges 4 chars right-to-left columns', () => {
    const l = arrange('山高水长', 'f1', 'sq-zhu');
    expect(l.map((x) => x.text).join('')).toBe('山高水长');
    expect(l[0].x).toBeGreaterThan(l[2].x);
  });
  it('validates connector minimum size', () => {
    const d = buildDesign('小悦', SEAL_STYLES[0], 'f1');
    expect(validateDesign(d)).toBeNull();
    expect(validateDesign({ ...d, width: 20, height: 20 })).toMatch(/太小/);
    expect(validateDesign({ ...d, layers: [] })).toMatch(/写上/);
  });
});

describe('versioned behavior telemetry contract', () => {
  it('keeps only allowlisted, non-identifying fields and drops legacy student/client identifiers', () => {
    const parsed = EventsReq.parse({ events: [
      { schemaVersion: EVENT_SCHEMA_VERSION, name: 'shop_search', sessionId: 'fdb922bc-4a98-4b98-8c84-c758cdf23cb9', studentId: 'student-secret-id', ts: 'client-time', props: { q: '独角兽', results: 4, taskId: 'order-secret-id', email: 'child@example.test' } },
      { name: 'shop_search', sessionId: '1772091234567-a2b3c4', props: { q: '13800138000', results: 1 } },
    ] });
    expect(parsed.events[0]).toMatchObject({ schemaVersion: 2, name: 'shop_search', sessionId: 'fdb922bc-4a98-4b98-8c84-c758cdf23cb9', props: { q: '独角兽', results: 4 } });
    expect(parsed.events[0]).not.toHaveProperty('studentId');
    expect(parsed.events[0]).not.toHaveProperty('ts');
    expect(parsed.events[0].props).not.toHaveProperty('taskId');
    expect(parsed.events[0].props).not.toHaveProperty('email');
    expect(parsed.events[1]).toMatchObject({ schemaVersion: 1, props: { results: 1 } });
    expect(parsed.events[1].props).not.toHaveProperty('q');
  });

  it('rejects client-supplied flow identifiers that could embed personal text', () => {
    expect(EventsReq.safeParse({ events: [{ name: 'shop_open', sessionId: 'student-name-13800138000' }] }).success).toBe(false);
  });
});
