import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile, chmod, rm, realpath, symlink, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';

const apiOrigin = process.env.TAIYUE_API_URL;
const connectorHome = process.env.TAIYUE_CONNECTOR_HOME;
const connectorPort = Number(process.env.TAIYUE_LOCAL_CONNECTOR_PORT);
const localStateDir = process.env.TAIYUE_LOCAL_STATE_DIR;
const repoDir = process.env.TAIYUE_REPO_DIR;
const apiBase = `${apiOrigin}/api/v1`;
const cookieName = '__Host-ty_sid';
const consoleOrigin = 'http://localhost:5174';
let connector;
let connectorOutput = '';
let connectorErrors = '';

async function request(method, url, { json, form, cookie, idempotencyKey } = {}) {
  const headers = { 'x-requested-with': 'taiyue' };
  if (cookie) headers.cookie = `${cookieName}=${cookie}`;
  if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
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

async function localConnectorRequest(host, { origin = consoleOrigin, bootstrap = true } = {}) {
  const headers = { origin };
  if (bootstrap) headers['x-taiyue-bootstrap'] = '1';
  return fetch(`http://${host}:${connectorPort}/health`, { headers });
}

async function waitForTerminalJob(cookie, jobId, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (connector.exitCode !== null) throw new Error(`Node Connector exited while slicing: ${connectorErrors || connectorOutput}`);
    const context = await getTechContext(cookie);
    const job = context.jobs.find((item) => item.id === jobId);
    if (job && ['DONE', 'FAILED', 'UNKNOWN'].includes(job.status)) return job;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  return null;
}

async function waitForInvocationCount(logPath, count, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { if ((await readFile(logPath, 'utf8')).trim().split('\n').length >= count) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Bambu Studio wrapper did not reach invocation ${count}`);
}

async function waitForCompletionCount(logPath, count, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { if ((await readFile(logPath, 'utf8')).trim().split('\n').filter(Boolean).length >= count) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Bambu Studio wrapper did not finish invocation ${count}`);
}

try {
  assert.ok(apiOrigin && connectorHome && connectorPort > 0 && localStateDir && repoDir, 'test runner environment is incomplete');
  const adminPassword = 'Local-Only-Slice-Admin-2026';
  await request('POST', `${apiBase}/auth/setup`, { json: {
    token: 'local-slicing-e2e-setup-token', login: 'slice-e2e-admin', displayName: '本地切片验收管理员', password: adminPassword,
  } });
  const adminCookie = await login('slice-e2e-admin', adminPassword);
  await request('PUT', `${apiBase}/admin/settings`, { cookie: adminCookie, json: { printMode: 'MANUAL' } });
  const { data: gateway } = await request('POST', `${apiBase}/admin/gateways`, { cookie: adminCookie, json: { name: '隔离切片验收网关' } });

  const realCliPath = await realpath(process.env.BAMBU_STUDIO_CLI || path.join(homedir(), 'Applications/BambuStudio.app/Contents/MacOS/BambuStudio'));
  const fixtureApp = path.join(connectorHome, 'bambu-studio-fixture', 'Contents');
  const fixtureCli = path.join(fixtureApp, 'MacOS', 'BambuStudio');
  const fixtureProfiles = path.join(fixtureApp, 'Resources', 'profiles', 'BBL');
  const failureMarker = path.join(connectorHome, 'force-slicer-failure');
  const holdMarker = path.join(connectorHome, 'hold-slicer');
  const invocationLog = path.join(connectorHome, 'slicer-invocations.log');
  const completionLog = path.join(connectorHome, 'slicer-completions.log');
  await mkdir(path.dirname(fixtureCli), { recursive: true, mode: 0o700 });
  await mkdir(path.dirname(fixtureProfiles), { recursive: true, mode: 0o700 });
  await symlink(path.resolve(path.dirname(realCliPath), '../Resources/profiles/BBL'), fixtureProfiles);
  const quoteShell = (value) => `'${value.replaceAll("'", "'\\''")}'`;
  await writeFile(fixtureCli, `#!/bin/sh\nprintf 'invoked\\n' >> ${quoteShell(invocationLog)}\nif [ -f ${quoteShell(failureMarker)} ]; then exit 23; fi\nwhile [ -f ${quoteShell(holdMarker)} ]; do sleep 0.1; done\n${quoteShell(realCliPath)} "$@"\nstatus=$?\nprintf 'completed\\n' >> ${quoteShell(completionLog)}\nexit "$status"\n`, { mode: 0o700 });
  await chmod(fixtureCli, 0o700);
  await writeFile(failureMarker, 'intentional isolated test failure\n', { mode: 0o600 });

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
      BAMBU_STUDIO_CLI: fixtureCli,
      TAIYUE_LOCAL_CONNECTOR_PORT: String(connectorPort), TAIYUE_CONSOLE_ORIGIN: consoleOrigin },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  connector.stdout.on('data', (chunk) => { connectorOutput = `${connectorOutput}${chunk}`.slice(-2000); });
  connector.stderr.on('data', (chunk) => { connectorErrors = `${connectorErrors}${chunk}`.slice(-2000); });

  const connectorReadyDeadline = Date.now() + 10_000;
  let localHealth;
  while (Date.now() < connectorReadyDeadline) {
    if (connector.exitCode !== null) throw new Error(`Node Connector exited before local API check: ${connectorErrors || connectorOutput}`);
    try {
      localHealth = await localConnectorRequest('localhost');
      if (localHealth.status !== 404) break;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(localHealth?.status, 200, 'the exact console Origin/Host and bootstrap marker should access local health');
  assert.equal(localHealth.headers.get('access-control-allow-origin'), consoleOrigin);
  assert.equal((await localHealth.json()).registered, true, 'the isolated credential fixture should be loaded');
  const wrongOrigin = await localConnectorRequest('localhost', { origin: 'https://attacker.example' });
  assert.equal(wrongOrigin.status, 403, 'a different web Origin must not access the local Connector');
  assert.equal((await wrongOrigin.json()).code, 'LOCAL_ORIGIN_REJECTED');
  const wrongHost = await localConnectorRequest('127.0.0.1');
  assert.equal(wrongHost.status, 403, 'an alternate Host header must not access the local Connector');
  assert.equal((await wrongHost.json()).code, 'LOCAL_ORIGIN_REJECTED');
  const missingBootstrap = await localConnectorRequest('localhost', { bootstrap: false });
  assert.equal(missingBootstrap.status, 403, 'requests without the bootstrap marker must be rejected');
  assert.equal((await missingBootstrap.json()).code, 'LOCAL_REQUEST_REJECTED');
  const hostilePreflight = await fetch(`http://localhost:${connectorPort}/bootstrap`, {
    method: 'OPTIONS', headers: { origin: 'https://attacker.example', 'access-control-request-method': 'GET', 'access-control-request-headers': 'x-taiyue-bootstrap' },
  });
  assert.equal(hostilePreflight.status, 403, 'private-network preflight from a different Origin must be rejected');
  console.log('PASS local Connector binds behind loopback and rejects hostile Origin, alternate Host, missing bootstrap marker, and hostile preflight');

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

  const printer = (await request('POST', `${apiBase}/admin/printers`, { cookie: adminCookie, json: {
    name: '隔离诊断设备', serial: 'NOT-A-REAL-PRINTER', lanIp: '192.0.2.44', accessCode: 'synthetic-only', driver: 'LAN', gatewayId: gateway.id,
  } })).data;
  const adminDeviceAccess = await fetch(`${apiBase}/tech/devices/${encodeURIComponent(printer.id)}/diagnostics`, { headers: { cookie: `${cookieName}=${adminCookie}` } });
  assert.equal(adminDeviceAccess.status, 403, 'ADMIN must not access the TECH-only device diagnostics API');
  const filesUrl = `${apiBase}/tech/devices/${encodeURIComponent(printer.id)}/files`;
  const adminFilesAccess = await fetch(filesUrl, { headers: { cookie: `${cookieName}=${adminCookie}` } });
  assert.equal(adminFilesAccess.status, 403, 'ADMIN must not access the TECH-only device file API');
  const nativeUrl = `${apiBase}/tech/devices/${encodeURIComponent(printer.id)}/native-operations`;
  const adminNativeAccess = await fetch(nativeUrl, { headers: { cookie: `${cookieName}=${adminCookie}` } });
  assert.equal(adminNativeAccess.status, 403, 'ADMIN must not access the TECH-only native operation API');
  const emptyNative = (await request('GET', nativeUrl, { cookie: techCookie })).data;
  assert.equal(emptyNative.operations.length, 0);
  const trialPreflight = (await request('POST', `${apiBase}/tech/devices/${encodeURIComponent(printer.id)}/trial-preflight`, { cookie: techCookie, json: { fileName: 'missing.gcode.3mf', plateId: 1 } })).data;
  assert.equal(trialPreflight.ready, false, 'trial preflight must fail closed for a synthetic printer with no verified file or fresh telemetry');
  assert.ok(trialPreflight.checks.some((item) => item.id === 'telemetry' && item.ok === false));
  assert.ok(trialPreflight.checks.some((item) => item.id === 'file' && item.ok === false));
  const refusedTrial = await fetch(`${apiBase}/tech/devices/${encodeURIComponent(printer.id)}/trial-start`, {
    method: 'POST', headers: { cookie: `${cookieName}=${techCookie}`, 'x-requested-with': 'taiyue', 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify({ fileName: 'missing.gcode.3mf', plateId: 1, onsiteConfirmed: false, bedCleared: false, testFileConfirmed: false, reason: '' }),
  });
  assert.equal(refusedTrial.status, 422, 'trial start must require onsite confirmations before any gateway command');
  assert.equal((await refusedTrial.json()).code, 'TRIAL_CONFIRMATION_REQUIRED');
  const refusedControl = await fetch(`${apiBase}/tech/devices/${encodeURIComponent(printer.id)}/native-operations/not-a-trial/control`, {
    method: 'POST', headers: { cookie: `${cookieName}=${techCookie}`, 'x-requested-with': 'taiyue', 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify({ action: 'stop', onsiteConfirmed: false, reason: '' }),
  });
  assert.equal(refusedControl.status, 422, 'native control must require onsite authorization before a command');
  assert.equal((await refusedControl.json()).code, 'NATIVE_CONTROL_CONFIRMATION_REQUIRED');
  const refusedSpeed = await fetch(`${nativeUrl}/not-a-trial/control`, {
    method: 'POST', headers: { cookie: `${cookieName}=${techCookie}`, 'x-requested-with': 'taiyue', 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify({ action: 'speed', level: 3, onsiteConfirmed: false, reason: 'isolated gate check' }),
  });
  assert.equal(refusedSpeed.status, 422, 'speed control must require onsite authorization before a command');
  assert.equal((await refusedSpeed.json()).code, 'NATIVE_CONTROL_CONFIRMATION_REQUIRED');
  const invalidSpeed = await fetch(`${nativeUrl}/not-a-trial/control`, {
    method: 'POST', headers: { cookie: `${cookieName}=${techCookie}`, 'x-requested-with': 'taiyue', 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify({ action: 'speed', level: 5, onsiteConfirmed: true, reason: 'isolated validation check' }),
  });
  assert.equal(invalidSpeed.status, 422, 'speed control must reject unsupported levels before device lookup');
  assert.equal((await invalidSpeed.json()).code, 'NATIVE_SPEED_LEVEL_INVALID');
  console.log('PASS TECH-only native operation scope and onsite confirmation gates; no native command dispatched');
  const filesStatus = (await request('GET', filesUrl, { cookie: techCookie })).data;
  assert.equal(filesStatus.canList, false, 'file listing must be disabled without fresh telemetry and a passed FTPS probe');
  assert.match(filesStatus.blockedReason, /遥测/);
  const refusedList = await fetch(`${filesUrl}/list`, { method: 'POST', headers: { cookie: `${cookieName}=${techCookie}`, 'x-requested-with': 'taiyue', 'content-type': 'application/json' }, body: '{}' });
  assert.equal(refusedList.status, 409, 'file listing must fail closed before a real or synthetic device contact');
  const refusedForm = new FormData();
  refusedForm.set('file', new Blob(['not a real model'], { type: 'application/octet-stream' }), 'sample.gcode.3mf');
  refusedForm.set('onsiteConfirmed', 'false');
  const refusedUpload = await fetch(`${filesUrl}/upload`, { method: 'POST', headers: { cookie: `${cookieName}=${techCookie}`, 'x-requested-with': 'taiyue', 'idempotency-key': randomUUID() }, body: refusedForm });
  const refusedUploadBody = await refusedUpload.json();
  assert.equal(refusedUpload.status, 422);
  assert.equal(refusedUploadBody.code, 'ONSITE_CONFIRMATION_REQUIRED');
  console.log('PASS TECH-only printer file API and fail-closed FTPS/onsite authorization gates; no device file command dispatched');
  const diagnosticUrl = `${apiBase}/tech/devices/${encodeURIComponent(printer.id)}/diagnostics`;
  const diagnosticKey = randomUUID();
  const diagnostic = (await request('POST', diagnosticUrl, { cookie: techCookie, json: {}, idempotencyKey: diagnosticKey })).data;
  assert.equal(diagnostic.status, 'QUEUED');
  const diagnosticReplay = (await request('POST', diagnosticUrl, { cookie: techCookie, json: {}, idempotencyKey: diagnosticKey })).data;
  assert.equal(diagnosticReplay.id, diagnostic.id, 'replayed diagnostic request must return the original operation');
  let diagnosticResult;
  const diagnosticDeadline = Date.now() + 10_000;
  while (Date.now() < diagnosticDeadline) {
    diagnosticResult = (await request('GET', `${apiBase}/tech/devices/${encodeURIComponent(printer.id)}/diagnostics`, { cookie: techCookie })).data.tests[0];
    if (diagnosticResult && ['PASS', 'FAIL', 'TIMEOUT'].includes(diagnosticResult.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(diagnosticResult?.status, 'FAIL', `the synthetic, non-allowlisted printer must fail closed: ${JSON.stringify(diagnosticResult)}`);
  assert.equal(diagnosticResult?.errorCode, 'P2S_NOT_CONFIGURED');
  assert.equal(diagnosticResult?.network, 'NOT_TESTED');
  console.log('PASS unified TECH-only printer diagnostics queue, status, non-allowlisted synthetic target, and ADMIN denial');

  const profile = readyGateway.profiles.find((item) => item.id === '0.4' && item.filaments.length);
  assert.ok(profile, 'installed P2S 0.4 mm profile is missing');

  const { data: failedAttempt } = await request('POST', `${apiBase}/tech/slicing/jobs`, { cookie: techCookie, json: {
    modelId: model.id, gatewayId: gateway.id, nozzleId: profile.id, filamentId: profile.filaments[0].id,
  } });
  assert.equal(failedAttempt.status, 'QUEUED');
  const failedJob = await waitForTerminalJob(techCookie, failedAttempt.id, 60_000);
  assert.equal(failedJob?.status, 'FAILED', `intentional slicer failure was not recorded: ${JSON.stringify(failedJob)}`);
  assert.equal(failedJob.errorCode, 'SLICER_EXECUTION_FAILED', `unexpected isolated CLI failure mapping; Connector diagnostics: ${connectorErrors}`);
  const failureDiagnostic = connectorErrors.match(/Local slice operation failed \(([A-Z][A-Z0-9_]*|[A-Za-z][A-Za-z0-9]*)\)\./)?.[0];
  assert.equal(failureDiagnostic, 'Local slice operation failed (SLICER_EXECUTION_FAILED).', `Connector did not emit the expected sanitized failure diagnostic: ${connectorErrors}`);
  assert.equal((await readFile(invocationLog, 'utf8')).trim().split('\n').length, 1, 'first failed job did not invoke the intentional CLI failure fixture');
  const failedDownload = await fetch(`${apiBase}/tech/slicing/jobs/${encodeURIComponent(failedAttempt.id)}/file`, { headers: { cookie: `${cookieName}=${techCookie}` } });
  assert.equal(failedDownload.status, 404, 'failed slicing attempt exposed a downloadable output');

  await rm(failureMarker, { force: true });
  await writeFile(holdMarker, 'hold until stale-job timeout is observed\n', { mode: 0o600 });
  const { data: staleAttempt } = await request('POST', `${apiBase}/tech/slicing/jobs`, { cookie: techCookie, json: {
    modelId: model.id, gatewayId: gateway.id, nozzleId: profile.id, filamentId: profile.filaments[0].id,
  } });
  await waitForInvocationCount(invocationLog, 2);
  const backdate = spawnSync('pnpm', ['exec', 'wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', localStateDir,
    '--command', `UPDATE model_slice_jobs SET updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-13 minutes') WHERE id='${staleAttempt.id}' AND status='RUNNING'; UPDATE gateway_commands SET sent_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-13 minutes') WHERE id='${staleAttempt.id}' AND status='SENT';`],
  { cwd: path.join(repoDir, 'apps/api'), encoding: 'utf8' });
  assert.equal(backdate.status, 0, `could not backdate isolated D1 slice job: ${backdate.stderr}`);
  const { data: timeoutDiagnostic } = await request('POST', diagnosticUrl, { cookie: techCookie, json: {}, idempotencyKey: randomUUID() });
  assert.equal(timeoutDiagnostic.status, 'QUEUED');
  let staleJob;
  const staleDeadline = Date.now() + 10_000;
  while (Date.now() < staleDeadline) {
    staleJob = (await getTechContext(techCookie)).jobs.find((item) => item.id === staleAttempt.id);
    if (staleJob?.status === 'UNKNOWN') break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(staleJob?.status, 'UNKNOWN', `StoreHub did not expire the stale RUNNING slice job: ${JSON.stringify(staleJob)}`);
  assert.equal(staleJob.errorCode, 'SLICE_RESULT_UNKNOWN');
  const commandState = spawnSync('pnpm', ['exec', 'wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', localStateDir,
    '--command', `SELECT status FROM gateway_commands WHERE id='${staleAttempt.id}';`],
  { cwd: path.join(repoDir, 'apps/api'), encoding: 'utf8' });
  assert.equal(commandState.status, 0, `could not read isolated D1 command status: ${commandState.stderr}`);
  assert.match(commandState.stdout, /EXPIRED/, 'stale local slice command should expire, never replay');
  const staleDownload = await fetch(`${apiBase}/tech/slicing/jobs/${encodeURIComponent(staleAttempt.id)}/file`, { headers: { cookie: `${cookieName}=${techCookie}` } });
  assert.equal(staleDownload.status, 404, 'UNKNOWN slicing attempt exposed output');
  await rm(holdMarker, { force: true });
  await waitForCompletionCount(completionLog, 1);
  await new Promise((resolve) => setTimeout(resolve, 500));
  const lateJob = (await getTechContext(techCookie)).jobs.find((item) => item.id === staleAttempt.id);
  assert.equal(lateJob?.status, 'UNKNOWN', 'late slicer result must not revive an expired job');
  assert.equal((await readFile(invocationLog, 'utf8')).trim().split('\n').length, 2, 'the expired job must not be replayed');
  console.log('PASS StoreHub expires a backdated RUNNING slice command in isolated D1; late Connector result cannot revive or expose it');

  const { data: job } = await request('POST', `${apiBase}/tech/slicing/jobs`, { cookie: techCookie, json: {
    modelId: model.id, gatewayId: gateway.id, nozzleId: profile.id, filamentId: profile.filaments[0].id,
  } });
  assert.equal(job.status, 'QUEUED');
  const finalJob = await waitForTerminalJob(techCookie, job.id, 180_000);
  assert.equal(finalJob?.status, 'DONE', `slice job failed: ${finalJob?.errorCode ?? 'timeout'}; ${connectorErrors}`);
  assert.equal((await readFile(invocationLog, 'utf8')).trim().split('\n').length, 3, 'successful retry did not invoke the real Bambu Studio CLI wrapper exactly once');

  const download = await fetch(`${apiBase}/tech/slicing/jobs/${encodeURIComponent(job.id)}/file`, { headers: { cookie: `${cookieName}=${techCookie}` } });
  assert.equal(download.status, 200, 'TECH could not download the completed same-store slice artifact');
  const bytes = Buffer.from(await download.arrayBuffer());
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.equal(bytes.subarray(0, 2).toString(), 'PK');
  assert.equal(digest, finalJob.outputSha256);
  assert.equal(Number(download.headers.get('content-length')), bytes.length);
  assert.ok(finalJob.metadata?.printerModelId === 'Bambu Lab P2S');
  console.log(`PASS isolated slicer failure (${failureDiagnostic}) → FAILED/no download → retry with Bambu Studio → verified TECH download (${bytes.length} bytes, sha256 ${digest})`);
} finally {
  if (connector && connector.exitCode === null) { connector.kill('SIGTERM'); await new Promise((resolve) => connector.once('exit', resolve)); }
  if (connectorHome) await rm(connectorHome, { recursive: true, force: true });
}
