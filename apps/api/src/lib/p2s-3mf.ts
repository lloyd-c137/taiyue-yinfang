import { Inflate } from 'fflate';

const MAX_ENTRIES = 2_000;
const MAX_CONFIG_BYTES = 1024 * 1024;
const MAX_PREVIEW_BYTES = 128 * 1024;
const MAX_PREVIEW_TOTAL_BYTES = 512 * 1024;
const MAX_ENTRY_BYTES = 200 * 1024 * 1024;
const MAX_ARCHIVE_EXPANSION_BYTES = 512 * 1024 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });

type ZipEntry = { name: string; method: number; flags: number; compressed: number; size: number; crc: number; offset: number };

function bad(code: string): never { throw Object.assign(new Error(code), { code }); }

function directory(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = Math.max(0, bytes.length - 65_557); i <= bytes.length - 22; i++) {
    if (view.getUint32(i, true) === 0x06054b50) eocd = i;
  }
  if (eocd < 0) bad('3MF_ZIP_DIRECTORY_MISSING');
  const disk = view.getUint16(eocd + 4, true), dirDisk = view.getUint16(eocd + 6, true);
  const diskCount = view.getUint16(eocd + 8, true), count = view.getUint16(eocd + 10, true);
  const size = view.getUint32(eocd + 12, true), offset = view.getUint32(eocd + 16, true);
  if (disk || dirDisk || diskCount !== count || count === 0xffff || size === 0xffffffff || offset === 0xffffffff) bad('3MF_ZIP64_OR_MULTIDISK_UNSUPPORTED');
  if (!count || count > MAX_ENTRIES || offset + size > eocd || offset + size > bytes.length) bad('3MF_ZIP_LIMIT_EXCEEDED');
  const entries: ZipEntry[] = [], names = new Set<string>();
  let totalUncompressed = 0;
  let cursor = offset;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) bad('3MF_ZIP_DIRECTORY_INVALID');
    const flags = view.getUint16(cursor + 8, true), method = view.getUint16(cursor + 10, true);
    const crc = view.getUint32(cursor + 16, true), compressed = view.getUint32(cursor + 20, true), uncompressed = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true), extraLength = view.getUint16(cursor + 30, true), commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true), end = cursor + 46 + nameLength + extraLength + commentLength;
    if (end > offset + size || (flags & 1) || ![0, 8].includes(method) || compressed === 0xffffffff || uncompressed === 0xffffffff) bad('3MF_ZIP_ENTRY_UNSUPPORTED');
    totalUncompressed += uncompressed;
    if (uncompressed > MAX_ENTRY_BYTES || totalUncompressed > MAX_ARCHIVE_EXPANSION_BYTES || (compressed === 0 && uncompressed > 0) || (compressed > 0 && uncompressed / compressed > 500)) bad('3MF_ZIP_LIMIT_EXCEEDED');
    let name: string;
    try { name = utf8.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength)); } catch { bad('3MF_ZIP_NAME_INVALID'); }
    if (!name || name.startsWith('/') || name.includes('\\') || name.split('/').some((part) => part === '..') || names.has(name)) bad('3MF_ZIP_PATH_INVALID');
    names.add(name);
    entries.push({ name, method, flags, compressed, size: uncompressed, crc, offset: localOffset });
    cursor = end;
  }
  return entries;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function inflateBounded(bytes: Uint8Array, entry: ZipEntry, maxBytes: number): Promise<Uint8Array> {
  if (entry.size > maxBytes || entry.compressed > maxBytes || entry.offset + 30 > bytes.length) bad('3MF_METADATA_LIMIT_EXCEEDED');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), local = entry.offset;
  if (view.getUint32(local, true) !== 0x04034b50) bad('3MF_ZIP_LOCAL_HEADER_INVALID');
  const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  const end = start + entry.compressed;
  if (end > bytes.length) bad('3MF_ZIP_ENTRY_INVALID');
  const compressed = bytes.subarray(start, end);
  let result: Uint8Array;
  if (entry.method === 0) result = compressed.slice();
  else {
    const chunks: Uint8Array[] = [];
    let length = 0;
    const inflater = new Inflate((chunk) => {
      length += chunk.length;
      if (length > maxBytes) bad('3MF_METADATA_LIMIT_EXCEEDED');
      chunks.push(chunk.slice());
    });
    inflater.push(compressed, true);
    result = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  }
  if (result.length !== entry.size || crc32(result) !== entry.crc) bad('3MF_METADATA_INTEGRITY_FAILED');
  return result;
}

function attrs(tag: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/g)) {
    values[match[1]] = match[3].replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  }
  return values;
}

function metadata(xml: string, key: string): string | null {
  for (const tag of xml.matchAll(/<metadata\b[^>]*\/?\s*>/gi)) { const a = attrs(tag[0]); if (a.key === key) return a.value ?? null; }
  return null;
}

export type Sliced3MF = {
  kind: 'SLICED';
  printable: true;
  fileName: string;
  printerModelId: string | null;
  projectFilamentCount: number;
  nozzleDiameters: number[];
  plates: Array<{ id: number; name: string; gcodePath: string; estimatedSeconds: number | null; previewPath: string | null; previewDataUrl: string | null; bedType: string | null; warnings: string[]; filaments: Array<{ id: number; trayInfoIdx: string | null; type: string | null; color: string | null; usedGrams: number | null; used: boolean }>; objects: Array<{ identifyId: number; name: string; skipped: boolean }> }>;
};

export async function inspectSliced3MF(fileName: string, bytes: Uint8Array): Promise<Sliced3MF | { kind: 'UNSLICED' | 'UNSUPPORTED'; printable: false; reason: string }> {
  if (!fileName.toLowerCase().endsWith('.gcode.3mf')) return /\.(?:stl|3mf)$/i.test(fileName)
    ? { kind: 'UNSLICED', printable: false, reason: 'SOURCE_MODEL_NOT_SLICED' }
    : { kind: 'UNSUPPORTED', printable: false, reason: 'UNSUPPORTED_FILE_TYPE' };
  const entries = directory(bytes);
  const byName = new Map(entries.map((entry) => [entry.name, entry]));
  const configEntry = byName.get('Metadata/slice_info.config');
  const gcodeEntries = entries.filter(({ name, size }) => /^Metadata\/plate_\d+\.gcode$/i.test(name) && size > 0);
  if (!configEntry || !gcodeEntries.length) return { kind: 'UNSLICED', printable: false, reason: 'SLICED_METADATA_OR_GCODE_MISSING' };
  const xml = utf8.decode(await inflateBounded(bytes, configEntry, MAX_CONFIG_BYTES));
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) bad('3MF_XML_UNSAFE');
  const filamentMaps = [...xml.matchAll(/<metadata\b[^>]*\/?\s*>/gi)].map((m) => attrs(m[0])).filter((a) => a.key === 'filament_maps').map((a) => a.value ?? '');
  const declared = filamentMaps.map((v) => v.trim().split(/[\s,]+/).filter(Boolean).length).filter(Boolean);
  const plateTags = [...xml.matchAll(/<plate\b[^>]*>[\s\S]*?<\/plate>/gi)].map((m) => m[0]);
  if (plateTags.length > 200) bad('3MF_PLATE_COUNT_LIMIT_EXCEEDED');
  const plates = [];
  let totalPreviewBytes = 0;
  for (const [index, section] of plateTags.entries()) {
    const p = attrs(section.match(/<plate\b[^>]*>/i)?.[0] ?? '');
    const tags = [...section.matchAll(/<(?:metadata|filament|object)\b[^>]*\/?\s*>/gi)].map((m) => ({ raw: m[0], a: attrs(m[0]), kind: m[0].slice(1).match(/^(metadata|filament|object)/i)?.[0].toLowerCase() }));
    const get = (key: string) => tags.find((x) => x.kind === 'metadata' && x.a.key === key)?.a.value ?? null;
    // BambuStudio stores plate identity, index, names and filenames as metadata entries,
    // not attributes on <plate>. The 1-based index determines the on-device plate_N path.
    const plateId = Number(get('index') ?? get('plater_id') ?? p.id ?? index + 1);
    if (!Number.isSafeInteger(plateId) || plateId < 1 || plateId > 200) continue;
    const metadataPath = (value: string | null, fallback: string, extensions: string) => {
      if (!value) return fallback;
      const normalized = value.replace(/^\/+/, '');
      return normalized.startsWith('Metadata/') && new RegExp(`^Metadata/[A-Za-z0-9._ -]{1,120}${extensions}$`, 'i').test(normalized) ? normalized : fallback;
    };
    const gcodePath = metadataPath(get('gcode_file'), `Metadata/plate_${plateId}.gcode`, '\\.gcode');
    if (!byName.has(gcodePath)) continue;
    const previewPath = [metadataPath(get('thumbnail_file'), `Metadata/plate_${plateId}.png`, '\\.(?:png|jpe?g)'), `Metadata/plate_${plateId}.png`, `Metadata/plate_${plateId}.jpg`, `Metadata/plate_${plateId}.jpeg`].find((name) => byName.has(name)) ?? null;
    let previewDataUrl: string | null = null;
    if (previewPath && byName.get(previewPath)!.size <= MAX_PREVIEW_BYTES && totalPreviewBytes + byName.get(previewPath)!.size <= MAX_PREVIEW_TOTAL_BYTES) {
      const preview = await inflateBounded(bytes, byName.get(previewPath)!, MAX_PREVIEW_BYTES);
      const isPng = preview.length >= 8 && [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((byte, i) => preview[i] === byte);
      const isJpeg = preview.length >= 3 && preview[0] === 0xff && preview[1] === 0xd8 && preview[2] === 0xff;
      if (isPng || isJpeg) {
        const mime = isPng ? 'image/png' : 'image/jpeg';
        let binary = ''; for (let offset = 0; offset < preview.length; offset += 0x8000) binary += String.fromCharCode(...preview.subarray(offset, offset + 0x8000));
        previewDataUrl = `data:${mime};base64,${btoa(binary)}`;
        totalPreviewBytes += preview.length;
      }
    }
    const filaments = tags.filter((x) => x.kind === 'filament').map(({ a }) => ({
      // The XML id is 1-based; BambuStudio converts it to the 0-based project tool index.
      id: Number(a.id) - 1, trayInfoIdx: a.tray_info_idx || null, type: a.type || null, color: a.color || null,
      usedGrams: Number.isFinite(Number(a.used_g)) ? Number(a.used_g) : null, used: Number(a.used_g ?? 0) > 0 || a.used === '1' || a.used === 'true',
    })).filter((item) => Number.isInteger(item.id) && item.id >= 0);
    const objects = tags.filter((x) => x.kind === 'object').map(({ a }) => ({ identifyId: Number(a.identify_id), name: a.name ?? '', skipped: a.skipped === 'true' })).filter((item) => Number.isSafeInteger(item.identifyId));
    const warnings = tags.filter((x) => x.kind === 'metadata' && /warning/i.test(x.a.key ?? '')).map((x) => x.a.value ?? '').filter(Boolean);
    const seconds = Number(get('prediction')); // Bambu metadata varies; the common print_time key is handled below.
    const printTime = Number(get('print_time') ?? get('estimated_time') ?? (Number.isFinite(seconds) ? seconds : NaN));
    plates.push({ id: plateId, name: p.name || get('plater_name') || get('plate_name') || `Plate ${plateId}`, gcodePath, estimatedSeconds: Number.isFinite(printTime) && printTime > 0 ? printTime : null,
      previewPath, previewDataUrl, bedType: get('bed_type'), warnings, filaments, objects });
  }
  if (!plates.length) return { kind: 'UNSLICED', printable: false, reason: 'NO_VALID_PLATE_GCODE' };
  const nozzleDiameters = [...new Set([...xml.matchAll(/<metadata\b[^>]*\/?\s*>/gi)].map((m) => attrs(m[0])).filter((a) => a.key === 'nozzle_diameters').flatMap((a) => (a.value ?? '').split(/[\s,]+/).map(Number)).filter((n) => Number.isFinite(n) && n > 0))];
  let printerModelId = metadata(xml, 'printer_model_id');
  if (!printerModelId) {
    const projectSettings = byName.get('Metadata/project_settings.config');
    if (projectSettings && projectSettings.size <= MAX_CONFIG_BYTES) {
      try {
        const settings = JSON.parse(utf8.decode(await inflateBounded(bytes, projectSettings, MAX_CONFIG_BYTES)));
        const model = settings.printer_model ?? settings.printer_settings_id ?? settings.printer_model_id;
        if (typeof model === 'string' && model.length <= 160) printerModelId = model;
      } catch (error) {
        // An invalid optional settings entry must not invalidate otherwise valid slice metadata.
        if ((error as any)?.code) throw error;
      }
    }
  }
  const projectFilamentCount = declared.length ? Math.max(...declared) : Math.max(...plates.flatMap((p) => p.filaments.map((f) => f.id + 1)));
  if (!Number.isSafeInteger(projectFilamentCount) || projectFilamentCount < 1 || projectFilamentCount > 32) return { kind: 'UNSUPPORTED', printable: false, reason: 'PROJECT_FILAMENT_COUNT_INVALID' };
  return { kind: 'SLICED', printable: true, fileName, printerModelId, projectFilamentCount, nozzleDiameters, plates };
}

export function resolveAmsMapping(file: Sliced3MF, plateId: number, trays: any[], externalSpool: any) {
  const plate = file.plates.find((item) => item.id === plateId);
  if (!plate) return { ok: false, mapping: [], issues: ['PLATE_NOT_FOUND'] };
  const count = file.projectFilamentCount;
  const mapping = Array.from({ length: count }, () => -1), issues: string[] = [];
  for (const filament of plate.filaments.filter((item) => item.used)) {
    const candidates = [...(trays ?? []).filter((tray: any) => tray.loaded && tray.material && (filament.trayInfoIdx ? tray.trayInfoIdx === filament.trayInfoIdx : String(tray.material).toLowerCase() === String(filament.type ?? '').toLowerCase())),
      ...(externalSpool?.loaded && (filament.trayInfoIdx ? externalSpool.trayInfoIdx === filament.trayInfoIdx : String(externalSpool.material ?? externalSpool.tray_type ?? '').toLowerCase() === String(filament.type ?? '').toLowerCase()) ? [{ ...externalSpool, globalSlot: 254 }] : [])];
    const exact = candidates.filter((tray: any) => !filament.color || String(tray.color ?? tray.tray_color ?? '').replace(/^#/, '').slice(0, 6).toLowerCase() === filament.color.replace(/^#/, '').slice(0, 6).toLowerCase());
    if (exact.length !== 1) { issues.push(exact.length ? `FILAMENT_${filament.id + 1}_AMBIGUOUS` : `FILAMENT_${filament.id + 1}_UNMAPPED`); continue; }
    const target = exact[0];
    if (!Number.isInteger(filament.id) || filament.id < 0 || filament.id >= count) { issues.push(`FILAMENT_${filament.id + 1}_OUT_OF_RANGE`); continue; }
    mapping[filament.id] = Number(target.globalSlot ?? target.slot);
  }
  return { ok: issues.length === 0 && mapping.length === count && mapping.every((slot, i) => slot >= 0 || !plate.filaments.some((f) => f.id === i && f.used)), mapping, issues };
}
