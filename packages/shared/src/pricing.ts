// 积分计算（纯函数；前端报价与后端下单共用，保证一致）

export interface PricingRule {
  handle: { basePoints: number };
  base: { basePoints: number; sizeSurcharge: { maxSideMm: number; points: number }[] };
  materialPointsPerGram: Record<string, number>;
}

export const DEFAULT_RULE: PricingRule = {
  handle: { basePoints: 10 },
  base: { basePoints: 20, sizeSurcharge: [{ maxSideMm: 45, points: 0 }, { maxSideMm: 60, points: 20 }] },
  materialPointsPerGram: { PLA: 2, PETG: 3 },
};

export interface BaseSpec { widthMm: number; heightMm: number; baseMm: number; reliefMm: number }

/** 底座克重估算：底板 + 浮雕 + 卡槽母座（约 3 克），PLA 1.24 g/cm³，按 55% 实心折算。 */
export function estimateBaseGrams(b: BaseSpec): number {
  const vol = b.widthMm * b.heightMm * (b.baseMm + b.reliefMm * 0.4); // mm³
  return Math.max(4, Math.round((vol / 1000) * 1.24 * 0.55 + 3));
}

export function handlePointsFor(rule: PricingRule, grams: number, material = 'PLA', fixed?: number | null): number {
  if (fixed != null && fixed > 0) return fixed;
  return Math.ceil(rule.handle.basePoints + grams * (rule.materialPointsPerGram[material] ?? 2));
}

export function basePointsFor(rule: PricingRule, b: BaseSpec, material = 'PLA'): number {
  const side = Math.max(b.widthMm, b.heightMm);
  const tier = rule.base.sizeSurcharge.find((t) => side <= t.maxSideMm) ?? rule.base.sizeSurcharge[rule.base.sizeSurcharge.length - 1];
  const grams = estimateBaseGrams(b);
  return Math.ceil(rule.base.basePoints + grams * (rule.materialPointsPerGram[material] ?? 2) + (tier?.points ?? 0));
}

export interface Quote { handlePoints: number; basePoints: number; perSet: number; quantity: number; total: number }

export function quote(handlePoints: number, basePoints: number | null, quantity: number): Quote {
  const perSet = handlePoints + (basePoints ?? 0);
  return { handlePoints, basePoints: basePoints ?? 0, perSet, quantity, total: perSet * quantity };
}
