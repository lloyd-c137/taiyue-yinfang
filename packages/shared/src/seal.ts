// 印章底座设计：与门店网关印章引擎（gateway/stamp_engine，来自「印章工坊」）同一 JSON 格式

export type SealShape = '方形' | '圆角方形' | '圆形' | '椭圆形' | '长方形';
export type Engraving = 'yang' | 'yin'; // 朱文（红字）/ 白文（白字）

export interface SealLayer { text: string; x: number; y: number; size: number; angle: number; font_id: string }
export interface SealDesign {
  version: 1;
  shape: SealShape;
  width: number; height: number;
  base: number; relief: number; border: number;
  engraving: Engraving;
  connector: 'qd18-v1';
  fit_clearance: number;
  square_glyphs: boolean;
  style: string;
  layers: SealLayer[];
}

export interface SealStyle { id: string; name: string; shape: SealShape; engraving: Engraving; width: number; height: number; fontTag: string }

/** 「挑样子」一屏 6 种，学生只需点图。 */
export const SEAL_STYLES: SealStyle[] = [
  { id: 'sq-zhu', name: '方章 · 红字', shape: '方形', engraving: 'yang', width: 32, height: 32, fontTag: '篆' },
  { id: 'rr-zhu', name: '圆角方章', shape: '圆角方形', engraving: 'yang', width: 32, height: 32, fontTag: '楷' },
  { id: 'circle-zhu', name: '圆章 · 红字', shape: '圆形', engraving: 'yang', width: 32, height: 32, fontTag: '篆' },
  { id: 'sq-bai', name: '方章 · 白字', shape: '方形', engraving: 'yin', width: 32, height: 32, fontTag: '篆' },
  { id: 'circle-bai', name: '圆章 · 白字', shape: '圆形', engraving: 'yin', width: 32, height: 32, fontTag: '隶' },
  { id: 'tall-bai', name: '长章', shape: '长方形', engraving: 'yin', width: 24, height: 36, fontTag: '宋' },
];

/** 移植自 templates.arrange：右起竖读的自动排版。 */
export function arrange(text: string, fontId: string, styleId: string): SealLayer[] {
  const chars = [...text.replace(/\s+/g, '')].slice(0, 4);
  const n = chars.length;
  if (!n) return [];
  const round = styleId.startsWith('circle');
  let slots: [number, number][]; let size: number;
  if (n === 1) { slots = [[0.5, 0.5]]; size = round ? 0.56 : 0.64; }
  else if (n === 2) { slots = [[0.5, 0.28], [0.5, 0.72]]; size = styleId.startsWith('tall') ? 0.62 : 0.36; }
  else if (n === 3) { slots = [[0.71, 0.29], [0.71, 0.71], [0.29, 0.5]]; size = round ? 0.28 : 0.33; }
  else { slots = [[0.71, 0.29], [0.71, 0.71], [0.29, 0.29], [0.29, 0.71]]; size = round ? 0.28 : 0.36; }
  return chars.map((c, i) => ({ text: c, x: slots[i][0], y: slots[i][1], size, angle: 0, font_id: fontId }));
}

export function buildDesign(text: string, style: SealStyle, fontId: string, clearance = 0.3): SealDesign {
  return {
    version: 1, shape: style.shape, width: style.width, height: style.height,
    base: 5, relief: 1.5, border: 1, engraving: style.engraving,
    connector: 'qd18-v1', fit_clearance: clearance, square_glyphs: true, style: style.id,
    layers: arrange(text, fontId, style.id),
  };
}

/** 产品层校验（引擎在网关再做一次完整几何校验）。返回人话错误，null 表示通过。 */
export function validateDesign(d: SealDesign): string | null {
  const chars = d.layers.map((l) => l.text).join('');
  if (!chars.length) return '先写上要刻的字';
  if ([...chars].length > 4) return '最多 4 个字';
  const short = Math.min(d.width, d.height), long = Math.max(d.width, d.height);
  if (short < 22 || long < 26) return '印章太小，装不下卡槽（短边至少 2.2 厘米，长边至少 2.6 厘米）';
  if (long > 60) return '印章最大 6 厘米';
  if (['方形', '圆角方形', '圆形'].includes(d.shape) && Math.abs(d.width - d.height) > 0.01) return '这个样子要宽高一样';
  return null;
}

export const sealText = (d: SealDesign) => d.layers.map((l) => l.text).join('');
