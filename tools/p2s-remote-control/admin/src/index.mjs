const DEVICE_ID = 'p2s-main';
const COMMAND_TTL_MS = 60_000;
const STATUS_MAX_AGE_MS = 20_000;
const RATE_LIMIT = 12;
const AUTH_FAILURE_LIMIT = 5;
const AUTH_ATTEMPT_LIMIT = 60;

const PAGE = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Taiyue P2S Control</title>
<style>
body{font:16px system-ui,sans-serif;max-width:620px;margin:3rem auto;padding:0 1rem;color:#171717}h1{font-size:1.5rem}.card{border:1px solid #ddd;border-radius:12px;padding:1rem;margin:1rem 0}.row{display:flex;justify-content:space-between;gap:1rem;padding:.4rem 0}.actions{display:flex;gap:.75rem}button{padding:.75rem 1.2rem;border:0;border-radius:8px;background:#171717;color:white;font-weight:650}button:disabled{opacity:.4}output{display:block;margin-top:1rem;white-space:pre-wrap}small{color:#555}
</style>
<h1>Taiyue P2S Control</h1>
<section class="card" aria-live="polite">
 <div class="row"><strong>Device</strong><span id="device">LOADING</span></div>
 <div class="row"><strong>Printer</strong><span id="printer">—</span></div>
 <div class="row"><strong>Light</strong><span id="light">—</span></div>
 <div class="row"><strong>Last Seen</strong><span id="seen">—</span></div>
 <div class="actions"><button id="on" disabled>LIGHT ON</button><button id="off" disabled>LIGHT OFF</button></div>
 <output id="latest">Loading status…</output>
 <button id="physical" disabled>RECORD MANUAL OBSERVATION</button>
</section>
<small>Commands require an idle printer and fresh telemetry. Manual observation is an operator statement, separate from device ACK and telemetry evidence.</small>
<script>
const el=(id)=>document.getElementById(id);let status;let latestId;
async function refresh(){try{const r=await fetch('/api/status',{cache:'no-store'});if(!r.ok)throw Error('Status unavailable');status=await r.json();el('device').textContent=status.connection;el('printer').textContent=status.printerState||'UNAVAILABLE';el('light').textContent=status.light||'UNAVAILABLE';el('seen').textContent=status.lastSeen||'UNAVAILABLE';const ready=status.connection==='ONLINE'&&['IDLE','FINISH'].includes(status.printerState)&&['on','off'].includes(status.light);el('on').disabled=!ready||status.light==='on';el('off').disabled=!ready||status.light==='off';latestId=status.latestCommand?.id;const c=status.latestCommand;el('latest').textContent=c?c.status+' · DEVICE ACK '+(c.result?.deviceAcknowledged?'PASS':'—')+' · TELEMETRY '+(c.result?.telemetryConfirmed?'PASS':'—')+(c.physicalConfirmedAt?' · MANUAL OBSERVATION RECORDED':''):'No command';el('physical').disabled=!(c?.status==='SUCCEEDED'&&!c.physicalConfirmedAt);}catch(e){el('device').textContent='OFFLINE';el('latest').textContent=e.message}}
async function send(value){el('on').disabled=el('off').disabled=true;try{const r=await fetch('/api/commands',{method:'POST',headers:{'content-type':'application/json','idempotency-key':crypto.randomUUID()},body:JSON.stringify({type:'light',value})});const data=await r.json();if(!r.ok)throw Error(data.error||'Command rejected');latestId=data.id;el('latest').textContent='QUEUED · '+data.id;for(let i=0;i<35;i++){await new Promise(resolve=>setTimeout(resolve,2000));const q=await fetch('/api/commands/'+data.id,{cache:'no-store'});if(!q.ok)break;const command=await q.json();el('latest').textContent=command.status+(command.error?' · '+command.error:'');if(['SUCCEEDED','FAILED','UNKNOWN','EXPIRED'].includes(command.status))break;}}catch(e){el('latest').textContent=e.message}finally{await refresh()}}
async function confirmPhysical(){if(!latestId)return;if(!confirm('Record your own observation of the physical light change? This is a manual statement, not sensor verification.'))return;el('physical').disabled=true;try{const r=await fetch('/api/commands/'+latestId+'/physical-confirmation',{method:'POST',headers:{'content-type':'application/json','idempotency-key':crypto.randomUUID()},body:JSON.stringify({observed:true})});const data=await r.json();if(!r.ok)throw Error(data.error||'Confirmation rejected');el('latest').textContent='MANUAL OBSERVATION RECORDED · '+latestId;await refresh()}catch(e){el('latest').textContent=e.message;el('physical').disabled=false}}
el('on').onclick=()=>send('on');el('off').onclick=()=>send('off');el('physical').onclick=confirmPhysical;refresh();setInterval(refresh,5000);
</script></html>`;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
  });
}

function hexToBytes(hex) {
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) return null;
  return Uint8Array.from(hex.match(/.{2}/g), (byte) => Number.parseInt(byte, 16));
}

function constantTimeEqual(left, right) {
  if (!left || !right || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

async function verifyPassword(password, encodedHash) {
  const match = /^pbkdf2-sha256\$(\d{6,7})\$([0-9a-f]{32})\$([0-9a-f]{64})$/i.exec(encodedHash || '');
  if (!match) return false;
  const [, iterations, saltHex, expectedHex] = match;
  if (password.length > 256) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const actual = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: hexToBytes(saltHex), iterations: Number(iterations) }, key, 256));
  return constantTimeEqual(actual, hexToBytes(expectedHex));
}

async function authorizeAdmin(request, env) {
  if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD_HASH) return { configured: false, actor: null };
  const value = request.headers.get('authorization') || '';
  let username = '';
  let password = '';
  try {
    if (!value.startsWith('Basic ')) throw new Error();
    const decoded = new TextDecoder().decode(Uint8Array.from(atob(value.slice(6)), (char) => char.charCodeAt(0)));
    const separator = decoded.indexOf(':');
    if (separator < 1) throw new Error();
    username = decoded.slice(0, separator);
    password = decoded.slice(separator + 1);
  } catch {
    return { configured: true, actor: null };
  }
  const usernameMatches = constantTimeEqual(new TextEncoder().encode(username), new TextEncoder().encode(env.ADMIN_USERNAME));
  const passwordMatches = await verifyPassword(password, env.ADMIN_PASSWORD_HASH);
  return { configured: true, actor: usernameMatches && passwordMatches ? username : null };
}

async function getStatus(env) {
  await expireStaleCommands(env);
  const [device, latest] = await Promise.all([
    env.DB.prepare('SELECT * FROM device_status WHERE device_id = ?').bind(DEVICE_ID).first(),
    env.DB.prepare('SELECT id, type, value, status, created_at, completed_at, error, result, physical_confirmed_at, physical_confirmed_by FROM commands WHERE device_id = ? ORDER BY created_at DESC LIMIT 1').bind(DEVICE_ID).first(),
  ]);
  const now = Date.now();
  const lastSeenMs = Date.parse(device?.last_seen || '');
  const telemetryMs = Date.parse(device?.telemetry_at || '');
  const connection = !device || !Number.isFinite(lastSeenMs) || now - lastSeenMs > STATUS_MAX_AGE_MS
    ? 'OFFLINE'
    : !device.mqtt_connected ? 'OFFLINE'
      : !device.telemetry_fresh || !Number.isFinite(telemetryMs) || now - telemetryMs > STATUS_MAX_AGE_MS ? 'STALE' : 'ONLINE';
  return {
    connection,
    printerState: connection === 'ONLINE' ? device.printer_state : null,
    light: connection === 'ONLINE' ? device.light_state : null,
    lastSeen: Number.isFinite(lastSeenMs) ? new Date(lastSeenMs).toISOString() : null,
    latestCommand: latest ? {
      id: latest.id,
      type: latest.type,
      value: latest.value,
      status: latest.status,
      createdAt: latest.created_at,
      completedAt: latest.completed_at,
      error: latest.error || null,
      result: latest.result ? JSON.parse(latest.result) : null,
      physicalConfirmedAt: latest.physical_confirmed_at,
      physicalConfirmedBy: latest.physical_confirmed_by,
    } : null,
  };
}

async function expireStaleCommands(env) {
  const now = new Date().toISOString();
  const claimedBefore = new Date(Date.now() - COMMAND_TTL_MS * 2).toISOString();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO command_events(command_id, event, occurred_at, actor)
      SELECT id, 'EXPIRED', ?, 'admin-worker' FROM commands WHERE device_id = ? AND status = 'QUEUED' AND expires_at <= ?`)
      .bind(now, DEVICE_ID, now),
    env.DB.prepare("UPDATE commands SET status = 'EXPIRED', completed_at = ? WHERE device_id = ? AND status = 'QUEUED' AND expires_at <= ?")
      .bind(now, DEVICE_ID, now),
    env.DB.prepare(`INSERT INTO command_events(command_id, event, occurred_at, actor, detail)
      SELECT id, 'UNKNOWN', ?, 'admin-worker', 'claim expired without automatic retry' FROM commands WHERE device_id = ? AND status = 'CLAIMED' AND claimed_at <= ?`)
      .bind(now, DEVICE_ID, claimedBefore),
    env.DB.prepare("UPDATE commands SET status = 'UNKNOWN', completed_at = ?, error = 'CLAIM_TIMEOUT_UNKNOWN' WHERE device_id = ? AND status = 'CLAIMED' AND claimed_at <= ?")
      .bind(now, DEVICE_ID, claimedBefore),
  ]);
}

async function consumeRateLimit(env, actor, limit = RATE_LIMIT) {
  const window = Math.floor(Date.now() / 60_000);
  const row = await env.DB.prepare(`
    INSERT INTO rate_limits(actor, window_started_at, request_count) VALUES (?, ?, 1)
    ON CONFLICT(actor) DO UPDATE SET
      request_count = CASE WHEN rate_limits.window_started_at = excluded.window_started_at THEN rate_limits.request_count + 1 ELSE 1 END,
      window_started_at = excluded.window_started_at
    RETURNING request_count
  `).bind(actor, window).first();
  return Number(row?.request_count || 0) <= limit;
}

async function rateLimitCount(env, actor) {
  const window = Math.floor(Date.now() / 60_000);
  const row = await env.DB.prepare('SELECT request_count FROM rate_limits WHERE actor = ? AND window_started_at = ?').bind(actor, window).first();
  return Number(row?.request_count || 0);
}

async function createCommand(request, env, actor) {
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  if (origin !== new URL(request.url).origin || (fetchSite && fetchSite !== 'same-origin')) return json({ error: 'csrf_rejected' }, 403);
  if (Number(request.headers.get('content-length') || 0) > 1024) return json({ error: 'request_too_large' }, 413);
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return json({ error: 'json_required' }, 415);
  const key = request.headers.get('idempotency-key') || '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) return json({ error: 'idempotency_key_required' }, 400);
  let body;
  try {
    const text = await request.text();
    if (text.length > 1024) return json({ error: 'request_too_large' }, 413);
    body = JSON.parse(text);
  } catch { return json({ error: 'invalid_json' }, 400); }
  if (!body || Array.isArray(body) || Object.keys(body).some((field) => !['type', 'value'].includes(field)) || body.type !== 'light' || !['on', 'off'].includes(body.value)) {
    return json({ error: 'unsupported_command' }, 400);
  }
  if (!(await consumeRateLimit(env, actor))) return json({ error: 'rate_limited' }, 429);

  const duplicate = await env.DB.prepare('SELECT id, type, value, status FROM commands WHERE device_id = ? AND idempotency_key = ?').bind(DEVICE_ID, key).first();
  if (duplicate) return duplicate.type === body.type && duplicate.value === body.value
    ? json({ id: duplicate.id, status: duplicate.status }, 200)
    : json({ error: 'idempotency_conflict' }, 409);

  const status = await getStatus(env);
  if (status.connection !== 'ONLINE') return json({ error: `device_${status.connection.toLowerCase()}` }, 409);
  if (!['IDLE', 'FINISH'].includes(status.printerState)) return json({ error: 'printer_busy' }, 409);
  if (!['on', 'off'].includes(status.light)) return json({ error: 'light_state_unavailable' }, 409);
  if (status.light === body.value) return json({ error: 'light_already_in_requested_state' }, 409);
  const active = await env.DB.prepare("SELECT id FROM commands WHERE device_id = ? AND status IN ('QUEUED', 'CLAIMED', 'UNKNOWN') LIMIT 1").bind(DEVICE_ID).first();
  if (active) return json({ error: 'command_in_progress', commandId: active.id }, 409);

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const expires = new Date(Date.now() + COMMAND_TTL_MS).toISOString();
  try {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO commands(id, device_id, type, value, status, idempotency_key, created_at, expires_at, requested_by)
        VALUES (?, ?, 'light', ?, 'QUEUED', ?, ?, ?, ?)`).bind(id, DEVICE_ID, body.value, key, now, expires, actor),
      env.DB.prepare("INSERT INTO command_events(command_id, event, occurred_at, actor) VALUES (?, 'QUEUED', ?, ?)").bind(id, now, actor),
    ]);
  } catch {
    return json({ error: 'command_in_progress_or_conflict' }, 409);
  }
  return json({ id, status: 'QUEUED', expiresAt: expires }, 202);
}

async function confirmPhysical(request, env, actor, id) {
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  if (origin !== new URL(request.url).origin || (fetchSite && fetchSite !== 'same-origin')) return json({ error: 'csrf_rejected' }, 403);
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return json({ error: 'json_required' }, 415);
  const key = request.headers.get('idempotency-key') || '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) return json({ error: 'idempotency_key_required' }, 400);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }
  if (!body || Array.isArray(body) || Object.keys(body).some((field) => field !== 'observed') || body.observed !== true) return json({ error: 'explicit_observation_required' }, 400);
  if (!(await consumeRateLimit(env, actor))) return json({ error: 'rate_limited' }, 429);
  const command = await env.DB.prepare('SELECT status, value, result, physical_confirmed_at, physical_confirmed_by FROM commands WHERE id = ? AND device_id = ?').bind(id, DEVICE_ID).first();
  if (!command) return json({ error: 'command_not_found' }, 404);
  if (command.physical_confirmed_at) return json({ id, status: command.status, physicalConfirmedAt: command.physical_confirmed_at, duplicate: true });
  const result = command.result ? JSON.parse(command.result) : null;
  if (command.status !== 'SUCCEEDED' || !result?.telemetryConfirmed || result.currentLight !== command.value) return json({ error: 'physical_confirmation_requires_matching_device_success' }, 409);
  const now = new Date().toISOString();
  const [update] = await env.DB.batch([
    env.DB.prepare("UPDATE commands SET physical_confirmed_at = ?, physical_confirmed_by = ? WHERE id = ? AND device_id = ? AND status = 'SUCCEEDED' AND physical_confirmed_at IS NULL")
      .bind(now, actor, id, DEVICE_ID),
    env.DB.prepare(`INSERT INTO command_events(command_id, event, occurred_at, actor)
      SELECT ?, 'PHYSICAL_CONFIRMED', ?, ? WHERE EXISTS (SELECT 1 FROM commands WHERE id = ? AND physical_confirmed_at = ? AND physical_confirmed_by = ?)`)
      .bind(id, now, actor, id, now, actor),
  ]);
  if (!update.meta.changes) return json({ error: 'physical_confirmation_already_recorded' }, 409);
  return json({ id, status: command.status, physicalConfirmedAt: now });
}

export default {
  async fetch(request, env, ctx) {
    try {
      if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD_HASH) return json({ error: 'admin_auth_not_configured' }, 503);
      const ip = request.headers.get('cf-connecting-ip') || 'unknown';
      let attemptAllowed;
      let previousFailures;
      try {
        attemptAllowed = await consumeRateLimit(env, `auth-attempt:${ip}`, AUTH_ATTEMPT_LIMIT);
        previousFailures = await rateLimitCount(env, `auth-fail:${ip}`);
      } catch {
        return json({ error: 'auth_rate_limit_unavailable' }, 503);
      }
      if (!attemptAllowed || previousFailures >= AUTH_FAILURE_LIMIT) return json({ error: 'rate_limited' }, 429);
      const auth = await authorizeAdmin(request, env);
      if (!auth.actor) {
        let allowed;
        try { allowed = await consumeRateLimit(env, `auth-fail:${ip}`, AUTH_FAILURE_LIMIT); }
        catch { return json({ error: 'auth_rate_limit_unavailable' }, 503); }
        return new Response(JSON.stringify({ error: allowed ? 'authentication_required' : 'rate_limited' }), {
          status: allowed ? 401 : 429,
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'www-authenticate': 'Basic realm="Taiyue P2S Admin", charset="UTF-8"' },
        });
      }
      const actor = auth.actor;
      const url = new URL(request.url);
      if (request.method === 'GET' && url.pathname === '/') {
        return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'" } });
      }
      if (request.method === 'GET' && url.pathname === '/api/status') return json(await getStatus(env));
      if (request.method === 'POST' && url.pathname === '/api/commands') return createCommand(request, env, actor);
      const match = url.pathname.match(/^\/api\/commands\/([0-9a-f-]{36})(?:\/physical-confirmation)?$/i);
      if (request.method === 'POST' && match && url.pathname.endsWith('/physical-confirmation')) return confirmPhysical(request, env, actor, match[1]);
      if (request.method === 'GET' && match && !url.pathname.endsWith('/physical-confirmation')) {
        const row = await env.DB.prepare('SELECT id, type, value, status, created_at, expires_at, claimed_at, completed_at, result, error, physical_confirmed_at, physical_confirmed_by FROM commands WHERE id = ? AND device_id = ?').bind(match[1], DEVICE_ID).first();
        if (!row) return json({ error: 'command_not_found' }, 404);
        return json({ ...row, result: row.result ? JSON.parse(row.result) : null, error: row.error || null });
      }
      return json({ error: 'not_found' }, 404);
    } catch {
      return json({ error: 'internal_error' }, 500);
    }
  },
};
