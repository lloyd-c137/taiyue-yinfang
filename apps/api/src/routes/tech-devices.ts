import { Hono } from 'hono';
import { Env, Actor, one, all, stmt, id, now, notFound, conflict, unprocessable, bad, auditStmt } from '../lib/core';
import { requireAuth, requireRole } from '../lib/auth';
import { kick, invalidate } from '../lib/hub';
import { sha256Hex } from '../lib/crypto';
import { inspectSliced3MF } from '../lib/p2s-3mf';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const techDevices = new Hono<H>();
techDevices.use('*', requireAuth(), requireRole('TECH'));

const ONLINE_MS = 30_000;
const TEST_TTL_MS = 90_000;
const FTPS_FRESH_MS = 5 * 60_000;
const MAX_UPLOAD_BYTES = 24 * 1024 * 1024;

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

techDevices.get('/:id/files', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, printerId = c.req.param('id');
  const printer = await one<any>(db, `SELECT p.id,p.name,p.model,p.driver,p.status,p.current_task_id AS currentTaskId,
      p.last_telemetry_at AS lastTelemetryAt,p.gateway_id AS gatewayId,g.name AS gatewayName,g.last_seen_at AS gatewayLastSeen,
      t.ftps_result AS ftps,t.completed_at AS ftpsCheckedAt
    FROM printers p LEFT JOIN gateways g ON g.id=p.gateway_id AND g.store_id=p.store_id
    LEFT JOIN printer_connection_tests t ON t.id=(SELECT id FROM printer_connection_tests WHERE printer_id=p.id ORDER BY started_at DESC LIMIT 1)
    WHERE p.id=? AND p.store_id=?`, printerId, actor.storeId);
  if (!printer) throw notFound('找不到这台打印机');
  const [operations, activeFile, activeNative, activePrint] = await Promise.all([
    all<any>(db, `SELECT id,kind,status,file_name AS fileName,expected_size AS size,progress_bytes AS progressBytes,
        progress_total AS progressTotal,result_json AS resultJson,error_code AS errorCode,created_at AS createdAt,completed_at AS completedAt
      FROM printer_file_operations WHERE printer_id=? ORDER BY created_at DESC LIMIT 20`, printerId),
    one(db, "SELECT id FROM printer_file_operations WHERE printer_id=? AND status IN ('QUEUED','RUNNING','UNKNOWN')", printerId),
    one(db, "SELECT id FROM printer_native_operations WHERE printer_id=? AND status IN ('QUEUED','SENT','ACKED','PRINTING','PAUSED','UNKNOWN')", printerId),
    one(db, "SELECT id FROM print_tasks WHERE printer_id=? AND status IN ('PREPARING','READY','STARTING','PRINTING','PAUSED') LIMIT 1", printerId),
  ]);
  return c.json({
    printer: { id: printer.id, name: printer.name, model: printer.model, driver: printer.driver, status: printer.status,
      lastTelemetryAt: printer.lastTelemetryAt, gatewayId: printer.gatewayId },
    gateway: { name: printer.gatewayName, online: isRecent(printer.gatewayLastSeen) },
    ftps: { result: printer.ftps ?? 'NOT_TESTED', checkedAt: printer.ftpsCheckedAt,
      fresh: printer.ftps === 'PASS' && isWithin(printer.ftpsCheckedAt, FTPS_FRESH_MS) },
    canList: canList(printer, !!activeFile),
    canUpload: canUpload(printer, !!activeFile, !!activeNative, !!activePrint),
    blockedReason: fileGateReason(printer, !!activeFile, !!activeNative, !!activePrint),
    operations: operations.map((operation) => ({ ...operation, result: safeOperationResult(operation.resultJson), resultJson: undefined })),
  });
});

techDevices.post('/:id/files/list', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, printerId = c.req.param('id');
  const { printer, gateway } = await requireFileReady(c, printerId, actor.storeId);
  const active = await one(db, "SELECT id FROM printer_file_operations WHERE printer_id=? AND status IN ('QUEUED','RUNNING','UNKNOWN')", printerId);
  if (active) throw conflict('这台打印机已有文件操作，完成或核对后再试', 'P2S_FILE_OPERATION_ACTIVE');
  const timestamp = now(), operationId = id(), expiresAt = new Date(Date.now() + TEST_TTL_MS).toISOString();
  try {
    await db.batch([
      stmt(db, `INSERT INTO printer_file_operations (id,printer_id,gateway_id,actor_id,kind,status,created_at,updated_at)
        VALUES (?,?,?,?,'LIST','QUEUED',?,?)`, operationId, printerId, gateway.id, actor.id, timestamp, timestamp),
      stmt(db, `INSERT INTO gateway_commands (id,store_id,gateway_id,printer_id,type,dedupe_key,payload_json,created_at)
        VALUES (?,?,?,?,'printer.files.list',?,?,?)`, operationId, actor.storeId, gateway.id, printerId,
        `printer-files-list:${operationId}`, JSON.stringify({ operationId, printerId }), timestamp),
      auditStmt(db, actor.id, 'printer.file.list.requested', 'printer', printerId, { operationId, gatewayId: gateway.id }),
    ]);
  } catch (error) {
    if (/UNIQUE|constraint/i.test(String((error as any)?.message ?? error))) throw conflict('这台打印机已有文件操作，完成或核对后再试', 'P2S_FILE_OPERATION_ACTIVE');
    throw error;
  }
  kick(c.env, actor.storeId, (promise) => c.executionCtx.waitUntil(promise));
  invalidate(c.env, actor.storeId, { roles: ['ADMIN'], keys: [`printer:${printerId}`] }, (promise) => c.executionCtx.waitUntil(promise));
  return c.json({ id: operationId, status: 'QUEUED', expiresAt }, 202);
});

techDevices.post('/:id/files/upload', async (c) => {
  const actor = c.get('actor'), db = c.env.DB, printerId = c.req.param('id');
  const form = await readBoundedMultipart(c.req.raw, MAX_UPLOAD_BYTES + 64 * 1024);
  const file = form.get('file'), onsiteConfirmed = form.get('onsiteConfirmed');
  if (!(file instanceof File)) throw bad('请选择已切片的 .gcode.3mf 文件', 'P2S_FILE_REQUIRED');
  if (onsiteConfirmed !== 'true') throw unprocessable('请确认你在设备旁并授权这次文件上传', 'ONSITE_CONFIRMATION_REQUIRED');
  if (file.size < 1 || file.size > MAX_UPLOAD_BYTES) throw unprocessable('文件大小必须在 1 字节到 24 MiB 之间', 'P2S_FILE_SIZE_LIMIT');
  const originalName = file.name.split(/[\\/]/).at(-1) ?? '';
  if (!/^[A-Za-z0-9][A-Za-z0-9._ -]{0,100}\.gcode\.3mf$/i.test(originalName)) throw unprocessable('只支持文件名格式正确的 .gcode.3mf 切片文件', 'P2S_FILE_TYPE_INVALID');
  const { printer, gateway } = await requireFileReady(c, printerId, actor.storeId);
  const [active, activeNative, activePrint] = await Promise.all([
    one(db, "SELECT id FROM printer_file_operations WHERE printer_id=? AND status IN ('QUEUED','RUNNING','UNKNOWN')", printerId),
    one(db, "SELECT id FROM printer_native_operations WHERE printer_id=? AND status IN ('QUEUED','SENT','ACKED','PRINTING','PAUSED','UNKNOWN')", printerId),
    one(db, "SELECT id FROM print_tasks WHERE printer_id=? AND status IN ('PREPARING','READY','STARTING','PRINTING','PAUSED') LIMIT 1", printerId),
  ]);
  if (!canUpload(printer, !!active, !!activeNative, !!activePrint)) throw conflict(fileGateReason(printer, !!active, !!activeNative, !!activePrint) ?? '当前设备不能上传文件', active ? 'P2S_FILE_OPERATION_ACTIVE' : 'P2S_UPLOAD_NOT_READY');
  const fileKey = c.req.header('idempotency-key');
  if (!fileKey || !/^[A-Za-z0-9._:-]{8,80}$/.test(fileKey)) throw bad('上传请求缺少有效的幂等标识', 'IDEMPOTENCY_KEY_REQUIRED');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength !== file.size) throw unprocessable('文件读取不完整，请重新选择文件', 'P2S_FILE_READ_FAILED');
  const sha256 = await sha256Hex(bytes.buffer as ArrayBuffer);
  const requestFingerprint = await sha256Hex(`${printerId}\n${originalName}\n${file.size}\n${sha256}\n${onsiteConfirmed}`);
  const dedupeKey = `printer-upload:${printerId}:${fileKey}`;
  const prior = await one<any>(db, `SELECT o.id,o.status,o.error_code AS errorCode,o.metadata_json AS metadataJson
    FROM gateway_commands c JOIN printer_file_operations o ON o.id=c.id
    WHERE c.dedupe_key=? AND c.store_id=?`, dedupeKey, actor.storeId);
  if (prior) {
    let previous: any = null; try { previous = JSON.parse(prior.metadataJson ?? 'null'); } catch { /* invalid historical metadata fails closed */ }
    if (previous?.requestFingerprint !== requestFingerprint) throw conflict('同一个上传标识不能用于不同文件', 'IDEMPOTENCY_CONFLICT');
    return c.json({ id: prior.id, status: prior.status, errorCode: prior.errorCode ?? null, replay: true }, prior.status === 'QUEUED' ? 202 : 200);
  }
  const inspected = await inspectSliced3MF(originalName, bytes);
  if (inspected.kind !== 'SLICED' || !inspected.printable || inspected.printerModelId !== 'Bambu Lab P2S') {
    throw unprocessable('文件未通过 P2S 切片工程检查，或文件内机型与 P2S 不匹配', 'P2S_SLICED_FILE_INVALID', { reason: inspected.kind === 'SLICED' ? 'PRINTER_MODEL_MISMATCH' : inspected.reason });
  }
  const timestamp = now(), operationId = id(), expiresAt = new Date(Date.now() + TEST_TTL_MS).toISOString();
  const objectKey = `printer-uploads/${printerId}/${operationId}/payload`;
  const fileName = `ty-${operationId.toLowerCase()}.gcode.3mf`;
  const safeMetadata = safeSlicedMetadata(inspected);
  const operationMetadata = JSON.stringify({ ...safeMetadata, requestFingerprint, originalName });
  await c.env.FILES.put(objectKey, bytes, { httpMetadata: { contentType: 'application/vnd.ms-package.3dmanufacturing-3dmodel+zip' }, customMetadata: { sha256, operationId, printerId } });
  try {
    const inserted = await db.batch([
      stmt(db, `INSERT INTO printer_file_operations (id,printer_id,gateway_id,actor_id,kind,status,file_name,object_key,expected_size,expected_sha256,progress_total,metadata_json,created_at,updated_at)
        SELECT ?,p.id,?,?, 'UPLOAD','QUEUED',?,?,?,?,?,?,?,? FROM printers p WHERE p.id=? AND p.store_id=? AND p.status='IDLE'
          AND p.current_task_id IS NULL AND p.maintenance=0 AND p.needs_bed_clear=0
          AND NOT EXISTS (SELECT 1 FROM print_tasks t WHERE t.printer_id=p.id AND t.status IN ('PREPARING','READY','STARTING','PRINTING','PAUSED'))
          AND NOT EXISTS (SELECT 1 FROM printer_native_operations n WHERE n.printer_id=p.id AND n.status IN ('QUEUED','SENT','ACKED','PRINTING','PAUSED','UNKNOWN'))
          AND NOT EXISTS (SELECT 1 FROM printer_file_operations o WHERE o.printer_id=p.id AND o.status IN ('QUEUED','RUNNING','UNKNOWN'))`,
        operationId, gateway.id, actor.id, fileName, objectKey, bytes.byteLength, sha256, bytes.byteLength, operationMetadata, timestamp, timestamp, printerId, actor.storeId),
      stmt(db, `INSERT INTO files (key,kind,content_type,size,sha256,created_by,created_at)
        SELECT ?, 'printer_upload', ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM printer_file_operations WHERE id=?)`,
        objectKey, 'application/vnd.ms-package.3dmanufacturing-3dmodel+zip', bytes.byteLength, sha256, actor.id, timestamp, operationId),
      stmt(db, `INSERT INTO gateway_commands (id,store_id,gateway_id,printer_id,type,dedupe_key,payload_json,created_at)
        SELECT ?,?,?,?,'printer.file.upload',?,?,? WHERE EXISTS (SELECT 1 FROM printer_file_operations WHERE id=?)`, operationId, actor.storeId, gateway.id, printerId, dedupeKey,
        JSON.stringify({ operationId, printerId, fileName, objectKey, size: bytes.byteLength, sha256 }), timestamp, operationId),
      stmt(db, `INSERT INTO audit_logs (id,actor_id,action,entity_type,entity_id,detail_json,ip,created_at)
        SELECT ?,?,'printer.file.upload.requested','printer',?,?,?,NULL,? WHERE EXISTS (SELECT 1 FROM printer_file_operations WHERE id=?)`,
        id(), actor.id, printerId, JSON.stringify({ operationId, gatewayId: gateway.id, fileName, size: bytes.byteLength, sha256, onsiteConfirmed: true }), timestamp, operationId),
    ]);
    if (Number(inserted[0]?.meta?.changes ?? 0) !== 1) throw conflict('打印机已不空闲，或已有设备、打印、文件操作待处理', 'P2S_UPLOAD_NOT_READY');
  } catch (error) {
    await c.env.FILES.delete(objectKey).catch(() => undefined);
    if (/UNIQUE|constraint/i.test(String((error as any)?.message ?? error))) throw conflict('这台打印机已有文件操作，或上传标识已使用', 'P2S_FILE_OPERATION_ACTIVE');
    throw error;
  }
  kick(c.env, actor.storeId, (promise) => c.executionCtx.waitUntil(promise));
  invalidate(c.env, actor.storeId, { roles: ['ADMIN'], keys: [`printer:${printerId}`] }, (promise) => c.executionCtx.waitUntil(promise));
  return c.json({ id: operationId, status: 'QUEUED', fileName, size: bytes.byteLength, sha256, expiresAt }, 202);
});

function isRecent(value: unknown) {
  const timestamp = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) && Date.now() - timestamp >= -5_000 && Date.now() - timestamp <= ONLINE_MS;
}

async function requireFileReady(c: any, printerId: string, storeId: string) {
  const printer = await one<any>(c.env.DB, `SELECT p.id,p.store_id AS storeId,p.name,p.model,p.driver,p.status,p.current_task_id AS currentTaskId,
      p.last_telemetry_at AS lastTelemetryAt,p.gateway_id AS gatewayId,g.last_seen_at AS gatewayLastSeen,g.revoked_at AS gatewayRevoked
    FROM printers p LEFT JOIN gateways g ON g.id=p.gateway_id AND g.store_id=p.store_id WHERE p.id=? AND p.store_id=?`, printerId, storeId);
  if (!printer) throw notFound('找不到这台打印机');
  if (printer.driver !== 'LAN' || printer.model !== 'Bambu Lab P2S') throw conflict('文件管理仅支持局域网连接的 P2S', 'P2S_UNSUPPORTED');
  if (!printer.gatewayId || printer.gatewayRevoked || !isRecent(printer.gatewayLastSeen)) throw conflict('这台打印机所属的网关未连接', 'GATEWAY_OFFLINE');
  if (!isRecent(printer.lastTelemetryAt)) throw conflict('设备遥测已过期，请先确认打印机与网关连接正常', 'P2S_TELEMETRY_STALE');
  const test = await one<any>(c.env.DB, `SELECT ftps_result AS ftps,completed_at AS completedAt FROM printer_connection_tests
    WHERE printer_id=? ORDER BY started_at DESC LIMIT 1`, printerId);
  if (test?.ftps !== 'PASS' || !isWithin(test?.completedAt, FTPS_FRESH_MS)) throw conflict('请先运行连接诊断，并确认最近 5 分钟内的 FTPS 检查通过', 'P2S_FTPS_NOT_VERIFIED');
  return { printer, gateway: { id: printer.gatewayId } };
}

function canList(printer: any, activeFile: boolean) {
  return printer.driver === 'LAN' && printer.model === 'Bambu Lab P2S' && isRecent(printer.gatewayLastSeen) &&
    isRecent(printer.lastTelemetryAt) && printer.ftps === 'PASS' && isWithin(printer.ftpsCheckedAt, FTPS_FRESH_MS) && !activeFile;
}
function canUpload(printer: any, activeFile: boolean, activeNative: boolean, activePrint: boolean) {
  return canList(printer, activeFile) && printer.status === 'IDLE' && !printer.currentTaskId && !activeNative && !activePrint;
}
function fileGateReason(printer: any, activeFile: boolean, activeNative: boolean, activePrint: boolean) {
  if (printer.driver !== 'LAN' || printer.model !== 'Bambu Lab P2S') return '仅支持局域网连接的 P2S';
  if (!isRecent(printer.gatewayLastSeen)) return '网关未连接';
  if (!isRecent(printer.lastTelemetryAt)) return '设备遥测已过期';
  if (printer.ftps !== 'PASS' || !isWithin(printer.ftpsCheckedAt, FTPS_FRESH_MS)) return '请先运行并通过最近 5 分钟内的 FTPS 连接诊断';
  if (activeFile) return '已有文件操作正在处理或结果待核对';
  if (printer.status !== 'IDLE' || printer.currentTaskId || activePrint) return '设备必须空闲且没有进行中的打印任务';
  if (activeNative) return '设备存在尚未完成或结果待核对的操作';
  return null;
}
function isWithin(value: unknown, ms: number) {
  const timestamp = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) && Date.now() - timestamp >= -5_000 && Date.now() - timestamp <= ms;
}
async function readBoundedMultipart(request: Request, maxBytes: number) {
  const contentType = request.headers.get('content-type') ?? '';
  if (!/^multipart\/form-data\s*;/i.test(contentType)) throw bad('上传请求格式不正确', 'P2S_MULTIPART_REQUIRED');
  const declaredLength = request.headers.get('content-length');
  if (declaredLength !== null && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > maxBytes)) {
    throw unprocessable('上传请求不能超过 24 MiB（含表单边界）', 'P2S_FILE_SIZE_LIMIT');
  }
  if (!request.body) throw bad('上传请求没有文件内容', 'P2S_FILE_REQUIRED');
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw unprocessable('上传请求不能超过 24 MiB（含表单边界）', 'P2S_FILE_SIZE_LIMIT');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  try {
    return await new Request(request.url, { method: 'POST', headers: request.headers, body }).formData();
  } catch { throw bad('无法解析上传表单，请重新选择文件', 'P2S_MULTIPART_INVALID'); }
}
function safeSlicedMetadata(value: Extract<Awaited<ReturnType<typeof inspectSliced3MF>>, { kind: 'SLICED' }>) {
  return { kind: 'SLICED', printerModelId: value.printerModelId, projectFilamentCount: value.projectFilamentCount,
    nozzleDiameters: value.nozzleDiameters, plates: value.plates.map((plate) => ({ id: plate.id, name: plate.name,
      estimatedSeconds: plate.estimatedSeconds, filaments: plate.filaments.map((filament) => ({ id: filament.id, type: filament.type,
        color: filament.color, usedGrams: filament.usedGrams, used: filament.used })) })) };
}
function safeOperationResult(value: string | null) {
  if (!value) return null;
  try {
    const result = JSON.parse(value);
    return { files: Array.isArray(result.files) ? result.files.slice(0, 500).flatMap((item: any) => {
      if (!item || typeof item.name !== 'string' || !['file', 'directory'].includes(item.type)) return [];
      const metadata = item.printMetadata;
      const safeMetadata = metadata?.kind === 'SLICED' && metadata?.printerModelId === 'Bambu Lab P2S'
        ? { kind: 'SLICED', printerModelId: metadata.printerModelId, plates: Array.isArray(metadata.plates) ? metadata.plates.slice(0, 200).map((plate: any) => ({
          id: Number.isSafeInteger(plate.id) ? plate.id : null, name: typeof plate.name === 'string' ? plate.name.slice(0, 120) : null,
          estimatedSeconds: Number.isSafeInteger(plate.estimatedSeconds) ? plate.estimatedSeconds : null,
          filaments: Array.isArray(plate.filaments) ? plate.filaments.slice(0, 32).map((filament: any) => ({ id: Number.isSafeInteger(filament.id) ? filament.id : null,
            type: typeof filament.type === 'string' ? filament.type.slice(0, 40) : null, color: typeof filament.color === 'string' ? filament.color.slice(0, 32) : null,
            usedGrams: typeof filament.usedGrams === 'number' && Number.isFinite(filament.usedGrams) ? filament.usedGrams : null, used: filament.used === true })) : [] })) : [] } : null;
      return [{ name: item.name.slice(0, 180), type: item.type, size: Number.isSafeInteger(item.size) && item.size >= 0 ? item.size : null,
        modifiedAt: typeof item.modifiedAt === 'string' && Number.isFinite(Date.parse(item.modifiedAt)) ? item.modifiedAt : null,
        printMetadata: safeMetadata }];
    }) : undefined, truncated: !!result.truncated,
      name: typeof result.name === 'string' ? result.name : undefined, size: Number.isSafeInteger(result.size) ? result.size : undefined,
      verified: result.verified === true };
  } catch { return null; }
}
