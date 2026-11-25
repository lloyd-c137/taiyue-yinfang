import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';

export interface Model {
  id: string; title: string; category: string; coverKey: string | null; price: number; estGrams: number | null; estSeconds: number | null; status: string;
  gradeBand: 'LOW' | 'HIGH' | 'BOTH'; sourceUrl: string | null; sourceAuthor: string | null; sourceRating: number | null; sourceRank: number | null;
  licenseNote: string; invalidReason: string | null; customPrice: boolean; autoList: boolean;
  /** 真实热度：近 30 天兑换次数、同班近 90 天几人换过、这个学生自己换过几次、本月热门名次（前 3 且≥2 次） */
  popular30: number; classmates: number; mine: number; hotRank: number | null;
}
export interface Font { id: string; name: string; styleTag: string }

/** 把手库：老师只看到已上架的；管理员 all=true 看全部（包括缺文件的） */
export const useModels = (all = false, forStudent?: string | null, scope = 'live') => useQuery({
  queryKey: scope === 'live' ? ['models', all ? 'all' : 'listed', forStudent ?? ''] : ['models', scope, all ? 'all' : 'listed', forStudent ?? ''],
  queryFn: () => api<{ items: Model[] }>(`/models?${new URLSearchParams({ ...(all ? { all: '1' } : {}), ...(forStudent ? { forStudent } : {}) })}`),
});
/** 商城角标：同班换过 > 本月热门 > 本月换了 N 次（都是真实数据） */
export function socialTag(m: Model): { tag: 'classmates' | 'hot' | 'popular' | 'none'; text: string | null } {
  if (m.classmates > 0) return { tag: 'classmates', text: `同班 ${m.classmates} 人换过` };
  if (m.hotRank) return { tag: 'hot', text: `本月热门 No.${m.hotRank}` };
  if (m.popular30 > 0) return { tag: 'popular', text: `本月换了 ${m.popular30} 次` };
  return { tag: 'none', text: null };
}
export const useFonts = (scope = 'live') => useQuery({ queryKey: scope === 'live' ? ['fonts'] : ['fonts', scope], queryFn: () => api<{ items: Font[] }>('/fonts') });
export function pickFont(fonts: Font[] | undefined, tag: string) { return fonts?.find((f) => f.styleTag === tag) ?? fonts?.[0]; }

/** 名称里去掉「（无需AMS）」「| 分件」这类打印说明，老师和孩子看着更清楚 */
export function shortTitle(t: string) {
  const s = t.split(/[|｜]/)[0].replace(/[（(【\[][^）)】\]]*[）)】\]]/g, '').replace(/\s*[-—–]\s.*$/, '').trim();
  return s || t;
}
