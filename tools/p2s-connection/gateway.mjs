import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { P2SClient } from './client.mjs';
import { getP2SConfig } from './config.mjs';

let config;
try {
  config = await getP2SConfig();
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

const client = new P2SClient(config);
const lightControlMode = process.env.P2S_LIGHT_CONTROL_MODE || 'disabled';
const remote = getRemoteConfig();
const requests = new Map();
let lightControlBusy = false;
let remoteBusy = false;
let remoteTask = null;
let remoteTimer = null;
let closing = false;
let server;
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

try {
  await client.connect();
} catch (error) {
  console.error(`Initial P2S connection failed (${error.category || 'PROTOCOL'}); retrying with backoff.`);
}
while (!closing) {
  try {
    await client.waitForStatus(30_000);
    break;
  } catch (error) {
    if (error.code !== 'TELEMETRY_TIMEOUT') throw error;
  }
}
if (closing) process.exit(0);

server = http.createServer((request, response) => {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  const status = client.getStatus();
  if (request.url === '/control/light') {
    void handleLightControl(request, response);
  } else if (request.method !== 'GET') {
    response.writeHead(405).end(JSON.stringify({ error: 'method_not_allowed' }));
  } else if (request.url === '/health') {
    response.writeHead(200).end(JSON.stringify({
      service: 'ok',
      printerConnected: status.online,
      telemetryFresh: !status.stale,
      lastUpdate: status.updatedAt,
    }));
  } else if (request.url === '/printer/status') {
    response.writeHead(200).end(JSON.stringify(status));
  } else {
    response.writeHead(404).end(JSON.stringify({ error: 'not_found' }));
  }
});

server.listen(8787, '127.0.0.1', () => {
  console.log('P2S Gateway listening on http://127.0.0.1:8787');
  console.log(`Light control mode: ${lightControlMode}`);
  console.log(`Remote command polling: ${remote ? 'enabled' : 'disabled'}`);
  if (remote) {
    remoteTimer = setInterval(runRemotePoll, 5000);
    runRemotePoll();
  }
});

async function handleLightControl(request, response) {
  const fail = (code, message, httpStatus = 400) => response.writeHead(httpStatus).end(JSON.stringify({ error: code, message }));
  if (request.method !== 'POST') return fail('method_not_allowed', 'POST required', 405);
  if (lightControlMode !== 'local-test' || remote) return fail('control_disabled', 'Local test mode is not enabled', 403);
  const remoteAddress = request.socket.remoteAddress;
  const forwarded = ['cf-connecting-ip', 'cf-ray', 'forwarded', 'x-forwarded-for', 'x-forwarded-host']
    .some((header) => request.headers[header]);
  if (forwarded || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remoteAddress)) {
    return fail('local_only', 'Local test control accepts direct loopback requests only', 403);
  }
  const origin = request.headers.origin;
  if (origin && !['http://127.0.0.1:8787', 'http://localhost:8787'].includes(origin)) {
    return fail('origin_rejected', 'Cross-origin control requests are not allowed', 403);
  }
  if (!String(request.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    return fail('content_type_required', 'application/json required', 415);
  }
  const idempotencyKey = String(request.headers['idempotency-key'] || '');
  if (!/^[0-9a-f-]{36}$/i.test(idempotencyKey)) return fail('idempotency_key_required', 'Use a UUID Idempotency-Key');

  let body;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 1024) return fail('request_too_large', 'Request body exceeds 1 KB', 413);
      chunks.push(chunk);
    }
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return fail('invalid_json', 'Request body must be valid JSON');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some((key) => !['operation', 'confirmation', 'onsiteWitness'].includes(key))) {
    return fail('invalid_fields', 'Only operation, confirmation, and onsiteWitness are accepted');
  }
  const operation = body?.operation;
  if (operation !== 'on' && operation !== 'off') return fail('invalid_operation', 'operation must be on or off');
  if (body?.confirmation !== `TURN_CHAMBER_LIGHT_${operation.toUpperCase()}` || body?.onsiteWitness !== true) {
    return fail('explicit_confirmation_required', 'Confirm the exact operation and onsite witness in the request');
  }

  for (const [key, value] of requests) if (value.expiresAt < Date.now()) requests.delete(key);
  const old = requests.get(idempotencyKey);
  if (old) {
    if (old.operation !== operation) return fail('idempotency_conflict', 'This key was used for another operation', 409);
    response.writeHead(old.status).end(JSON.stringify({ ...old.body, duplicate: true }));
    return;
  }
  if (lightControlBusy) return fail('control_busy', 'Another light command is in progress', 409);

  const current = client.getStatus();
  if (!current.online || current.stale) return fail('device_offline_or_stale', 'Fresh device telemetry is required', 503);
  if (!['IDLE', 'FINISH'].includes(current.deviceState)) return fail('printer_busy', 'Printer must be idle or finished', 409);
  if (!['on', 'off'].includes(current.chamberLight)) return fail('light_state_unavailable', 'Cannot determine light state for restoration', 409);

  lightControlBusy = true;
  const requestId = randomUUID();
  requests.set(idempotencyKey, { operation, status: 202, body: { requestId, operation, pending: true }, expiresAt: Date.now() + 10 * 60_000 });
  while (requests.size > 256) requests.delete(requests.keys().next().value);
  console.info(JSON.stringify({ event: 'light_control_requested', requestId, operation, source: 'local-test', at: new Date().toISOString() }));
  try {
    const result = await client.setChamberLight(operation);
    const payload = {
      requestId,
      operation,
      mqttPublished: result.published,
      deviceAcknowledged: result.acknowledged,
      telemetryConfirmed: result.telemetryConfirmed,
      previousLight: result.previousLight,
      currentLight: result.currentLight,
      updatedAt: client.getStatus().updatedAt,
    };
    requests.set(idempotencyKey, { operation, status: 200, body: payload, expiresAt: Date.now() + 10 * 60_000 });
    for (const [key, value] of requests) if (value.expiresAt < Date.now()) requests.delete(key);
    while (requests.size > 256) requests.delete(requests.keys().next().value);
    console.info(JSON.stringify({ event: 'light_control', requestId, operation, mqttPublished: true, deviceAcknowledged: true, telemetryConfirmed: result.telemetryConfirmed, at: new Date().toISOString() }));
    response.writeHead(200).end(JSON.stringify(payload));
  } catch (error) {
    const statusCode = ['DEVICE_OFFLINE_OR_STALE', 'PRINTER_BUSY', 'LIGHT_STATE_UNAVAILABLE'].includes(error.code) ? 409 : 502;
    const payload = { requestId, operation, error: error.code || 'CONTROL_FAILED', mqttPublished: Boolean(error.published), deviceAcknowledged: false };
    requests.set(idempotencyKey, { operation, status: statusCode, body: payload, expiresAt: Date.now() + 10 * 60_000 });
    console.info(JSON.stringify({ event: 'light_control', requestId, operation, mqttPublished: payload.mqttPublished, deviceAcknowledged: false, at: new Date().toISOString() }));
    response.writeHead(statusCode).end(JSON.stringify(payload));
  } finally {
    lightControlBusy = false;
  }
}

function getRemoteConfig() {
  if (process.env.P2S_REMOTE_CONTROL_ENABLED !== 'true') return null;
  const base = process.env.P2S_DEVICE_WORKER_URL || '';
  const clientId = process.env.P2S_DEVICE_ACCESS_CLIENT_ID || '';
  const clientSecret = process.env.P2S_DEVICE_ACCESS_CLIENT_SECRET || '';
  const deviceId = process.env.P2S_REMOTE_DEVICE_ID || 'p2s-main';
  try {
    const url = new URL(base);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.workers.dev') || url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error();
    if (!clientId || !clientSecret) throw new Error();
    return { baseUrl: url.origin, clientId, clientSecret, deviceId };
  } catch {
    console.error('Remote command polling remains disabled: valid HTTPS workers.dev URL and local Access Service Token variables are required.');
    return null;
  }
}

async function workerRequest(path, { method = 'GET', body } = {}) {
  const response = await fetch(`${remote.baseUrl}${path}`, {
    method,
    headers: {
      'CF-Access-Client-Id': remote.clientId,
      'CF-Access-Client-Secret': remote.clientSecret,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Object.assign(new Error('DEVICE_WORKER_REQUEST_FAILED'), { code: `HTTP_${response.status}` });
  return response.json();
}

function runRemotePoll() {
  if (!remote || remoteBusy || closing) return;
  remoteBusy = true;
  remoteTask = remotePoll().catch((error) => {
    console.error(`Remote polling failed (${error.code || 'NETWORK'}); local P2S connection remains active.`);
  }).finally(() => {
    remoteBusy = false;
    remoteTask = null;
  });
}

async function remotePoll() {
  const status = client.getStatus();
  await workerRequest('/api/device/heartbeat', {
    method: 'POST',
    body: {
      mqttConnected: client.isConnected,
      telemetryFresh: Boolean(status.updatedAt && !status.stale),
      deviceState: status.deviceState,
      chamberLight: status.chamberLight,
      progressPercent: status.progressPercent,
      updatedAt: status.updatedAt,
    },
  });
  const { command } = await workerRequest('/api/device/commands/next');
  if (!command) return;
  await executeRemoteCommand(command);
}

async function executeRemoteCommand(command) {
  const current = client.getStatus();
  let outcome = 'FAILED';
  let mqttPublished = false;
  let deviceAcknowledged = false;
  let telemetryConfirmed = false;
  let errorCode = null;
  const previousLight = current.chamberLight;
  if (command.device_id !== remote.deviceId || command.type !== 'light' || !['on', 'off'].includes(command.value)
    || !Number.isFinite(Date.parse(command.expires_at)) || Date.parse(command.expires_at) <= Date.now()) {
    errorCode = 'INVALID_OR_EXPIRED_COMMAND';
  } else if (!current.online || current.stale || !['IDLE', 'FINISH'].includes(current.deviceState) || !['on', 'off'].includes(current.chamberLight)) {
    errorCode = !current.online || current.stale ? 'DEVICE_OFFLINE_OR_STALE'
      : !['IDLE', 'FINISH'].includes(current.deviceState) ? 'PRINTER_BUSY' : 'LIGHT_STATE_UNAVAILABLE';
  } else {
    try {
      const result = await client.setChamberLight(command.value);
      mqttPublished = result.published;
      deviceAcknowledged = result.acknowledged;
      telemetryConfirmed = result.telemetryConfirmed;
      outcome = mqttPublished && deviceAcknowledged && telemetryConfirmed ? 'SUCCEEDED' : 'UNKNOWN';
      if (outcome === 'UNKNOWN') errorCode = 'TELEMETRY_NOT_CONFIRMED';
    } catch (error) {
      mqttPublished = Boolean(error.published);
      errorCode = String(error.code || 'DEVICE_COMMAND_FAILED').replace(/[^A-Z0-9_]/gi, '_').toUpperCase().slice(0, 64);
      outcome = mqttPublished && error.code !== 'DEVICE_REJECTED_COMMAND' ? 'UNKNOWN' : 'FAILED';
    }
  }

  const body = {
    status: outcome,
    mqttPublished,
    deviceAcknowledged,
    telemetryConfirmed,
    previousLight: ['on', 'off', 'flashing'].includes(previousLight) ? previousLight : null,
    currentLight: ['on', 'off', 'flashing'].includes(client.getStatus().chamberLight) ? client.getStatus().chamberLight : null,
    updatedAt: client.getStatus().updatedAt,
    error: errorCode,
  };
  const resultPath = `/api/device/commands/${encodeURIComponent(command.id)}/result`;
  let reported = false;
  for (let attempt = 0; attempt < 2 && !reported; attempt += 1) {
    try {
      await workerRequest(resultPath, { method: 'POST', body });
      reported = true;
    } catch (error) {
      if (attempt === 1) console.error(`Remote result report unresolved (${error.code || 'NETWORK'}); command will not be re-executed.`);
      else await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  console.info(`Remote light command ${reported ? outcome : 'UNKNOWN'}; publish=${mqttPublished} ack=${deviceAcknowledged} telemetry=${telemetryConfirmed}.`);
}

async function shutdown() {
  if (closing) return;
  closing = true;
  clearInterval(remoteTimer);
  if (remoteTask) await remoteTask;
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await client.disconnect();
  process.exit(0);
}
