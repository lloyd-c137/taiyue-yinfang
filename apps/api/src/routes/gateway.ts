import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { Env, ApiError, one, now, sameOriginRequest } from '../lib/core';
import { sha256Hex } from '../lib/crypto';
import { hubStub } from '../lib/hub';
import { loadSession, COOKIE } from '../lib/auth';
import { assertGatewayCanReadFile, assertGatewayCanWriteFile } from '../services/file-access';

type H = { Bindings: Env };
export const gateway = new Hono<H>();
let activeSliceUploads = 0;

async function gw(c: any) {
  const auth = c.req.header('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'missing token');
  const g = await one<{ id: string; store_id: string }>(c.env.DB, 'SELECT id, store_id FROM gateways WHERE token_hash=? AND revoked_at IS NULL', await sha256Hex(token));
  if (!g) throw new ApiError(401, 'UNAUTHENTICATED', 'bad token');
  return g;
}

/** 网关长连接（出站 WSS） */
gateway.get('/connect', async (c) => {
  if (c.req.header('upgrade') !== 'websocket') throw new ApiError(426, 'UPGRADE', 'websocket required');
  const g = await gw(c);
  await c.env.DB.prepare('UPDATE gateways SET last_seen_at=? WHERE id=?').bind(now(), g.id).run();
  const req = new Request('https://hub/ws/gateway', { headers: { upgrade: 'websocket', 'x-gateway-id': g.id, 'x-store-id': g.store_id } });
  return hubStub(c.env, g.store_id).fetch(req);
});

gateway.get('/files/*', async (c) => {
  const gatewayIdentity = await gw(c);
  const key = decodeURIComponent(c.req.path.replace(/^.*?\/gateway\/files\//, ''));
  await assertGatewayCanReadFile(c.env.DB, gatewayIdentity, key);
  const obj = await c.env.FILES.get(key);
  if (!obj) throw new ApiError(404, 'NOT_FOUND', 'missing');
  return new Response(obj.body, { headers: { 'content-type': obj.httpMetadata?.contentType ?? 'application/octet-stream', 'content-length': String(obj.size), 'cache-control': 'no-store' } });
});

gateway.put('/files/*', async (c) => {
  const g = await gw(c);
  const key = decodeURIComponent(c.req.path.replace(/^.*?\/gateway\/files\//, ''));
  await assertGatewayCanWriteFile(c.env.DB, g, key);
  // This Worker buffers once for SHA-256 and again for bounded 3MF inspection; keep the slice artifact well below the 128 MiB isolate cap.
  const sliceUpload = /^model-slice-jobs\/[0-9A-Z]{26}\/output\.gcode\.3mf$/.test(key);
  const maxBytes = sliceUpload ? 24 * 1024 * 1024 : 200 * 1024 * 1024;
  if (sliceUpload && activeSliceUploads >= 1) throw new ApiError(429, 'SLICE_UPLOAD_BUSY', 'slice upload is busy');
  if (sliceUpload) activeSliceUploads++;
  try {
    const announced = Number(c.req.header('content-length'));
    if (!Number.isSafeInteger(announced) || announced < 1 || announced > maxBytes || !c.req.raw.body) throw new ApiError(413, 'TOO_LARGE', 'too large');
    const reader = c.req.raw.body.getReader(), chunks: Uint8Array[] = [];
    let received = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > maxBytes || received > announced) throw new ApiError(413, 'TOO_LARGE', 'too large');
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    if (received !== announced) throw new ApiError(400, 'BODY_LENGTH_MISMATCH', 'invalid body length');
    const buf = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) { buf.set(chunk, offset); offset += chunk.byteLength; }
    const ct = c.req.header('content-type') ?? 'application/octet-stream';
    const kind = key.startsWith('model-slice-jobs/') ? 'model_slice' : key.endsWith('.png') ? 'proof' : key.endsWith('.3mf') ? 'sliced' : key.includes('handle') ? 'handle_stl' : 'base_stl';
    const sha = await sha256Hex(buf.buffer as ArrayBuffer);
    await c.env.FILES.put(key, buf, { httpMetadata: { contentType: ct } });
    await c.env.DB.prepare('INSERT OR REPLACE INTO files (key, kind, content_type, size, sha256, created_by, created_at) VALUES (?,?,?,?,?,?,?)').bind(key, kind, ct, buf.byteLength, sha, `gateway:${g.id}`, now()).run();
    return c.json({ key, size: buf.byteLength, sha256: sha });
  } finally { if (sliceUpload) activeSliceUploads--; }
});

/** 浏览器实时通道 */
export const realtime = new Hono<H>();
realtime.get('/', async (c) => {
  if (c.req.header('upgrade') !== 'websocket') throw new ApiError(426, 'UPGRADE', 'websocket required');
  if (!sameOriginRequest(c.req.raw, c.env.APP_ENV)) throw new ApiError(403, 'CSRF', '请求来源不对');
  const s = await loadSession(c.env, getCookie(c, COOKIE));
  if (!s) throw new ApiError(401, 'UNAUTHENTICATED', '请先登录');
  const req = new Request('https://hub/ws/browser', { headers: { upgrade: 'websocket', 'x-user-id': s.user_id, 'x-user-role': s.role, 'x-session-id': s.id, 'x-store-id': s.store_id } });
  return hubStub(c.env, s.store_id).fetch(req);
});
