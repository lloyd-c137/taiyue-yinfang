import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { access, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { homedir, tmpdir } from 'node:os';

export const MAX_SLICE_SOURCE_BYTES = 90 * 1024 * 1024;
export const MAX_SLICE_OUTPUT_BYTES = 24 * 1024 * 1024;
export const MAX_3MF_UNPACKED_BYTES = 200 * 1024 * 1024;
export const SLICE_TIMEOUT_MS = 10 * 60_000;

const PROFILE_FILES = [
  { nozzle: '0.2', machine: 'Bambu Lab P2S 0.2 nozzle.json', process: '0.10mm Standard @BBL P2S 0.2 nozzle.json' },
  { nozzle: '0.4', machine: 'Bambu Lab P2S 0.4 nozzle.json', process: '0.20mm Standard @BBL P2S.json' },
  { nozzle: '0.6', machine: 'Bambu Lab P2S 0.6 nozzle.json', process: '0.30mm Standard @BBL P2S 0.6 nozzle.json' },
  { nozzle: '0.8', machine: 'Bambu Lab P2S 0.8 nozzle.json', process: '0.40mm Standard @BBL P2S 0.8 nozzle.json' },
];
const FILAMENT_BASES = ['Generic PLA', 'Bambu PLA Basic'];
const candidates = () => [process.env.BAMBU_STUDIO_CLI,
  '/Applications/BambuStudio.app/Contents/MacOS/BambuStudio',
  path.join(homedir(), 'Applications/BambuStudio.app/Contents/MacOS/BambuStudio')].filter(Boolean);

let activeSlices = 0;

function fail(code) { throw Object.assign(new Error(code), { code }); }

export async function locateBambuStudio(candidatePaths = candidates()) {
  for (const candidate of candidatePaths) {
    try {
      const resolved = await realpath(candidate);
      const info = await lstat(resolved);
      if (info.isFile()) { await access(resolved); return resolved; }
    } catch { /* try the next known installation path */ }
  }
  return null;
}

function profileRoot(cliPath) {
  return path.resolve(path.dirname(cliPath), '../Resources/profiles/BBL');
}

export async function readSlicerProfiles(cliPath) {
  if (!cliPath) return [];
  const root = profileRoot(cliPath);
  const machineDir = path.join(root, 'machine');
  const processDir = path.join(root, 'process');
  const filamentDir = path.join(root, 'filament');
  const profiles = [];
  for (const item of PROFILE_FILES) {
    const machine = path.join(machineDir, item.machine);
    const processFile = path.join(processDir, item.process);
    try { await access(machine); await access(processFile); } catch { continue; }
    const filaments = [];
    for (const base of FILAMENT_BASES) {
      const name = `${base} @BBL P2S${item.nozzle === '0.4' ? '' : ` ${item.nozzle} nozzle`}.json`;
      try { await access(path.join(filamentDir, name)); filaments.push({ id: name, label: name.replace(/\.json$/i, '') }); } catch {}
    }
    if (filaments.length) profiles.push({ id: item.nozzle, label: `${item.nozzle} mm`, filaments });
  }
  return profiles;
}

function internalProfile(cliPath, nozzleId, filamentId) {
  const item = PROFILE_FILES.find((profile) => profile.nozzle === nozzleId);
  if (!item || typeof filamentId !== 'string') fail('SLICER_PROFILE_INVALID');
  const filamentName = `${FILAMENT_BASES.find((base) => filamentId.startsWith(`${base} @BBL P2S`)) ?? ''}`;
  const expectedFilament = `${filamentName} @BBL P2S${nozzleId === '0.4' ? '' : ` ${nozzleId} nozzle`}.json`;
  if (!filamentName || filamentId !== expectedFilament) fail('SLICER_PROFILE_INVALID');
  const root = profileRoot(cliPath);
  const machine = path.join(root, 'machine', item.machine);
  const processFile = path.join(root, 'process', item.process);
  const filament = path.join(root, 'filament', expectedFilament);
  return { machine, processFile, filament };
}

function runCli(cliPath, args, { cwd, profileDir, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(cliPath, args, { shell: false, windowsHide: true, cwd,
      env: { PATH: process.env.PATH ?? '', HOME: profileDir, TMPDIR: cwd, LANG: 'en_US.UTF-8' },
      stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '', settled = false;
    const finish = (error, result) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(result); };
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(Object.assign(new Error('SLICER_TIMEOUT'), { code: 'SLICER_TIMEOUT' })); }, timeoutMs);
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-2000); });
    child.once('error', (error) => finish(Object.assign(new Error(error.code || 'SLICER_START_FAILED'), { code: error.code || 'SLICER_START_FAILED' })));
    child.once('close', (code) => finish(null, { code, stderr }));
  });
}

/** Reject ZIP64, path traversal, malformed local records and excessive 3MF expansion before the slicer sees a file. */
export function validate3mfContainer(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length < 22 || b.readUInt32LE(0) !== 0x04034b50) fail('SOURCE_3MF_INVALID');
  const min = Math.max(0, b.length - 65_557);
  let eocd = -1;
  for (let i = b.length - 22; i >= min; i--) if (b.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0 || eocd + 22 + b.readUInt16LE(eocd + 20) !== b.length) fail('SOURCE_3MF_INVALID');
  const disk = b.readUInt16LE(eocd + 4), centralDisk = b.readUInt16LE(eocd + 6);
  const countDisk = b.readUInt16LE(eocd + 8), count = b.readUInt16LE(eocd + 10);
  const centralSize = b.readUInt32LE(eocd + 12), centralOffset = b.readUInt32LE(eocd + 16);
  if (disk || centralDisk || countDisk !== count || count === 0xffff || count > 2000 || centralOffset + centralSize !== eocd) fail('SOURCE_3MF_INVALID');
  let cursor = centralOffset, expanded = 0;
  const names = new Set();
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > eocd || b.readUInt32LE(cursor) !== 0x02014b50) fail('SOURCE_3MF_INVALID');
    const method = b.readUInt16LE(cursor + 10), compressed = b.readUInt32LE(cursor + 20), size = b.readUInt32LE(cursor + 24);
    const nameLen = b.readUInt16LE(cursor + 28), extraLen = b.readUInt16LE(cursor + 30), commentLen = b.readUInt16LE(cursor + 32);
    const localOffset = b.readUInt32LE(cursor + 42), end = cursor + 46 + nameLen + extraLen + commentLen;
    if (end > eocd || ![0, 8].includes(method) || size === 0xffffffff || compressed === 0xffffffff || localOffset + 30 > centralOffset) fail('SOURCE_3MF_INVALID');
    const flags = b.readUInt16LE(cursor + 8);
    if ((flags & 0x0041) !== 0 || (method === 0 && (flags & 0x0006) !== 0)) fail('SOURCE_3MF_INVALID');
    const name = b.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    const platform = b.readUInt16LE(cursor + 4) >>> 8;
    const unixMode = b.readUInt32LE(cursor + 38) >>> 16;
    const fileType = unixMode & 0o170000;
    if (!name || name.includes('\0') || name.startsWith('/') || name.includes('\\') || name.split('/').some((part) => part === '..' || part === '.') || names.has(name) ||
        (platform === 3 && fileType !== 0 && fileType !== 0o100000 && fileType !== 0o040000)) fail('SOURCE_3MF_INVALID');
    names.add(name);
    if (b.readUInt32LE(localOffset) !== 0x04034b50 || b.readUInt16LE(localOffset + 6) !== flags || b.readUInt16LE(localOffset + 8) !== method) fail('SOURCE_3MF_INVALID');
    const localNameLen = b.readUInt16LE(localOffset + 26), localExtraLen = b.readUInt16LE(localOffset + 28);
    const localName = b.subarray(localOffset + 30, localOffset + 30 + localNameLen).toString('utf8');
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    if (localName !== name || dataStart + compressed > centralOffset) fail('SOURCE_3MF_INVALID');
    expanded += size;
    if (expanded > MAX_3MF_UNPACKED_BYTES) fail('SOURCE_3MF_TOO_LARGE');
    cursor = end;
  }
  if (cursor !== centralOffset + centralSize || !names.has('[Content_Types].xml')) fail('SOURCE_3MF_INVALID');
  return { entries: count, expandedBytes: expanded };
}

export function validateStl(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length >= 84) {
    const triangles = b.readUInt32LE(80);
    if (triangles > 0 && triangles <= 2_000_000 && 84 + triangles * 50 === b.length) return { format: 'binary-stl', triangles };
  }
  const text = b.toString('utf8');
  if (!/^\s*solid\b/i.test(text) || !/endsolid(?:\s|$)/i.test(text) || /\uFFFD/.test(text)) fail('SOURCE_STL_INVALID');
  const triangles = (text.match(/\bfacet\s+normal\b/gi) ?? []).length;
  const vertices = (text.match(/\bvertex\s+[-+0-9.eE]+\s+[-+0-9.eE]+\s+[-+0-9.eE]+\b/gi) ?? []).length;
  if (!triangles || triangles > 2_000_000 || vertices !== triangles * 3 || (text.match(/\bendfacet\b/gi) ?? []).length !== triangles) fail('SOURCE_STL_INVALID');
  return { format: 'ascii-stl', triangles };
}

/** Execute a pinned P2S profile without shell interpolation, in an isolated temp directory. */
export async function sliceModel({ sourceBytes, sourceName, nozzleId, filamentId, cliPath, timeoutMs = SLICE_TIMEOUT_MS }) {
  if (activeSlices) fail('SLICER_BUSY');
  if (!(sourceBytes instanceof Uint8Array) || sourceBytes.byteLength < 1 || sourceBytes.byteLength > MAX_SLICE_SOURCE_BYTES) fail('SOURCE_SIZE_INVALID');
  if (typeof sourceName !== 'string' || !/^[^/\\\0\r\n]{1,160}\.(?:stl|3mf)$/i.test(sourceName) || /\.gcode\.3mf$/i.test(sourceName)) fail('UNSUPPORTED_SOURCE_MODEL');
  if (/\.3mf$/i.test(sourceName)) validate3mfContainer(sourceBytes);
  else validateStl(sourceBytes);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > SLICE_TIMEOUT_MS) fail('SLICER_TIMEOUT_INVALID');
  activeSlices++;
  let work;
  try {
    const cli = cliPath ? await locateBambuStudio([cliPath]) : await locateBambuStudio();
    if (!cli) fail('BAMBU_STUDIO_NOT_INSTALLED');
    const profile = internalProfile(cli, nozzleId, filamentId);
    for (const file of [profile.machine, profile.processFile, profile.filament]) await access(file);
    work = await mkdtemp(path.join(tmpdir(), 'taiyue-p2s-slice-'));
    const input = path.join(work, `source.${sourceName.toLowerCase().endsWith('.stl') ? 'stl' : '3mf'}`);
    const outputDir = path.join(work, 'out');
    const profileDir = path.join(work, 'profile');
    await mkdir(outputDir, { mode: 0o700 });
    await mkdir(profileDir, { mode: 0o700 });
    await writeFile(input, sourceBytes, { mode: 0o600, flag: 'wx' });
    const basename = path.basename(sourceName).replace(/\.(?:stl|3mf)$/i, '').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 72) || 'model';
    const outputName = `${basename}.gcode.3mf`;
    const result = await runCli(cli, ['--datadir', profileDir, '--load-settings', `${profile.machine};${profile.processFile}`,
      '--load-filaments', profile.filament, '--slice', '0', '--outputdir', outputDir, '--export-3mf', outputName, input],
    { cwd: work, profileDir, timeoutMs });
    if (result.code !== 0) fail('SLICER_EXECUTION_FAILED');
    const outputPath = path.join(outputDir, outputName);
    const info = await lstat(outputPath).catch(() => null);
    if (!info?.isFile() || info.isSymbolicLink() || info.size < 4 || info.size > MAX_SLICE_OUTPUT_BYTES) fail('SLICED_OUTPUT_SIZE_INVALID');
    const outputBytes = await readFile(outputPath);
    if (outputBytes[0] !== 0x50 || outputBytes[1] !== 0x4b) fail('SLICED_OUTPUT_INVALID');
    validate3mfContainer(outputBytes);
    return { fileName: outputName, bytes: outputBytes, size: outputBytes.byteLength,
      sha256: createHash('sha256').update(outputBytes).digest('hex') };
  } finally {
    if (work) await rm(work, { recursive: true, force: true }).catch(() => undefined);
    activeSlices--;
  }
}
