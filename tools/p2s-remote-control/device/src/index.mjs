const COMMAND_TTL_MS = 60_000;
const STATUS_MAX_AGE_MS = 20_000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}

function constantTimeEqual(left, right) {
  if (!left || !right || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

async function authorizeGateway(request, env) {
  const header = request.headers.get('authorization') || '';
  if (!header.startsWith('Bearer ') || !/^[0-9a-f]{64}$/i.test(header.slice(7))) return false;
  let config;
  try { config = await env.DB.prepare("SELECT gateway_token_hash FROM app_config WHERE id = 'singleton'").first(); }
  catch { return null; }
  if (!/^[0-9a-f]{64}$/i.test(config?.gateway_token_hash || '')) return false;
  const provided = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(header.slice(7))));
  return constantTimeEqual(provided, Uint8Array.from(config.gateway_token_hash.match(/.{2}/g), (byte) => Number.parseInt(byte, 16)));
}

async function readJson(request, limit = 4096) {
  if (Number(request.headers.get('content-length') || 0) > limit) throw new Error('BODY_TOO_LARGE');
  const text = await request.text();
  if (text.length > limit) throw new Error('BODY_TOO_LARGE');
  return JSON.parse(text);
}

function onlyKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every((key) => keys.includes(key));
}

async function expireCommands(env, now) {
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO command_events(command_id, event, occurred_at, actor)
      SELECT id, 'EXPIRED', ?, 'device-worker' FROM commands WHERE device_id = ? AND status = 'QUEUED' AND expires_at <= ?`)
      .bind(now, env.DEVICE_ID, now),
    env.DB.prepare("UPDATE commands SET status = 'EXPIRED', completed_at = ? WHERE device_id = ? AND status = 'QUEUED' AND expires_at <= ?")
      .bind(now, env.DEVICE_ID, now),
    env.DB.prepare(`INSERT INTO command_events(command_id, event, occurred_at, actor, detail)
      SELECT id, 'UNKNOWN', ?, 'device-worker', 'claim expired without automatic retry' FROM commands WHERE device_id = ? AND status = 'CLAIMED' AND claimed_at <= ?`)
      .bind(now, env.DEVICE_ID, new Date(Date.now() - COMMAND_TTL_MS * 2).toISOString()),
    env.DB.prepare("UPDATE commands SET status = 'UNKNOWN', completed_at = ?, error = 'CLAIM_TIMEOUT_UNKNOWN' WHERE device_id = ? AND status = 'CLAIMED' AND claimed_at <= ?")
      .bind(now, env.DEVICE_ID, new Date(Date.now() - COMMAND_TTL_MS * 2).toISOString()),
  ]);
}

async function claimNext(env) {
  const now = new Date().toISOString();
  await expireCommands(env, now);
  const row = await env.DB.prepare(`UPDATE commands SET status = 'CLAIMED', claimed_at = ?
    WHERE id = (
      SELECT id FROM commands WHERE device_id = ? AND status = 'QUEUED' AND expires_at > ?
      ORDER BY created_at LIMIT 1
    ) AND status = 'QUEUED' RETURNING id, device_id, type, value, expires_at, created_at`)
    .bind(now, env.DEVICE_ID, now).first();
  if (!row) return null;
  await env.DB.prepare("INSERT INTO command_events(command_id, event, occurred_at, actor) VALUES (?, 'CLAIMED', ?, 'gateway')")
    .bind(row.id, now).run();
  return row;
}

async function heartbeat(request, env) {
  let body;
  try { body = await readJson(request, 2048); } catch (error) { return json({ error: error.message === 'BODY_TOO_LARGE' ? 'request_too_large' : 'invalid_json' }, error.message === 'BODY_TOO_LARGE' ? 413 : 400); }
  const fields = ['mqttConnected', 'telemetryFresh', 'deviceState', 'chamberLight', 'progressPercent', 'updatedAt'];
  if (!onlyKeys(body, fields) || typeof body.mqttConnected !== 'boolean' || typeof body.telemetryFresh !== 'boolean'
    || !(body.deviceState === null || typeof body.deviceState === 'string')
    || !(body.chamberLight === null || ['on', 'off', 'flashing'].includes(body.chamberLight))
    || !(body.progressPercent === null || (Number.isFinite(body.progressPercent) && body.progressPercent >= 0 && body.progressPercent <= 100))
    || !(body.updatedAt === null || (typeof body.updatedAt === 'string' && Number.isFinite(Date.parse(body.updatedAt)) && Date.parse(body.updatedAt) <= Date.now() + 10_000))
    || (body.telemetryFresh && (!body.updatedAt || !body.mqttConnected))) {
    return json({ error: 'invalid_heartbeat' }, 400);
  }
  const now = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO device_status(device_id, last_seen, telemetry_at, mqtt_connected, telemetry_fresh, printer_state, light_state, progress_percent)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(device_id) DO UPDATE SET last_seen = excluded.last_seen, telemetry_at = excluded.telemetry_at,
      mqtt_connected = excluded.mqtt_connected, telemetry_fresh = excluded.telemetry_fresh,
      printer_state = excluded.printer_state, light_state = excluded.light_state, progress_percent = excluded.progress_percent`)
    .bind(env.DEVICE_ID, now, body.updatedAt, body.mqttConnected ? 1 : 0, body.telemetryFresh ? 1 : 0,
      body.deviceState, body.chamberLight, body.progressPercent).run();
  return json({ ok: true, lastSeen: now });
}

async function submitResult(request, env, id) {
  let body;
  try { body = await readJson(request, 4096); } catch (error) { return json({ error: error.message === 'BODY_TOO_LARGE' ? 'request_too_large' : 'invalid_json' }, error.message === 'BODY_TOO_LARGE' ? 413 : 400); }
  const fields = ['status', 'mqttPublished', 'deviceAcknowledged', 'telemetryConfirmed', 'previousLight', 'currentLight', 'updatedAt', 'error'];
  if (!onlyKeys(body, fields) || !['SUCCEEDED', 'FAILED', 'UNKNOWN'].includes(body.status)
    || typeof body.mqttPublished !== 'boolean' || typeof body.deviceAcknowledged !== 'boolean' || typeof body.telemetryConfirmed !== 'boolean'
    || !(body.previousLight === null || ['on', 'off', 'flashing'].includes(body.previousLight))
    || !(body.currentLight === null || ['on', 'off', 'flashing'].includes(body.currentLight))
    || !(body.updatedAt === null || (typeof body.updatedAt === 'string' && Number.isFinite(Date.parse(body.updatedAt))))
    || !(body.error === null || (typeof body.error === 'string' && /^[A-Z0-9_]{1,64}$/.test(body.error)))) {
    return json({ error: 'invalid_result' }, 400);
  }
  if (body.status === 'SUCCEEDED' && !(body.mqttPublished && body.deviceAcknowledged && body.telemetryConfirmed)) return json({ error: 'success_requires_ack_and_telemetry' }, 400);
  const command = await env.DB.prepare('SELECT status, result, error FROM commands WHERE id = ? AND device_id = ?').bind(id, env.DEVICE_ID).first();
  if (!command) return json({ error: 'command_not_found' }, 404);
  const result = JSON.stringify({ mqttPublished: body.mqttPublished, deviceAcknowledged: body.deviceAcknowledged, telemetryConfirmed: body.telemetryConfirmed, previousLight: body.previousLight, currentLight: body.currentLight, updatedAt: body.updatedAt });
  if (command.status !== 'CLAIMED') {
    if (command.status === body.status && command.result === result && (command.error || null) === (body.error || null)) return json({ id, status: command.status, duplicate: true });
    return json({ error: 'invalid_state_transition' }, 409);
  }
  const now = new Date().toISOString();
  const [update] = await env.DB.batch([
    env.DB.prepare("UPDATE commands SET status = ?, completed_at = ?, result = ?, error = ? WHERE id = ? AND device_id = ? AND status = 'CLAIMED'")
      .bind(body.status, now, result, body.error, id, env.DEVICE_ID),
    env.DB.prepare(`INSERT INTO command_events(command_id, event, occurred_at, actor, detail)
      SELECT ?, ?, ?, 'gateway', ? WHERE EXISTS (SELECT 1 FROM commands WHERE id = ? AND status = ? AND completed_at = ?)`)
      .bind(id, body.status, now, body.error || null, id, body.status, now),
  ]);
  if (!update.meta.changes) return json({ error: 'invalid_state_transition' }, 409);
  return json({ id, status: body.status, completedAt: now });
}

export default {
  async fetch(request, env, ctx) {
    try {
      const authorized = await authorizeGateway(request, env);
      if (authorized === null) return json({ error: 'auth_store_unavailable' }, 503);
      if (!authorized) return json({ error: 'service_auth_required' }, 403);
      const url = new URL(request.url);
      if (request.method === 'POST' && url.pathname === '/api/device/heartbeat') return heartbeat(request, env);
      if (request.method === 'GET' && url.pathname === '/api/device/commands/next') {
        const command = await claimNext(env);
        return json({ command });
      }
      const match = url.pathname.match(/^\/api\/device\/commands\/([0-9a-f-]{36})\/result$/i);
      if (request.method === 'POST' && match) return submitResult(request, env, match[1]);
      return json({ error: 'not_found' }, 404);
    } catch {
      return json({ error: 'internal_error' }, 500);
    }
  },
};
