import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile, chmod, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const apiOrigin = process.env.TAIYUE_API_URL;
const connectorHome = process.env.TAIYUE_CONNECTOR_HOME;
const connectorPort = Number(process.env.TAIYUE_LOCAL_CONNECTOR_PORT);
const apiBase = `${apiOrigin}/api/v1`;
const cookieName = '__Host-ty_sid';
let connector;

async function request(method, url, { json, form, cookie } = {}) {
  const headers = { 'x-requested-with': 'taiyue' };
  if (cookie) headers.cookie = `${cookieName}=${cookie}`;
  let body;
  if (json) { headers['content-type'] = 'application/json'; body = JSON.stringify(json); }
  if (form) body = form;
  const response = await fetch(url, { method, headers, body });
  const text = await response.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) throw new Error(`${method} ${url} failed with ${response.status}: ${typeof data === 'string' ? data.slice(0, 200) : JSON.stringify(data)}`);
  return { response, data };
}

function cubeStl() {
  const faces = [
    [[0,0,0],[0,20,0],[20,20,0],[20,0,0]], [[0,0,20],[20,0,20],[20,20,20],[0,20,20]],
    [[0,0,0],[20,0,0],[20,0,20],[0,0,20]], [[0,20,0],[0,20,20],[20,20,20],[20,20,0]],
    [[0,0,0],[0,0,20],[0,20,20],[0,20,0]], [[20,0,0],[20,20,0],[20,20,20],[20,0,20]],
  ];
  const facets = [];
  for (const face of faces) for (const tri of [[face[0], face[1], face[2]], [face[0], face[2], face[3]]]) {
    const a = tri[0], b = tri[1], c = tri[2];
    const u = b.map((v, i) => v - a[i]), v = c.map((n, i) => n - a[i]);
    let normal = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
    const length = Math.hypot(...normal); normal = normal.map((n) => (n / length).toFixed(6));
    facets.push(` facet normal ${normal.join(' ')}\n  outer loop\n${tri.map((p) => `   vertex ${p.join(' ')}`).join('\n')}\n  endloop\n endfacet`);
  }
  return Buffer.from(`solid taiyue-e2e-cube\n${facets.join('\n')}\nendsolid taiyue-e2e-cube\n`);
}

async function login(login, password) {
  const { response, data } = await request('POST', `${apiBase}/auth/login`, { json: { login, password } });
  assert.equal(data.role, login === 'slice-e2e-admin' ? 'ADMIN' : 'TECH');
  const setCookie = response.headers.get('set-cookie') ?? '';
  const match = setCookie.match(new RegExp(`${cookieName}=([^;]+)`));
  assert.ok(match, `login did not set ${cookieName}`);
  return match[1];
}

async function getTechContext(cookie) {
  return (await request('GET', `${apiBase}/tech/slicing/context`, { cookie })).data;
}

try {
  assert.ok(apiOrigin && connectorHome && connectorPort > 0, 'test runner environment is incomplete');
  const adminPassword = 'Local-Only-Slice-Admin-2026';
  await request('POST', `${apiBase}/auth/setup`, { json: {
    token: 'local-slicing-e2e-setup-token', login: 'slice-e2e-admin', displayName: '本地切片验收管理员', password: adminPassword,
  } });
  const adminCookie = await login('slice-e2e-admin', adminPassword);
  await request('PUT', `${apiBase}/admin/settings`, { cookie: adminCookie, json: { printMode: 'MANUAL' } });
  const { data: gateway } = await request('POST', `${apiBase}/admin/gateways`, { cookie: adminCookie, json: { name: '隔离切片验收网关' } });

  const credentialDir = path.join(connectorHome, '.config', 'taiyue-p2s');
  await mkdir(credentialDir, { recursive: true, mode: 0o700 });
  const connectorId = randomUUID();
  const connectorIdPath = path.join(credentialDir, 'connector-id');
  await writeFile(connectorIdPath, `${connectorId}\n`, { mode: 0o600 });
  await chmod(connectorIdPath, 0o600);
  const credentialPath = path.join(credentialDir, 'gateway-credential.json');
  await writeFile(credentialPath, `${JSON.stringify({ connectorId, gatewayId: gateway.id, token: gateway.token })}\n`, { mode: 0o600 });
  await chmod(credentialDir, 0o700); await chmod(credentialPath, 0o600);

  const form = new FormData();
  form.set('title', '合成切片验收立方体'); form.set('category', '摆件'); form.set('licenseNote', '仅限本地合成切片端到端测试'); form.set('gradeBand', 'BOTH');
  form.set('file', new Blob([cubeStl()], { type: 'model/stl' }), 'source.stl');
  const { data: model } = await request('POST', `${apiBase}/admin/models`, { cookie: adminCookie, form });
  assert.equal(model.status, 'READY', 'manual-mode local model fixture should be ready without a printer validation command');

  connector = (await import('node:child_process')).spawn(process.execPath, ['tools/p2s-connection/node-gateway.mjs'], {
    cwd: path.resolve(new URL('..', import.meta.url).pathname),
    env: { ...process.env, HOME: connectorHome, TAIYUE_API_URL: apiOrigin,
      BAMBU_STUDIO_CLI: process.env.BAMBU_STUDIO_CLI || path.join(homedir(), 'Applications/BambuStudio.app/Contents/MacOS/BambuStudio'),
      TAIYUE_LOCAL_CONNECTOR_PORT: String(connectorPort), TAIYUE_CONSOLE_ORIGIN: 'http://localhost:5174' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let connectorOutput = '';
  connector.stdout.on('data', (chunk) => { connectorOutput = `${connectorOutput}${chunk}`.slice(-2000); });
  let connectorErrors = '';
  connector.stderr.on('data', (chunk) => { connectorErrors = `${connectorErrors}${chunk}`.slice(-2000); });
  const techCookie = await login('slice-e2e-tech', 'Local-Only-Slice-Tech-2026');
  let context;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (connector.exitCode !== null) throw new Error(`Node Connector exited early: ${connectorErrors || connectorOutput}`);
    context = await getTechContext(techCookie);
    if (context.gateways.some((item) => item.id === gateway.id && item.online && item.slicerAvailable)) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const readyGateway = context.gateways.find((item) => item.id === gateway.id && item.online && item.slicerAvailable);
  assert.ok(readyGateway, `Connector did not publish an online installed-P2S profile; stdout=${connectorOutput}; stderr=${connectorErrors}`);
  const profile = readyGateway.profiles.find((item) => item.id === '0.4' && item.filaments.length);
  assert.ok(profile, 'installed P2S 0.4 mm profile is missing');

  const { data: job } = await request('POST', `${apiBase}/tech/slicing/jobs`, { cookie: techCookie, json: {
    modelId: model.id, gatewayId: gateway.id, nozzleId: profile.id, filamentId: profile.filaments[0].id,
  } });
  assert.equal(job.status, 'QUEUED');
  const jobDeadline = Date.now() + 180_000;
  let finalJob;
  while (Date.now() < jobDeadline) {
    if (connector.exitCode !== null) throw new Error(`Node Connector exited while slicing: ${connectorErrors}`);
    context = await getTechContext(techCookie);
    finalJob = context.jobs.find((item) => item.id === job.id);
    if (finalJob && ['DONE', 'FAILED', 'UNKNOWN'].includes(finalJob.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  assert.equal(finalJob?.status, 'DONE', `slice job failed: ${finalJob?.errorCode ?? 'timeout'}; ${connectorErrors}`);

  const download = await fetch(`${apiBase}/tech/slicing/jobs/${encodeURIComponent(job.id)}/file`, { headers: { cookie: `${cookieName}=${techCookie}` } });
  assert.equal(download.status, 200, 'TECH could not download the completed same-store slice artifact');
  const bytes = Buffer.from(await download.arrayBuffer());
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.equal(bytes.subarray(0, 2).toString(), 'PK');
  assert.equal(digest, finalJob.outputSha256);
  assert.equal(Number(download.headers.get('content-length')), bytes.length);
  assert.ok(finalJob.metadata?.printerModelId === 'Bambu Lab P2S');
  console.log(`PASS authenticated TECH → signed Gateway → Bambu Studio → R2 → Worker validation → TECH download (${bytes.length} bytes, sha256 ${digest})`);
} finally {
  if (connector && connector.exitCode === null) { connector.kill('SIGTERM'); await new Promise((resolve) => connector.once('exit', resolve)); }
  if (connectorHome) await rm(connectorHome, { recursive: true, force: true });
}
