import { describe, expect, it } from 'vitest';
import { recommend, behaviorScore, type BehaviorSignal } from '../../../apps/web/src/pages/shared/recommend';
import type { Model } from '../../../apps/web/src/pages/shared/catalog';
const model = (id: string, category: string) => ({ id, category, mine: 0, popular30: 0, classmates: 0 }) as Model;
const signal = (patch: Partial<BehaviorSignal> = {}): BehaviorSignal => ({ cardSeconds: 0, detailSeconds: 0, detailVisits: 0, quickSwipes: 0, ...patch });

describe('session behavior ranking', () => {
  it('promotes repeated, longer views while leaving a student without signals unchanged', () => {
    const items = [model('a', 'a'), model('b', 'b')];
    expect(recommend(items, items, new Set()).map(x => x.id)).toEqual(['a', 'b']);
    const history = new Map([['b', signal({ detailVisits: 3, detailSeconds: 30 })]]);
    expect(recommend(items, items, new Set(), history).map(x => x.id)).toEqual(['b', 'a']);
    expect(recommend(items, items, new Set()).map(x => x.id)).toEqual(['a', 'b']);
  });
  it('caps weak signals, accounts for short swipes and keeps favorites stronger', () => {
    expect(behaviorScore(signal({ cardSeconds: 1000, detailSeconds: 1000, detailVisits: 100, quickSwipes: 0 }))).toBeCloseTo(1.3);
    expect(behaviorScore(signal({ quickSwipes: 100 }))).toBeCloseTo(-0.3);
    const items = [model('a', 'a'), model('b', 'b')];
    expect(recommend(items, items, new Set(['a']), new Map([['b', signal({ cardSeconds: 60, detailSeconds: 60, detailVisits: 10 })]]) )[0].id).toBe('a');
  });
  it('never introduces models excluded by the filter', () => {
    const a = model('a','a'), b = model('b','b');
    expect(recommend([a,b], [a], new Set(), new Map([['b', signal({detailVisits: 10})]])).map(x => x.id)).toEqual(['a']);
  });
});
