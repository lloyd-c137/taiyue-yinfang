import { createHmac, createHash, randomUUID, randomBytes, generateKeyPairSync, privateDecrypt, constants, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { createWriteStream } from 'node:fs';
import { finished } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, writeFile, chmod, rename } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { stdout } from 'node:process';
import WebSocket from 'ws';
import { P2SClient, probeTcp, verifyTls } from './client.mjs';
import { P2SFTPS } from './ftps.mjs';

const api = new URL(process.env.TAIYUE_API_URL || 'http://localhost:8787');
if (!['http:', 'https:'].includes(api.protocol) || api.username || api.password || api.search || api.hash) throw new Error('TAIYUE_API_URL must be a plain HTTP(S) origin.');
const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(api.hostname);
if (!isLoopback && api.protocol !== 'https:') throw new Error('Non-local Gateway API connections require HTTPS.');
const connectorDirectory = path.resolve(path.join(homedir(), '.config/taiyue-p2s'));
const connectorIdFile = path.join(connectorDirectory, 'connector-id');
const gatewayCredentialFile = path.join(connectorDirectory, 'gateway-credential.json');
const connectorPort = Number(process.env.TAIYUE_LOCAL_CONNECTOR_PORT || 8788);
const consoleOrigin = process.env.TAIYUE_CONSOLE_ORIGIN || 'http://localhost:5174';
const allowed = new Set((process.env.TAIYUE_P2S_ALLOWED_IPS || '').split(',').map((x) => x.trim()).filter(Boolean));
const bambuStudioCandidates = [process.env.BAMBU_STUDIO_CLI, '/Applications/BambuStudio.app/Contents/MacOS/BambuStudio', path.join(homedir(), 'Applications/BambuStudio.app/Contents/MacOS/BambuStudio')].filter(Boolean);
const devices = new Map();
let token;
let connectorId;
let socket;
let stopping = false;
let retry = 1000;
const pendingBootstraps = new Map();
let localServer;

async function ensureCredentialDirectory() {
  await mkdir(connectorDirectory, { recursive: true, mode: 0o700 });
  await chmod(connectorDirectory, 0o700);
}

async function loadIdentity() {
  await ensureCredentialDirectory();
  try {
    connectorId = (await readFile(connectorIdFile, 'utf8')).trim();
    if (!/^[0-9a-f-]{36}$/i.test(connectorId)) connectorId = null;
  } catch {}
  if (!connectorId) {
    connectorId = randomUUID();
    await writeFile(connectorIdFile, `${connectorId}\n`, { mode: 0o600 });
  }
  await chmod(connectorIdFile, 0o600);
  try {
    const saved = JSON.parse(await readFile(gatewayCredentialFile, 'utf8'));
    if (saved?.connectorId === connectorId && typeof saved.gatewayId === 'string' && /^[A-Za-z0-9_-]{10,80}$/.test(saved.gatewayId) && typeof saved.token === 'string' && /^tyg_[A-Za-z0-9_-]{43}$/.test(saved.token)) {
      token = saved.token;
      await chmod(gatewayCredentialFile, 0o600);
    }
  } catch {}
}

async function saveGatewayCredential(bundle) {
  const temporary = `${gatewayCredentialFile}.tmp`;
  await writeFile(temporary, `${JSON.stringify({ connectorId, gatewayId: bundle.gatewayId, token: bundle.token })}\n`, { mode: 0o600 });
  await chmod(temporary, 0o600);
  await rename(temporary, gatewayCredentialFile);
  await chmod(gatewayCredentialFile, 0o600);
}

function localResponse(req, res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    'access-control-allow-origin': consoleOrigin, vary: 'Origin' });
  res.end(JSON.stringify(body));
}

async function startLocalBootstrap() {
  const allowedOrigin = new URL(consoleOrigin);
  if (!['http:', 'https:'].includes(allowedOrigin.protocol) || allowedOrigin.hostname !== 'localhost' || allowedOrigin.origin !== consoleOrigin || allowedOrigin.pathname !== '/') throw new Error('TAIYUE_CONSOLE_ORIGIN must be an exact localhost origin.');
  localServer = createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin !== consoleOrigin || req.headers.host !== `localhost:${connectorPort}`) return localResponse(req, res, 403, { code: 'LOCAL_ORIGIN_REJECTED' });
    const cors = { 'access-control-allow-origin': consoleOrigin, 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,x-taiyue-bootstrap,x-source-name,x-nozzle,x-filament', 'access-control-expose-headers': 'x-sliced-file-name', 'access-control-max-age': '60', 'access-control-allow-private-network': 'true', vary: 'Origin' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    if (req.headers['x-taiyue-bootstrap'] !== '1') return localResponse(req, res, 403, { code: 'LOCAL_REQUEST_REJECTED' });
    if (req.method === 'GET' && req.url === '/health') return localResponse(req, res, 200, { ok: true, registered: Boolean(token), gatewayOnline: socket?.readyState === WebSocket.OPEN });
    if (req.method === 'GET' && req.url === '/slicer/profiles') {
      const root = await locateBambuStudio();
      if (!root) return localResponse(req, res, 503, { code: 'BAMBU_STUDIO_NOT_INSTALLED' });
      const profiles = await readSlicerProfiles(root);
      return localResponse(req, res, 200, { available: true, profiles: profiles.map(({ id, label, filaments }) => ({ id, label, filaments: filaments.map(({ id: filamentId, label: filamentLabel }) => ({ id: filamentId, label: filamentLabel })) })) });
    }
    if (req.method === 'POST' && req.url === '/slice') return handleLocalSlice(req, res, cors);
    if (req.method === 'GET' && req.url === '/bootstrap') {
      for (const [id, pending] of pendingBootstraps) if (pending.expiresAt <= Date.now()) pendingBootstraps.delete(id);
      if (pendingBootstraps.size >= 8) return localResponse(req, res, 429, { code: 'BOOTSTRAP_RATE_LIMITED' });
      const challenge = randomBytes(24).toString('base64url');
      const pair = generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 0x10001 });
      pendingBootstraps.set(challenge, { privateKey: pair.privateKey, expiresAt: Date.now() + 60_000 });
      return localResponse(req, res, 200, { connectorId, challenge, publicKey: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'), expiresIn: 60_000 });
    }
    if (req.method === 'POST' && req.url === '/bootstrap/complete') {
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) { raw += chunk; if (raw.length > 8192) return localResponse(req, res, 413, { code: 'BOOTSTRAP_TOO_LARGE' }); }
      let body; try { body = JSON.parse(raw); } catch { return localResponse(req, res, 400, { code: 'BAD_BOOTSTRAP' }); }
      const pending = pendingBootstraps.get(body?.challenge);
      if (!pending || pending.expiresAt <= Date.now() || typeof body?.credentialEnvelope !== 'string' || !/^[A-Za-z0-9+/=]{100,2048}$/.test(body.credentialEnvelope)) return localResponse(req, res, 401, { code: 'BOOTSTRAP_EXPIRED' });
      let bundle;
      try { bundle = JSON.parse(privateDecrypt({ key: pending.privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(body.credentialEnvelope, 'base64')).toString('utf8')); }
      catch { return localResponse(req, res, 401, { code: 'BOOTSTRAP_DECRYPT_FAILED' }); }
      if (bundle?.challenge !== body.challenge || typeof bundle.gatewayId !== 'string' || typeof bundle.token !== 'string' || !/^tyg_[A-Za-z0-9_-]{43}$/.test(bundle.token)) return localResponse(req, res, 400, { code: 'BOOTSTRAP_INVALID_CREDENTIAL' });
      try { await saveGatewayCredential(bundle); }
      catch { return localResponse(req, res, 500, { code: 'CREDENTIAL_STORAGE_FAILED' }); }
      pendingBootstraps.delete(body.challenge);
      token = bundle.token;
      if (socket) { const previous = socket; socket = null; previous.close(4001, 'credential refreshed'); }
      void connect();
      stdout.write('Local Gateway identity established through the authenticated Tech Console.\n');
      return localResponse(req, res, 200, { ok: true, gatewayId: bundle.gatewayId });
    }
    return localResponse(req, res, 404, { code: 'NOT_FOUND' });
  });
  await new Promise((resolve, reject) => { localServer.once('error', reject); localServer.listen(connectorPort, '127.0.0.1', resolve); });
}

async function locateBambuStudio() {
  for (const candidate of bambuStudioCandidates) {
    try { await access(candidate); return candidate; } catch {}
  }
  return null;
}

async function readSlicerProfiles(cli) {
  const root = path.resolve(path.dirname(cli), '../Resources/profiles/BBL');
  const machine = path.join(root, 'machine');
  const processDir = path.join(root, 'process');
  const filamentDir = path.join(root, 'filament');
  const nozzles = [];
  for (const nozzle of ['0.2', '0.4', '0.6', '0.8']) {
    const machineFile = path.join(machine, `Bambu Lab P2S ${nozzle} nozzle.json`);
    const processName = nozzle === '0.2' ? `0.10mm Standard @BBL P2S 0.2 nozzle.json`
      : nozzle === '0.4' ? '0.20mm Standard @BBL P2S.json'
      : nozzle === '0.6' ? '0.30mm Standard @BBL P2S 0.6 nozzle.json'
      : '0.40mm Standard @BBL P2S 0.8 nozzle.json';
    const processFile = path.join(processDir, processName);
    try { await access(machineFile); await access(processFile); } catch { continue; }
    const filaments = [];
    for (const base of ['Generic PLA', 'Bambu PLA Basic']) {
      const name = `${base} @BBL P2S${nozzle === '0.4' ? '' : ` ${nozzle} nozzle`}.json`;
      const file = path.join(filamentDir, name);
      try { await access(file); filaments.push({ id: name, label: name.replace('.json', ''), path: file }); } catch {}
    }
    if (filaments.length) nozzles.push({ id: nozzle, label: `${nozzle} mm`, machine: machineFile, process: processFile, filaments });
  }
  return nozzles;
}

async function handleLocalSlice(req, res, cors) {
  const cli = await locateBambuStudio();
  if (!cli) return localResponse(req, res, 503, { code: 'BAMBU_STUDIO_NOT_INSTALLED' });
  let name = '';
  try { name = decodeURIComponent(String(req.headers['x-source-name'] || '')); } catch { return localResponse(req, res, 400, { code: 'UNSUPPORTED_SOURCE_MODEL' }); }
  const nozzleId = String(req.headers['x-nozzle'] || '');
  const filamentId = String(req.headers['x-filament'] || '');
  if (!/^[^/\\\\]{1,160}\.(?:stl|3mf)$/i.test(name) || name.toLowerCase().endsWith('.gcode.3mf')) return localResponse(req, res, 400, { code: 'UNSUPPORTED_SOURCE_MODEL' });
  const profile = (await readSlicerProfiles(cli)).find((item) => item.id === nozzleId);
  const filament = profile?.filaments.find((item) => item.id === filamentId);
  if (!profile || !filament) return localResponse(req, res, 400, { code: 'SLICER_PROFILE_INVALID' });
  const declaredSize = Number(req.headers['content-length'] || 0);
  if (!Number.isSafeInteger(declaredSize) || declaredSize < 1 || declaredSize > 90 * 1024 * 1024) return localResponse(req, res, 413, { code: 'SOURCE_SIZE_INVALID' });
  const work = await mkdtemp(path.join(tmpdir(), 'taiyue-p2s-slice-'));
  const input = path.join(work, `source.${name.toLowerCase().endsWith('.stl') ? 'stl' : '3mf'}`);
  const outputDir = path.join(work, 'out');
  await mkdir(outputDir, { mode: 0o700 });
  const profileDir = path.join(work, 'profile');
  await mkdir(profileDir, { mode: 0o700 });
  try {
    let received = 0;
    const file = createWriteStream(input, { mode: 0o600 });
    for await (const chunk of req) {
      received += chunk.length;
      if (received > declaredSize || received > 90 * 1024 * 1024) { file.destroy(); return localResponse(req, res, 413, { code: 'SOURCE_SIZE_INVALID' }); }
      if (!file.write(chunk)) await new Promise((resolve) => file.once('drain', resolve));
    }
    file.end();
    await finished(file);
    if (received !== declaredSize) return localResponse(req, res, 400, { code: 'SOURCE_SIZE_MISMATCH' });
    const selectedFilament = profile.filaments.find((item) => item.id === filamentId);
    const outputName = `${path.basename(name).replace(/\.(?:stl|3mf)$/i, '').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 72) || 'model'}.gcode.3mf`;
    const args = ['--datadir', profileDir, '--load-settings', `${profile.machine};${profile.process}`, '--load-filaments', selectedFilament.path,
      '--outputdir', outputDir, '--export-3mf', outputName, input];
    const result = await new Promise((resolve) => {
      const child = spawn(cli, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      let stderr = ''; const timeout = setTimeout(() => child.kill('SIGKILL'), 10 * 60_000);
      child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-4000); });
      child.once('error', (error) => { clearTimeout(timeout); resolve({ code: -1, stderr: error.code || 'SLICER_START_FAILED' }); });
      child.once('close', (code) => { clearTimeout(timeout); resolve({ code, stderr }); });
    });
    if (result.code !== 0) return localResponse(req, res, 422, { code: 'SLICING_FAILED', detail: String(result.stderr).slice(-1200) });
    const output = path.join(outputDir, outputName);
    let data;
    try { data = await readFile(output); } catch { return localResponse(req, res, 422, { code: 'SLICED_OUTPUT_MISSING' }); }
    if (!data.length || data.length > 90 * 1024 * 1024) return localResponse(req, res, 413, { code: 'SLICED_OUTPUT_SIZE_INVALID' });
    res.writeHead(200, { ...cors, 'content-type': 'application/vnd.ms-package.3dmanufacturing-3dmodel+zip', 'content-length': data.length, 'content-disposition': `attachment; filename="${outputName}"`, 'x-sliced-file-name': encodeURIComponent(outputName), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(data);
  } catch (error) {
    if (!res.headersSent) localResponse(req, res, 500, { code: 'LOCAL_SLICER_ERROR', detail: String(error?.code || error?.message || 'SLICER_ERROR').slice(0, 160) });
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}


function isAllowedPrinterIp(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part, i) => !/^\d{1,3}$/.test(ip.split('.')[i]) || part < 0 || part > 255)) return false;
  return allowed.has(ip);
}

function send(type, payload = {}) {
  if (socket?.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({ id: randomUUID(), type, payload }));
}

function telemetryPayload(driver) {
  const s = driver.client.getStatus();
  const mqttConnected = driver.client.isConnected;
  driver.diagnostics = {
    network: mqttConnected ? 'PASS' : (s.lastError === 'NETWORK' ? 'FAIL' : 'NOT_TESTED'),
    tls: mqttConnected ? 'PASS' : (s.lastError === 'TLS' ? 'FAIL' : 'NOT_TESTED'),
    identity: mqttConnected ? 'PASS' : (s.lastError === 'TLS' ? 'FAIL' : 'NOT_TESTED'),
    mqttAuth: mqttConnected ? 'PASS' : (s.lastError === 'AUTHENTICATION' ? 'FAIL' : 'NOT_TESTED'),
    subscribe: driver.client.isSubscribed ? 'PASS' : (mqttConnected ? 'FAIL' : 'NOT_TESTED'),
  };
  return {
    printerId: driver.id, online: Boolean(s.online && !s.stale), gcodeState: s.deviceState,
    progress: s.progressPercent, nozzle: s.nozzleTemperatureC, bed: s.bedTemperatureC,
    nozzleTarget: s.nozzleTargetTemperatureC, bedTarget: s.bedTargetTemperatureC,
    chamberTemperature: s.chamberTemperatureC, remainingMin: s.remainingMinutes,
    layer: s.layer, totalLayers: s.totalLayers, currentStage: s.currentStage,
    jobName: s.taskName, gcodeFile: s.gcodeFile, speedLevel: s.speedLevel, speedMultiplier: s.speedMultiplier,
    errorCode: s.errorCode, chamberLight: s.chamberLight,
    partFanSpeed: s.partFanSpeed, auxiliaryFanSpeed: s.auxiliaryFanSpeed,
    chamberFanSpeed: s.chamberFanSpeed, airduct: s.airduct, ams: s.ams?.trays || null,
    amsDevices: s.ams?.devices || [], externalSpool: s.ams?.externalSpool || null,
    hms: s.hms || [], wifiSignal: s.wifiSignal,
    cameraAvailable: typeof s.camera?.rtsp_url === 'string' && s.camera.rtsp_url !== 'disable',
    functions: s.functions, sdcard: s.sdcard, fieldMeta: s.fieldMeta, source: s.source,
    reportedAt: s.updatedAt, connectionDiagnostics: driver.diagnostics,
  };
}

async function configure(printers) {
  const wanted = new Set((printers || []).map((p) => p.id));
  for (const [id, driver] of devices) if (!wanted.has(id)) { await driver.client.disconnect(); devices.delete(id); }
  for (const config of printers || []) {
    if (config.driver !== 'LAN' || !config.accessCode) continue;
    if (!isAllowedPrinterIp(config.lanIp)) {
      console.error('Printer connection blocked by the exact-IP allowlist.');
      continue;
    }
    const prior = devices.get(config.id);
    if (prior && prior.config.lanIp === config.lanIp && prior.config.serial === config.serial && prior.config.accessCode === config.accessCode) continue;
    if (prior) await prior.client.disconnect();
    const driver = { id: config.id, config, diagnostics: { network: 'NOT_TESTED', tls: 'NOT_TESTED', identity: 'NOT_TESTED', mqttAuth: 'NOT_TESTED', subscribe: 'NOT_TESTED' } };
    driver.client = new P2SClient({ host: config.lanIp, serial: config.serial, accessCode: config.accessCode });
    driver.ftps = new P2SFTPS({ host: config.lanIp, serial: config.serial, accessCode: config.accessCode });
    devices.set(config.id, driver);
    driver.client.onStatus(() => send('telemetry', telemetryPayload(driver)));
    try {
      const tcp = await probeTcp(config.lanIp, 8883);
      driver.diagnostics.network = tcp.ok ? 'PASS' : 'FAIL';
      if (!tcp.ok) throw Object.assign(new Error('P2S_NETWORK_UNREACHABLE'), { code: 'P2S_NETWORK_UNREACHABLE' });
      const tls = await verifyTls(config.lanIp, config.serial);
      driver.diagnostics.tls = tls.ok ? 'PASS' : 'FAIL';
      driver.diagnostics.identity = tls.identityMatched ? 'PASS' : 'FAIL';
      if (!tls.ok) throw Object.assign(new Error('P2S_TLS_UNTRUSTED'), { code: tls.reason === 'ERR_P2S_SERIAL_MISMATCH' ? 'P2S_SERIAL_MISMATCH' : 'P2S_TLS_UNTRUSTED' });
      await driver.client.connect();
      driver.diagnostics.mqttAuth = driver.client.isConnected ? 'PASS' : 'FAIL';
      driver.diagnostics.subscribe = driver.client.isSubscribed ? 'PASS' : 'FAIL';
      await driver.client.waitForStatus(15_000);
      send('telemetry', telemetryPayload(driver));
    } catch (error) {
      const code = error.code || error.category || 'P2S_PROTOCOL_ERROR';
      if (code === 'AUTHENTICATION') driver.diagnostics.mqttAuth = 'FAIL';
      console.error(`P2S setup failed at ${code}; credentials and payload were omitted.`);
    }
  }
}

function commandKey() { return createHmac('sha256', token).update('taiyue-cmd').digest('hex'); }
function validSignature(command) {
  if (!command?.id || !command?.type || !command?.payloadJson || !command?.expiresAt || Date.parse(command.expiresAt) <= Date.now()) return false;
  const digest = createHash('sha256').update(command.payloadJson).digest('hex');
  const expected = createHmac('sha256', commandKey()).update(`${command.id}.${command.type}.${command.expiresAt}.${digest}`).digest();
  let received; try { received = Buffer.from(command.sig || '', 'hex'); } catch { return false; }
  return received.length === expected.length && timingSafeEqual(received, expected);
}

async function handleCommand(command) {
  if (!validSignature(command)) { console.error('Rejected expired or invalidly signed Gateway command.'); return; }
  let payload; try { payload = JSON.parse(command.payloadJson); } catch { payload = null; }
  if (command.type === 'config.reload') { send('hello', { version: 'node-p2s-connector/0.1.0', printers: Object.fromEntries([...devices].map(([id, d]) => [id, Boolean(d.client.getStatus().online)])) }); send('command.ack', { commandId: command.id, ok: true }); return; }
  if (command.type === 'printer.probe') { await probeCommand(command, payload); return; }
  if (command.type === 'printer.light') { await lightCommand(command, payload); return; }
  if (command.type === 'printer.files.list') { await listFilesCommand(command, payload); return; }
  if (command.type === 'printer.file.upload') { await uploadFileCommand(command, payload); return; }
  if (command.type.startsWith('printer.native.')) { await nativeCommand(command, payload); return; }
  send('command.ack', { commandId: command.id, ok: false, error: 'UNSUPPORTED_BY_NODE_CONNECTOR' });
}

function mapError(error) {
  if (error?.code === 'TELEMETRY_TIMEOUT') return 'P2S_TELEMETRY_TIMEOUT';
  if (error?.code === 'AUTHENTICATION') return 'P2S_AUTH_FAILED';
  if (error?.code === 'TLS') return 'P2S_TLS_UNTRUSTED';
  if (error?.code === 'NETWORK') return 'P2S_NETWORK_UNREACHABLE';
  return 'P2S_PROTOCOL_ERROR';
}

async function probeCommand(command, payload) {
  const d = payload?.printerId && devices.get(payload.printerId);
  const result = { testId: command.id, printerId: payload?.printerId, network: 'NOT_TESTED', tls: 'NOT_TESTED', identity: 'NOT_TESTED', mqttAuth: 'NOT_TESTED', subscribe: 'NOT_TESTED', telemetry: 'NOT_TESTED', ftps: 'NOT_TESTED', fingerprint: null, error: null };
  try {
    if (!d || payload.testId !== command.id || Object.keys(payload).sort().join(',') !== 'printerId,testId') throw Object.assign(new Error('P2S_NOT_CONFIGURED'), { code: 'P2S_NOT_CONFIGURED' });
    if (!isAllowedPrinterIp(d.config.lanIp)) throw Object.assign(new Error('P2S_TARGET_NOT_ALLOWLISTED'), { code: 'P2S_TARGET_NOT_ALLOWLISTED' });
    const tcp = await probeTcp(d.config.lanIp, 8883);
    result.network = tcp.ok ? 'PASS' : 'FAIL';
    if (!tcp.ok) { result.network = 'FAIL'; progress(command, result, 'network'); throw Object.assign(new Error('P2S_NETWORK_UNREACHABLE'), { code: 'P2S_NETWORK_UNREACHABLE' }); }
    progress(command, result, 'network');
    const tls = await verifyTls(d.config.lanIp, d.config.serial);
    result.tls = tls.ok ? 'PASS' : 'FAIL'; result.identity = tls.identityMatched ? 'PASS' : 'FAIL'; result.fingerprint = tls.fingerprint;
    progress(command, result, 'tls'); progress(command, result, 'identity');
    if (!tls.ok) throw Object.assign(new Error(tls.reason), { code: tls.reason === 'ERR_P2S_SERIAL_MISMATCH' ? 'P2S_SERIAL_MISMATCH' : 'P2S_TLS_UNTRUSTED' });
    result.mqttAuth = d.client.isConnected ? 'PASS' : d.diagnostics.mqttAuth;
    result.subscribe = d.client.isSubscribed ? 'PASS' : d.diagnostics.subscribe;
    progress(command, result, 'mqttAuth'); progress(command, result, 'subscribe');
    const fresh = await d.client.refreshStatus(12_000); result.telemetry = fresh.stale ? 'FAIL' : 'PASS';
    progress(command, result, 'telemetry');
    try { await d.ftps.probe(); result.ftps = 'PASS'; }
    catch (error) { result.ftps = 'FAIL'; result.error ??= error.code || 'P2S_FTPS_ERROR'; }
    progress(command, result, 'ftps');
    result.firmware = null;
  } catch (error) { result.error = error.code || mapError(error); }
  send('printer.test_result', result);
}

function progress(command, result, stage) { send('printer.test_progress', { testId: command.id, printerId: result.printerId, stage, status: result[stage] }); }

async function lightCommand(command, payload) {
  const d = payload?.printerId && devices.get(payload.printerId);
  try {
    if (!d || Object.keys(payload).sort().join(',') !== 'printerId,value' || !['on', 'off'].includes(payload.value)) throw Object.assign(new Error('INVALID_COMMAND'), { code: 'INVALID_COMMAND' });
    const result = await d.client.setChamberLight(payload.value);
    send('command.ack', { commandId: command.id, ok: result.acknowledged, error: result.acknowledged ? null : 'DEVICE_ACK_MISSING' });
    send('telemetry', telemetryPayload(d));
  } catch (error) {
    if (error.published) { console.error('Light command result is unknown after MQTT publish; not retrying automatically.'); return; }
    send('command.ack', { commandId: command.id, ok: false, error: error.code || 'LIGHT_COMMAND_FAILED' });
  }
}

async function listFilesCommand(command, payload) {
  const d = payload?.printerId && devices.get(payload.printerId);
  try {
    if (!d || payload.operationId !== command.id || Object.keys(payload).sort().join(',') !== 'operationId,printerId') throw Object.assign(new Error('INVALID_FILE_COMMAND'), { code: 'INVALID_FILE_COMMAND' });
    if (!isAllowedPrinterIp(d.config.lanIp)) throw Object.assign(new Error('P2S_TARGET_NOT_ALLOWLISTED'), { code: 'P2S_TARGET_NOT_ALLOWLISTED' });
    const files = await d.ftps.list();
    send('printer.file_result', { operationId: command.id, printerId: d.id, ok: true, result: { files } });
  } catch (error) {
    send('printer.file_result', { operationId: command.id, printerId: payload?.printerId, ok: false, error: error.code || 'P2S_FTPS_ERROR' });
  }
}

async function uploadFileCommand(command, payload) {
  const d = payload?.printerId && devices.get(payload.printerId);
  const expectedKeys = 'fileName,objectKey,operationId,printerId,sha256,size';
  try {
    if (!d || payload.operationId !== command.id || Object.keys(payload).sort().join(',') !== expectedKeys) throw Object.assign(new Error('INVALID_FILE_COMMAND'), { code: 'INVALID_FILE_COMMAND' });
    if (!isAllowedPrinterIp(d.config.lanIp)) throw Object.assign(new Error('P2S_TARGET_NOT_ALLOWLISTED'), { code: 'P2S_TARGET_NOT_ALLOWLISTED' });
    if (payload.objectKey !== `printer-uploads/${d.id}/${command.id}/payload` || !Number.isSafeInteger(payload.size) || payload.size < 1 || payload.size > 90 * 1024 * 1024 || !/^[a-f0-9]{64}$/i.test(payload.sha256)) throw Object.assign(new Error('INVALID_FILE_COMMAND'), { code: 'INVALID_FILE_COMMAND' });
    const encodedKey = payload.objectKey.split('/').map(encodeURIComponent).join('/');
    const object = await fetch(new URL(`/gateway/files/${encodedKey}`, api), { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5 * 60_000) });
    if (!object.ok || !object.body || Number(object.headers.get('content-length')) !== payload.size) throw Object.assign(new Error('R2_OBJECT_UNAVAILABLE'), { code: 'R2_OBJECT_UNAVAILABLE' });
    let lastReport = 0;
    const result = await d.ftps.upload(payload.fileName, Readable.fromWeb(object.body), payload.size, payload.sha256, (bytes, total) => {
      if (bytes - lastReport >= 1024 * 1024 || bytes === total) { lastReport = bytes; send('printer.file_progress', { operationId: command.id, printerId: d.id, bytes, total }); }
    });
    send('printer.file_result', { operationId: command.id, printerId: d.id, ok: true, result });
  } catch (error) {
    send('printer.file_result', { operationId: command.id, printerId: payload?.printerId, ok: false, error: error.code || 'P2S_FTPS_ERROR' });
  }
}

async function nativeCommand(command, payload) {
  const d = payload?.printerId && devices.get(payload.printerId);
  const type = command.type.slice('printer.native.'.length);
  try {
    if (!d || payload.operationId !== command.id || !isAllowedPrinterIp(d.config.lanIp)) throw Object.assign(new Error('INVALID_NATIVE_COMMAND'), { code: 'INVALID_NATIVE_COMMAND' });
    let result;
    if (type === 'start') {
      if (Object.keys(payload).sort().join(',') !== 'amsMapping,bedType,fileName,gcodePath,operationId,plateId,printerId,useAms' ||
          !/^[A-Za-z0-9][A-Za-z0-9._ -]{0,100}\.gcode\.3mf$/i.test(payload.fileName) ||
          !/^Metadata\/[A-Za-z0-9._ -]{1,120}\.gcode$/i.test(payload.gcodePath) ||
          !Array.isArray(payload.amsMapping) || payload.amsMapping.length < 1 || payload.amsMapping.length > 32) throw Object.assign(new Error('INVALID_NATIVE_COMMAND'), { code: 'INVALID_NATIVE_COMMAND' });
      result = await d.client.startProjectFile({ fileName: payload.fileName, plateId: payload.plateId, gcodePath: payload.gcodePath, amsMapping: payload.amsMapping, useAms: payload.useAms, bedType: payload.bedType });
    } else if (['pause', 'resume', 'stop'].includes(type)) {
      if (Object.keys(payload).sort().join(',') !== 'operationId,printerId') throw Object.assign(new Error('INVALID_NATIVE_COMMAND'), { code: 'INVALID_NATIVE_COMMAND' });
      result = await d.client.controlPrint(type);
    } else if (type === 'speed') {
      if (Object.keys(payload).sort().join(',') !== 'level,operationId,printerId' || ![1, 2, 3, 4].includes(payload.level)) throw Object.assign(new Error('INVALID_NATIVE_COMMAND'), { code: 'INVALID_NATIVE_COMMAND' });
      result = await d.client.setPrintSpeed(payload.level);
    } else throw Object.assign(new Error('UNSUPPORTED_NATIVE_COMMAND'), { code: 'UNSUPPORTED_NATIVE_COMMAND' });
    send('printer.native_result', { operationId: command.id, printerId: d.id, ok: true, telemetryConfirmed: true, result });
  } catch (error) {
    const unknown = error?.published === true || error?.code === 'PRINT_START_RESULT_UNKNOWN' || String(error?.code ?? '').endsWith('_RESULT_UNKNOWN');
    send('printer.native_result', { operationId: command.id, printerId: payload?.printerId, ok: false, unknown, error: error?.code || 'NATIVE_COMMAND_FAILED' });
  }
}

async function connect() {
  if (stopping || !token) return;
  const url = new URL('/gateway/connect', api); url.protocol = api.protocol === 'https:' ? 'wss:' : 'ws:';
  const current = new WebSocket(url, { headers: { authorization: `Bearer ${token}` }, maxPayload: 8 * 1024 * 1024 });
  socket = current;
  current.on('open', () => { if (socket !== current) return; retry = 1000; current.send(JSON.stringify({ id: randomUUID(), type: 'hello', payload: { version: 'node-p2s-connector/0.1.0', printers: {} } })); console.log('Cloud Gateway link connected.'); });
  current.on('message', (raw) => {
    let message; try { message = JSON.parse(raw.toString()); } catch { return; }
    if (message.kind === 'hello.ok') void configure(message.payload?.printers || []);
    else if (message.kind === 'command') void handleCommand(message);
    else if (message.kind === 'ack' || message.kind === 'nack') { /* event acknowledgement */ }
  });
  current.on('close', () => { if (socket === current) socket = null; if (!stopping && token && !socket) setTimeout(connect, retry).unref(); retry = Math.min(30_000, retry * 2); });
  current.on('error', () => {});
}

await loadIdentity();
await startLocalBootstrap();
console.log('Local Node P2S Connector ready at http://localhost:8788. Start connection from the authenticated Tech Console (Ctrl+C to stop).');
const timers = [setInterval(() => { send('heartbeat', {}); for (const d of devices.values()) send('telemetry', telemetryPayload(d)); }, 5000)];
if (token) void connect();
process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);

async function shutdown() {
  if (stopping) return; stopping = true; for (const timer of timers) clearInterval(timer);
  socket?.close(); localServer?.close(); for (const d of devices.values()) await d.client.disconnect();
  process.exit(0);
}
