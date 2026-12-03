import type { Model } from './catalog';

export type BehaviorSignal = { cardSeconds: number; detailSeconds: number; detailVisits: number; quickSwipes: number };

/** Bounded, deliberately weaker than an explicit favorite. */
export function behaviorScore(s?: BehaviorSignal): number {
  if (!s) return 0;
  const card = Math.min(0.3, Math.max(0, s.cardSeconds - 2) * 0.03);
  const detail = Math.min(0.5, Math.max(0, s.detailSeconds) / 60);
  const revisits = Math.min(0.5, Math.max(0, s.detailVisits - 1) * 0.25);
  const swipe = Math.min(0.3, Math.max(0, s.quickSwipes) * 0.15);
  return card + detail + revisits - swipe;
}

/** Transparent heuristic, not a prediction of a student's preferences. */
export function recommend(models: Model[], candidates: Model[], wishedIds: ReadonlySet<string>, behavior: ReadonlyMap<string, BehaviorSignal> = new Map()): Model[] {
  const affinity = new Map<string, number>();
  for (const m of models) {
    const signal = (wishedIds.has(m.id) ? 2 : 0) + Math.min(2, Math.max(0, m.mine || 0));
    if (signal) affinity.set(m.category, (affinity.get(m.category) ?? 0) + signal);
  }
  const remaining = candidates.map((m, index) => ({ m, index, score:
    (wishedIds.has(m.id) ? 4 : 0) + Math.min(3, affinity.get(m.category) ?? 0) +
    Math.min(2, Math.log1p(Math.max(0, m.popular30 || 0))) +
    Math.min(1, Math.log1p(Math.max(0, m.classmates || 0))) -
    (m.mine > 0 && !wishedIds.has(m.id) ? 1 : 0) + behaviorScore(behavior.get(m.id)),
  }));
  const result: Model[] = [];
  const categoryCounts = new Map<string, number>();
  while (remaining.length) {
    // A modest penalty in the first 12 positions gives other categories a chance.
    remaining.sort((a, b) => {
      const adjusted = (x: typeof a) => x.score - (result.length < 12 ? Math.min(2, (categoryCounts.get(x.m.category) ?? 0) * 0.45) : 0);
      return adjusted(b) - adjusted(a) || a.index - b.index;
    });
    const { m } = remaining.shift()!;
    result.push(m);
    categoryCounts.set(m.category, (categoryCounts.get(m.category) ?? 0) + 1);
  }
  return result;
}
