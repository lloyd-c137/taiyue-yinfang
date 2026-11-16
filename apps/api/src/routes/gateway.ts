import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { Env, ApiError, one, now, id, auditStmt } from '../lib/core';
import { sha256Hex, randomToken, hmacHex, encrypt } from '../lib/crypto';
import { hubStub } from '../lib/hub';
import { loadSession, COOKIE } from '../lib/auth';

type H = { Bindings: Env };
export const gateway = new Hono<H>();

/** One-use, short-lived local pairing code. It is exchanged for the normal Gateway bearer token. */
gateway.post('/pair', async (c) => {
  const body = await c.req.json<any>().catch(() => null);
  if (!body || Object.keys(body).length !== 1 || typeof body.code !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(body.code)) {
    throw new ApiError(400, 'INVALID_PAIRING_CODE', 'invalid pairing code');
  }
  const timestamp = now(), codeHash = await sha256Hex(body.code), gatewayId = id();
  const token = `tyg_${randomToken(32)}`;
  const signKey = await hmacHex(token, 'taiyue-cmd');
  const encryptedSignKey = await encrypt(c.env.DATA_KEY, signKey);
  const result = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE gateway_pairings SET used_at=?,gateway_id=? WHERE code_hash=? AND used_at IS NULL AND expires_at>? AND
      NOT EXISTS (SELECT 1 FROM gateways g WHERE g.store_id=gateway_pairings.store_id AND g.revoked_at IS NULL AND g.last_seen_at>?)
      RETURNING store_id,name`).bind(timestamp, gatewayId, codeHash, timestamp, new Date(Date.now() - 30_000).toISOString()),
    c.env.DB.prepare(`INSERT INTO gateways(id,store_id,name,token_hash,sign_key_enc,created_at)
      SELECT ?,store_id,name,?,?,? FROM gateway_pairings WHERE code_hash=? AND used_at=? AND gateway_id=?`)
      .bind(gatewayId, await sha256Hex(token), encryptedSignKey, timestamp, codeHash, timestamp, gatewayId),
    c.env.DB.prepare(`INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail_json,ip,created_at)
      SELECT ?,created_by,'gateway.paired','gateway',?,'{}',NULL,? FROM gateway_pairings WHERE code_hash=? AND used_at=? AND gateway_id=?`)
      .bind(id(), gatewayId, timestamp, codeHash, timestamp, gatewayId),
  ]);
  if (!result[1]?.meta?.changes) throw new ApiError(401, 'PAIRING_EXPIRED_OR_USED', 'pairing code expired, was used, or a Gateway is already online');
  return c.json({ gatewayId, token }, 201, { 'cache-control': 'no-store' });
});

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
const ALLOWED_WRITE = /^(models|tasks)\/[0-9A-Z]{26}\/[A-Za-z0-9._-]{1,80}$/;

gateway.get('/files/*', async (c) => {
  await gw(c);
  const key = decodeURIComponent(c.req.path.replace(/^.*?\/gateway\/files\//, ''));
  if (!ALLOWED_READ.test(key)) throw new ApiError(403, 'FORBIDDEN', 'not allowed');
  const obj = await c.env.FILES.get(key);
  if (!obj) throw new ApiError(404, 'NOT_FOUND', 'missing');
  return new Response(obj.body, { headers: { 'content-type': obj.httpMetadata?.contentType ?? 'application/octet-stream' } });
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
