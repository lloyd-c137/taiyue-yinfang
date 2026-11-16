import { createHmac, createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile, chmod } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import WebSocket from 'ws';
import { P2SClient, probeTcp, verifyTls } from './client.mjs';

const api = new URL(process.env.TAIYUE_API_URL || 'http://localhost:8787');
if (!['http:', 'https:'].includes(api.protocol) || api.username || api.password || api.search || api.hash) throw new Error('TAIYUE_API_URL must be a plain HTTP(S) origin.');
const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(api.hostname);
if (!isLoopback && api.protocol !== 'https:') throw new Error('Non-local Gateway API connections require HTTPS.');
const tokenFile = path.resolve(process.env.TAIYUE_GATEWAY_TOKEN_FILE || path.join(homedir(), '.config/taiyue-p2s/gateway-token'));
const allowed = new Set((process.env.TAIYUE_P2S_ALLOWED_IPS || '').split(',').map((x) => x.trim()).filter(Boolean));
const devices = new Map();
let token;
let socket;
let stopping = false;
let retry = 1000;

function hidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') throw new Error('Run this command in a local terminal to enter the pairing code securely.');
  return new Promise((resolve, reject) => {
    stdout.write(prompt); stdin.setRawMode(true); stdin.resume(); let value = '';
    const onData = (chunk) => {
      for (const char of chunk.toString()) {
        if (char === '\r' || char === '\n') { stdin.off('data', onData); stdin.setRawMode(false); stdout.write('\n'); resolve(value); return; }
        if (char === '\u0003') { stdin.off('data', onData); stdin.setRawMode(false); stdout.write('\n'); reject(new Error('Input cancelled.')); return; }
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ' && char <= '~') value += char;
      }
    };
    stdin.on('data', onData);
  });
}

async function loadToken() {
  try { token = (await readFile(tokenFile, 'utf8')).trim(); if (token) { await chmod(path.dirname(tokenFile), 0o700); await chmod(tokenFile, 0o600); return; } } catch {}
  const code = (await hidden('One-time Gateway pairing code (hidden): ')).trim();
  if (!/^[A-Za-z0-9_-]{32}$/.test(code)) throw new Error('Invalid pairing code format.');
  const response = await fetch(new URL('/gateway/pair', api), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }),
    redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Gateway pairing failed (HTTP ${response.status}). Create a fresh code in Tech Console.`);
  const result = await response.json();
  if (typeof result.token !== 'string' || typeof result.gatewayId !== 'string') throw new Error('Gateway pairing response was invalid.');
  token = result.token;
  await mkdir(path.dirname(tokenFile), { recursive: true, mode: 0o700 });
  await writeFile(tokenFile, `${token}\n`, { mode: 0o600, flag: 'wx' }).catch(async (error) => {
    if (error.code !== 'EEXIST') throw error;
    token = (await readFile(tokenFile, 'utf8')).trim();
  });
  await chmod(tokenFile, 0o600);
  stdout.write('Gateway paired; credential stored in the user config directory.\n');
}

function isAllowedPrinterIp(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part, i) => !/^\d{1,3}$/.test(ip.split('.')[i]) || part < 0 || part > 255)) return false;
  const privateIp = parts[0] === 10 || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168);
  return privateIp || allowed.has(ip);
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
  if (stopping) return;
  const url = new URL('/gateway/connect', api); url.protocol = api.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(url, { headers: { authorization: `Bearer ${token}` }, maxPayload: 8 * 1024 * 1024 });
  socket.on('open', () => { retry = 1000; send('hello', { version: 'node-p2s-connector/0.1.0', printers: {} }); console.log('Cloud Gateway link connected.'); });
  socket.on('message', (raw) => {
    let message; try { message = JSON.parse(raw.toString()); } catch { return; }
    if (message.kind === 'hello.ok') void configure(message.payload?.printers || []);
    else if (message.kind === 'command') void handleCommand(message);
    else if (message.kind === 'ack' || message.kind === 'nack') { /* event acknowledgement */ }
  });
  socket.on('close', () => { socket = null; if (!stopping) setTimeout(connect, retry).unref(); retry = Math.min(30_000, retry * 2); });
  socket.on('error', () => {});
}

await loadToken();
console.log('Starting local Node P2S Gateway (Ctrl+C to stop).');
const timers = [setInterval(() => { send('heartbeat', {}); for (const d of devices.values()) send('telemetry', telemetryPayload(d)); }, 5000)];
process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
await connect();

async function shutdown() {
  if (stopping) return; stopping = true; for (const timer of timers) clearInterval(timer);
  socket?.close(); for (const d of devices.values()) await d.client.disconnect();
  process.exit(0);
}
