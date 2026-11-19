import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';

export interface Model {
  id: string; title: string; category: string; coverKey: string | null; price: number; estGrams: number | null; estSeconds: number | null; status: string;
  gradeBand: 'LOW' | 'HIGH' | 'BOTH'; sourceUrl: string | null; sourceAuthor: string | null; sourceRating: number | null; sourceRank: number | null;
  licenseNote: string; invalidReason: string | null; customPrice: boolean; autoList: boolean;
}
export interface Font { id: string; name: string; styleTag: string }

/** 把手库：老师只看到已上架的；管理员 all=true 看全部（包括缺文件的） */
export const useModels = (all = false) => useQuery({ queryKey: ['models', all ? 'all' : 'listed'], queryFn: () => api<{ items: Model[] }>(`/models${all ? '?all=1' : ''}`) });
export const useFonts = () => useQuery({ queryKey: ['fonts'], queryFn: () => api<{ items: Font[] }>('/fonts') });
export function pickFont(fonts: Font[] | undefined, tag: string) { return fonts?.find((f) => f.styleTag === tag) ?? fonts?.[0]; }

/** 名称里去掉「（无需AMS）」「| 分件」这类打印说明，老师和孩子看着更清楚 */
export function shortTitle(t: string) {
  const s = t.split(/[|｜]/)[0].replace(/[（(【\[][^）)】\]]*[）)】\]]/g, '').replace(/\s*[-—–]\s.*$/, '').trim();
  return s || t;
}
