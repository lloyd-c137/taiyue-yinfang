import { Hono } from 'hono';
import { Env, Actor, one, all, stmt, id, now, notFound, conflict, unprocessable, auditStmt } from '../lib/core';
import { requireAuth, requireRole } from '../lib/auth';
import { kick, invalidate } from '../lib/hub';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const techDevices = new Hono<H>();
techDevices.use('*', requireAuth(), requireRole('TECH'));

const ONLINE_MS = 30_000;
const TEST_TTL_MS = 90_000;

techDevices.get('/:id/diagnostics', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, printerId = c.req.param('id');
  const printer = await one<any>(db, `SELECT id,name,model,serial,lan_ip,driver,connection_status,activation_level,
      last_connection_test_at AS lastTestAt,last_connection_error AS lastError,last_telemetry_at AS lastTelemetryAt,
      gateway_id AS gatewayId,(serial<>'' AND lan_ip<>'' AND access_code_enc IS NOT NULL) AS configured
    FROM printers WHERE id=? AND store_id=?`, printerId, actor.storeId);
  if (!printer) throw notFound('找不到这台打印机');
  const gateway = printer.gatewayId ? await one<any>(db, `SELECT id,name,version,last_seen_at AS lastSeenAt FROM gateways
      WHERE id=? AND store_id=? AND revoked_at IS NULL`, printer.gatewayId, actor.storeId) : null;
  const tests = await all<any>(db, `SELECT id,status,network_result AS network,tls_result AS tls,identity_result AS identity,
      mqtt_auth_result AS mqttAuth,subscribe_result AS subscribe,telemetry_result AS telemetry,ftps_result AS ftps,
      error_code AS errorCode,started_at AS startedAt,completed_at AS completedAt
    FROM printer_connection_tests WHERE printer_id=? ORDER BY started_at DESC LIMIT 10`, printerId);
  return c.json({ printer, gateway: gateway && { ...gateway, online: isRecent(gateway.lastSeenAt) }, tests });
});

techDevices.post('/:id/diagnostics', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, printerId = c.req.param('id');
  const printer = await one<any>(db, `SELECT p.id,p.store_id AS storeId,p.name,p.model,p.serial,p.lan_ip AS lanIp,
      p.access_code_enc AS accessCodeEnc,p.driver,p.gateway_id AS gatewayId,g.last_seen_at AS gatewayLastSeen,
      g.revoked_at AS gatewayRevoked FROM printers p LEFT JOIN gateways g ON g.id=p.gateway_id AND g.store_id=p.store_id
    WHERE p.id=? AND p.store_id=?`, printerId, actor.storeId);
  if (!printer) throw notFound('找不到这台打印机');
  if (printer.driver !== 'LAN' || printer.model !== 'Bambu Lab P2S') throw conflict('连接诊断只支持局域网直连的 P2S', 'P2S_UNSUPPORTED');
  if (!printer.gatewayId || printer.gatewayRevoked || !isRecent(printer.gatewayLastSeen)) throw conflict('这台打印机所属的网关未连接', 'GATEWAY_OFFLINE');
  if (!printer.serial || !printer.lanIp || !printer.accessCodeEnc) throw unprocessable('请先补齐打印机序列号、局域网地址和访问码', 'PRINTER_SETUP_INCOMPLETE');
  const active = await one(db, `SELECT id FROM printer_connection_tests WHERE printer_id=? AND status IN ('QUEUED','RUNNING')`, printerId);
  if (active) throw conflict('这台打印机已有连接诊断正在进行', 'DIAGNOSTIC_IN_PROGRESS');

  const testId = id(), timestamp = now(), expiresAt = new Date(Date.now() + TEST_TTL_MS).toISOString();
  try {
    await db.batch([
      stmt(db, `INSERT INTO printer_connection_tests (id,printer_id,gateway_id,status,requested_by,started_at,expires_at)
        VALUES (?,?,?,'QUEUED',?,?,?)`, testId, printerId, printer.gatewayId, actor.id, timestamp, expiresAt),
      stmt(db, `INSERT INTO gateway_commands (id,store_id,gateway_id,printer_id,type,dedupe_key,payload_json,created_at)
        VALUES (?,?,?,?,'printer.probe',?,?,?)`, testId, actor.storeId, printer.gatewayId, printerId,
        `printer-probe:${printerId}:${testId}`, JSON.stringify({ testId, printerId }), timestamp),
      auditStmt(db, actor.id, 'printer.connection_test.requested', 'printer', printerId, { testId, gatewayId: printer.gatewayId }),
    ]);
  } catch (error) {
    if (/UNIQUE|constraint/i.test(String((error as any)?.message ?? error))) throw conflict('这台打印机已有连接诊断正在进行', 'DIAGNOSTIC_IN_PROGRESS');
    throw error;
  }
  kick(c.env, actor.storeId, (promise) => c.executionCtx.waitUntil(promise));
  invalidate(c.env, actor.storeId, { roles: ['ADMIN'], keys: [`printer:${printerId}`, 'printers'] }, (promise) => c.executionCtx.waitUntil(promise));
  return c.json({ id: testId, status: 'QUEUED', expiresAt }, 202);
});

function isRecent(value: unknown) {
  const timestamp = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) && Date.now() - timestamp >= -5_000 && Date.now() - timestamp <= ONLINE_MS;
}
