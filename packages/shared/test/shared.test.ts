import { describe, expect, it } from 'vitest';
import { TASK_STATUSES, TASK_TRANSITIONS, nextStatus, friendlyStatus, quote, basePointsFor, DEFAULT_RULE, arrange, buildDesign, SEAL_STYLES, validateDesign } from '../src';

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
