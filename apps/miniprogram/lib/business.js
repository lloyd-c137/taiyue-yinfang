const COLORS = [
  { id: 'red', name: '红色', hex: '#D23B32' }, { id: 'orange', name: '橙色', hex: '#F29A1F' },
  { id: 'black', name: '黑色', hex: '#2A2A2A' }, { id: 'white', name: '白色', hex: '#F4EEDF' },
  { id: 'green', name: '绿色', hex: '#3E9F2B' }, { id: 'blue', name: '蓝色', hex: '#1A8FD6' }
];
const SEAL_STYLES = [
  { id: 'sq-zhu', name: '方章·红字', shape: '方形', engraving: 'yang', width: 32, height: 32, fontTag: '篆' },
  { id: 'rr-zhu', name: '圆角方章', shape: '圆角方形', engraving: 'yang', width: 32, height: 32, fontTag: '楷' },
  { id: 'circle-zhu', name: '圆章·红字', shape: '圆形', engraving: 'yang', width: 32, height: 32, fontTag: '篆' },
  { id: 'sq-bai', name: '方章·白字', shape: '方形', engraving: 'yin', width: 32, height: 32, fontTag: '篆' },
  { id: 'circle-bai', name: '圆章·白字', shape: '圆形', engraving: 'yin', width: 32, height: 32, fontTag: '隶' },
  { id: 'tall-bai', name: '长章', shape: '长方形', engraving: 'yin', width: 24, height: 36, fontTag: '宋' }
];

// Mirrors packages/shared/src/seal.ts; the API still validates the canonical design before saving.
function buildDesign(text, style, fontId, clearance = 0.3) {
  const chars = [...text.replace(/\s+/g, '')].slice(0, 4);
  const n = chars.length, round = style.id.startsWith('circle');
  let slots, size;
  if (n === 1) { slots = [[0.5, 0.5]]; size = round ? 0.56 : 0.64; }
  else if (n === 2) { slots = [[0.5, 0.28], [0.5, 0.72]]; size = style.id.startsWith('tall') ? 0.62 : 0.36; }
  else if (n === 3) { slots = [[0.71, 0.29], [0.71, 0.71], [0.29, 0.5]]; size = round ? 0.28 : 0.33; }
  else { slots = [[0.71, 0.29], [0.71, 0.71], [0.29, 0.29], [0.29, 0.71]]; size = round ? 0.28 : 0.36; }
  return {
    version: 1, shape: style.shape, width: style.width, height: style.height,
    base: 5, relief: 1.5, border: 1, engraving: style.engraving, connector: 'qd18-v1',
    fit_clearance: clearance, square_glyphs: true, style: style.id,
    layers: chars.map((character, i) => ({ text: character, x: slots[i][0], y: slots[i][1], size, angle: 0, font_id: fontId }))
  };
}

module.exports = { COLORS, SEAL_STYLES, buildDesign };
