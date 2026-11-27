import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { locateBambuStudio, readSlicerProfiles, sliceModel, validate3mfContainer, validateStl } from './slicer.mjs';

const roots = new Set();
const VALID_STL = Buffer.from('solid tri\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid tri\n');
function zipOne(name, content = Buffer.from('x'), declaredSize = content.length, { platform = 0, unixMode = 0 } = {}) {
  const fileName = Buffer.from(name), local = Buffer.alloc(30 + fileName.length + content.length);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6);
  local.writeUInt16LE(0, 8); local.writeUInt32LE(content.length, 18); local.writeUInt32LE(content.length, 22);
  local.writeUInt16LE(fileName.length, 26); fileName.copy(local, 30); content.copy(local, 30 + fileName.length);
  const central = Buffer.alloc(46 + fileName.length); central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE((platform << 8) | 20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0, 8); central.writeUInt16LE(0, 10);
  central.writeUInt32LE(content.length, 20); central.writeUInt32LE(declaredSize, 24); central.writeUInt16LE(fileName.length, 28);
  central.writeUInt32LE((unixMode << 16) >>> 0, 38);
  fileName.copy(central, 46);
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10); eocd.writeUInt32LE(central.length, 12); eocd.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, central, eocd]);
}
async function fixture(cliBody = `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const out = args[args.indexOf('--outputdir') + 1];
const name = args[args.indexOf('--export-3mf') + 1];
if (!args.includes('--slice') || args[args.indexOf('--slice') + 1] !== '0') process.exit(2);
writeFileSync(new URL(name, 'file://' + out + '/'), Buffer.from(${JSON.stringify([...zipOne('[Content_Types].xml')])}));
`) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'taiyue-slicer-test-'));
  roots.add(root);
  const cli = path.join(root, 'Contents', 'MacOS', 'BambuStudio');
  const profiles = path.join(root, 'Contents', 'Resources', 'profiles', 'BBL');
  await mkdir(path.dirname(cli), { recursive: true });
  await mkdir(path.join(profiles, 'machine'), { recursive: true });
  await mkdir(path.join(profiles, 'process'), { recursive: true });
  await mkdir(path.join(profiles, 'filament'), { recursive: true });
  await writeFile(cli, cliBody);
  await chmod(cli, 0o700);
  await writeFile(path.join(profiles, 'machine', 'Bambu Lab P2S 0.4 nozzle.json'), '{}');
  await writeFile(path.join(profiles, 'process', '0.20mm Standard @BBL P2S.json'), '{}');
  await writeFile(path.join(profiles, 'filament', 'Generic PLA @BBL P2S.json'), '{}');
  return { root, cli };
}

test.afterEach(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true });
  roots.clear();
});

test('only reports supported, installed P2S nozzle and filament profiles', async () => {
  const { cli } = await fixture();
  assert.equal(await locateBambuStudio([cli]), await realpath(cli));
  assert.deepEqual(await readSlicerProfiles(cli), [{ id: '0.4', label: '0.4 mm', filaments: [{ id: 'Generic PLA @BBL P2S.json', label: 'Generic PLA @BBL P2S' }] }]);
});

test('slices a bounded STL with an argv-only invocation and returns output hash', async () => {
  const { cli } = await fixture();
  const result = await sliceModel({ sourceBytes: VALID_STL, sourceName: 'my model.stl', nozzleId: '0.4', filamentId: 'Generic PLA @BBL P2S.json', cliPath: cli });
  assert.equal(result.fileName, 'my_model.gcode.3mf');
  assert.ok(result.size > 7);
  assert.match(result.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual([...result.bytes.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
});

test('rejects invalid profile IDs and path-like source names before starting a process', async () => {
  const { cli } = await fixture();
  await assert.rejects(sliceModel({ sourceBytes: VALID_STL, sourceName: '../escape.stl', nozzleId: '0.4', filamentId: 'Generic PLA @BBL P2S.json', cliPath: cli }), { code: 'UNSUPPORTED_SOURCE_MODEL' });
  await assert.rejects(sliceModel({ sourceBytes: VALID_STL, sourceName: 'model.stl', nozzleId: '0.4;touch /tmp/pwned', filamentId: 'Generic PLA @BBL P2S.json', cliPath: cli }), { code: 'SLICER_PROFILE_INVALID' });
});

test('enforces one concurrent local slice and releases the slot after completion', async () => {
  const { cli } = await fixture(`#!/usr/bin/env node
await new Promise((resolve) => setTimeout(resolve, 300));
import { writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
writeFileSync(new URL(args[args.indexOf('--export-3mf') + 1], 'file://' + args[args.indexOf('--outputdir') + 1] + '/'), Buffer.from(${JSON.stringify([...zipOne('[Content_Types].xml')])}));
`);
  const first = sliceModel({ sourceBytes: VALID_STL, sourceName: 'model.stl', nozzleId: '0.4', filamentId: 'Generic PLA @BBL P2S.json', cliPath: cli });
  await new Promise((resolve) => setTimeout(resolve, 80));
  await assert.rejects(sliceModel({ sourceBytes: VALID_STL, sourceName: 'model.stl', nozzleId: '0.4', filamentId: 'Generic PLA @BBL P2S.json', cliPath: cli }), { code: 'SLICER_BUSY' });
  await first;
});

test('kills timed-out slicer processes', async () => {
  const { cli } = await fixture(`#!/usr/bin/env node
await new Promise((resolve) => setTimeout(resolve, 5000));
`);
  await assert.rejects(sliceModel({ sourceBytes: VALID_STL, sourceName: 'model.stl', nozzleId: '0.4', filamentId: 'Generic PLA @BBL P2S.json', cliPath: cli, timeoutMs: 1000 }), { code: 'SLICER_TIMEOUT' });
});

test('reports a stable slicer execution failure code when the CLI exits nonzero', async () => {
  const { cli } = await fixture('#!/bin/sh\nexit 23\n');
  await assert.rejects(sliceModel({ sourceBytes: VALID_STL, sourceName: 'model.stl', nozzleId: '0.4', filamentId: 'Generic PLA @BBL P2S.json', cliPath: cli }), { code: 'SLICER_EXECUTION_FAILED' });
});

test('rejects output that does not have a 3MF ZIP signature', async () => {
  const { cli } = await fixture(`#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
writeFileSync(new URL(args[args.indexOf('--export-3mf') + 1], 'file://' + args[args.indexOf('--outputdir') + 1] + '/'), 'not a 3MF');
`);
  await assert.rejects(sliceModel({ sourceBytes: VALID_STL, sourceName: 'model.stl', nozzleId: '0.4', filamentId: 'Generic PLA @BBL P2S.json', cliPath: cli }), { code: 'SLICED_OUTPUT_INVALID' });
});

test('bounds source 3MF expansion and rejects traversal paths before invoking the slicer', async () => {
  assert.deepEqual(validateStl(VALID_STL), { format: 'ascii-stl', triangles: 1 });
  assert.throws(() => validateStl(Buffer.from('solid empty\nendsolid empty')), { code: 'SOURCE_STL_INVALID' });
  assert.deepEqual(validate3mfContainer(zipOne('[Content_Types].xml')), { entries: 1, expandedBytes: 1 });
  assert.throws(() => validate3mfContainer(zipOne('../escape', Buffer.from('x'))), { code: 'SOURCE_3MF_INVALID' });
  assert.throws(() => validate3mfContainer(zipOne('[Content_Types].xml', Buffer.from('x'), 1, { platform: 3, unixMode: 0o120777 })), { code: 'SOURCE_3MF_INVALID' });
  assert.throws(() => validate3mfContainer(zipOne('[Content_Types].xml', Buffer.from('x'), 200 * 1024 * 1024 + 1)), { code: 'SOURCE_3MF_TOO_LARGE' });
  const { cli } = await fixture();
  await assert.rejects(sliceModel({ sourceBytes: Buffer.from('not-a-zip'), sourceName: 'source.3mf', nozzleId: '0.4', filamentId: 'Generic PLA @BBL P2S.json', cliPath: cli }), { code: 'SOURCE_3MF_INVALID' });
});
