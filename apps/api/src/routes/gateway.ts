import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { Env, ApiError, one, now } from '../lib/core';
import { sha256Hex } from '../lib/crypto';
import { hubStub } from '../lib/hub';
import { loadSession, COOKIE } from '../lib/auth';

type H = { Bindings: Env };
export const gateway = new Hono<H>();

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

const ALLOWED_READ = /^(models|tasks|fonts)\//;
// 模型 ID：ULID，或 MakerWorld 清单导入的 mw-<模型号>
const ALLOWED_WRITE = /^(?:(?:models|tasks)\/[0-9A-Z]{26}|models\/mw-[0-9]{1,12})\/[A-Za-z0-9._-]{1,80}$/;

gateway.get('/files/*', async (c) => {
  const gatewayIdentity = await gw(c);
  const key = decodeURIComponent(c.req.path.replace(/^.*?\/gateway\/files\//, ''));
  const printerUpload = /^printer-uploads\/([0-9A-Z]{26})\/([0-9A-Z]{26})\/payload$/.exec(key);
  if (printerUpload) {
    const assigned = await one<any>(c.env.DB, 'SELECT id FROM printers WHERE id=? AND gateway_id=? AND store_id=?', printerUpload[1], gatewayIdentity.id, gatewayIdentity.store_id);
    const operation = await one<any>(c.env.DB, `SELECT id,status,object_key FROM printer_file_operations WHERE id=? AND printer_id=? AND gateway_id=? AND kind='UPLOAD'`, printerUpload[2], printerUpload[1], gatewayIdentity.id);
    if (!assigned || !operation || operation.status !== 'RUNNING' || operation.object_key !== key) throw new ApiError(403, 'FORBIDDEN', 'not allowed');
  } else if (!ALLOWED_READ.test(key)) throw new ApiError(403, 'FORBIDDEN', 'not allowed');
  const obj = await c.env.FILES.get(key);
  if (!obj) throw new ApiError(404, 'NOT_FOUND', 'missing');
  return new Response(obj.body, { headers: { 'content-type': obj.httpMetadata?.contentType ?? 'application/octet-stream', 'content-length': String(obj.size), 'cache-control': 'no-store' } });
});

gateway.put('/files/*', async (c) => {
  const g = await gw(c);
  const key = decodeURIComponent(c.req.path.replace(/^.*?\/gateway\/files\//, ''));
  if (!ALLOWED_WRITE.test(key)) throw new ApiError(403, 'FORBIDDEN', 'bad key');
  const buf = await c.req.arrayBuffer();
  if (buf.byteLength > 200 * 1024 * 1024) throw new ApiError(413, 'TOO_LARGE', 'too large');
  const ct = c.req.header('content-type') ?? 'application/octet-stream';
  const kind = key.endsWith('.png') ? 'proof' : key.endsWith('.3mf') ? 'sliced' : key.includes('handle') ? 'handle_stl' : 'base_stl';
  const sha = await sha256Hex(buf);
  await c.env.FILES.put(key, buf, { httpMetadata: { contentType: ct } });
  await c.env.DB.prepare('INSERT OR REPLACE INTO files (key, kind, content_type, size, sha256, created_by, created_at) VALUES (?,?,?,?,?,?,?)').bind(key, kind, ct, buf.byteLength, sha, `gateway:${g.id}`, now()).run();
  return c.json({ key, sha256: sha });
});

/** 浏览器实时通道 */
export const realtime = new Hono<H>();
realtime.get('/', async (c) => {
  if (c.req.header('upgrade') !== 'websocket') throw new ApiError(426, 'UPGRADE', 'websocket required');
  const s = await loadSession(c.env, getCookie(c, COOKIE));
  if (!s || s.mfa_pending) throw new ApiError(401, 'UNAUTHENTICATED', '请先登录');
  const req = new Request('https://hub/ws/browser', { headers: { upgrade: 'websocket', 'x-user-id': s.user_id, 'x-user-role': s.role, 'x-store-id': s.store_id } });
  return hubStub(c.env, s.store_id).fetch(req);
});
