import { createHmac, createHash, randomUUID, randomBytes, generateKeyPairSync, privateDecrypt, constants, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile, chmod } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { stdout } from 'node:process';
import WebSocket from 'ws';
import { P2SClient, probeTcp, verifyTls } from './client.mjs';

const api = new URL(process.env.TAIYUE_API_URL || 'http://localhost:8787');
if (!['http:', 'https:'].includes(api.protocol) || api.username || api.password || api.search || api.hash) throw new Error('TAIYUE_API_URL must be a plain HTTP(S) origin.');
const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(api.hostname);
if (!isLoopback && api.protocol !== 'https:') throw new Error('Non-local Gateway API connections require HTTPS.');
const connectorDirectory = path.resolve(path.join(homedir(), '.config/taiyue-p2s'));
const connectorIdFile = path.join(connectorDirectory, 'connector-id');
const connectorPort = Number(process.env.TAIYUE_LOCAL_CONNECTOR_PORT || 8788);
const consoleOrigin = process.env.TAIYUE_CONSOLE_ORIGIN || 'http://localhost:5174';
const allowed = new Set((process.env.TAIYUE_P2S_ALLOWED_IPS || '').split(',').map((x) => x.trim()).filter(Boolean));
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
    if (/^[0-9a-f-]{36}$/i.test(connectorId)) { await chmod(connectorIdFile, 0o600); return; }
  } catch {}
  connectorId = randomUUID();
  await writeFile(connectorIdFile, `${connectorId}\n`, { mode: 0o600 });
  await chmod(connectorIdFile, 0o600);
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
    const cors = { 'access-control-allow-origin': consoleOrigin, 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,x-taiyue-bootstrap', 'access-control-max-age': '60', 'access-control-allow-private-network': 'true', vary: 'Origin' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    if (req.headers['x-taiyue-bootstrap'] !== '1') return localResponse(req, res, 403, { code: 'LOCAL_REQUEST_REJECTED' });
    if (req.method === 'GET' && req.url === '/health') return localResponse(req, res, 200, { ok: true, registered: Boolean(token), gatewayOnline: socket?.readyState === WebSocket.OPEN });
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
    remainingMin: s.remainingMinutes, errorCode: s.errorCode, chamberLight: s.chamberLight,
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
process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);

async function shutdown() {
  if (stopping) return; stopping = true; for (const timer of timers) clearInterval(timer);
  socket?.close(); localServer?.close(); for (const d of devices.values()) await d.client.disconnect();
  process.exit(0);
}
