import { Hono } from 'hono';
import { Env, Actor, all, one, stmt, now, id, bad, notFound, conflict, auditStmt } from '../lib/core';
import { requireAuth, requireRole } from '../lib/auth';
import { kick, invalidate } from '../lib/hub';
import { profilesFromStored } from '../services/slicing-profiles';

type H = { Bindings: Env; Variables: { actor: Actor; requestId: string } };
export const slicing = new Hono<H>();
slicing.use('*', requireAuth(), requireRole('TECH'));
const MAX_SOURCE_BYTES = 90 * 1024 * 1024;
const ONLINE_WINDOW_MS = 45_000;
const NOZZLES = new Set(['0.2', '0.4', '0.6', '0.8']);
function online(lastSeenAt: string | null) {
  return !!lastSeenAt && Number.isFinite(Date.parse(lastSeenAt)) && Date.now() - Date.parse(lastSeenAt) <= ONLINE_WINDOW_MS;
}

slicing.get('/context', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const [models, gateways, jobs] = await Promise.all([
    all<any>(db, `SELECT m.id,m.title,m.source_key AS sourceKey,f.size AS sourceSize,f.sha256 AS sourceSha256
      FROM models m JOIN users owner ON owner.id=m.created_by AND owner.store_id=?
      JOIN files f ON f.key=m.source_key AND f.kind='model_source'
      WHERE m.status IN ('READY','LISTED','UNLISTED') AND m.source_key IS NOT NULL AND f.size BETWEEN 1 AND ?
      ORDER BY m.updated_at DESC LIMIT 200`, actor.storeId, MAX_SOURCE_BYTES),
    all<any>(db, `SELECT id,name,last_seen_at AS lastSeenAt,slicer_available AS slicerAvailable,slice_profiles_json AS sliceProfiles
      FROM gateways WHERE store_id=? AND revoked_at IS NULL ORDER BY name`, actor.storeId),
    all<any>(db, `SELECT j.id,j.model_id AS modelId,m.title AS modelTitle,j.gateway_id AS gatewayId,g.name AS gatewayName,
      j.nozzle_id AS nozzleId,j.filament_id AS filamentId,j.status,j.output_sha256 AS outputSha256,j.output_size AS outputSize,
      j.metadata_json AS metadataJson,j.error_code AS errorCode,j.created_at AS createdAt,j.completed_at AS completedAt
      FROM model_slice_jobs j JOIN models m ON m.id=j.model_id JOIN gateways g ON g.id=j.gateway_id
      WHERE j.store_id=? ORDER BY j.created_at DESC LIMIT 50`, actor.storeId),
  ]);
  return c.json({
    models: models.map((m) => ({ ...m, extension: String(m.sourceKey).toLowerCase().endsWith('.stl') ? 'STL' : '3MF' })),
    gateways: gateways.map((g) => ({ id: g.id, name: g.name, online: online(g.lastSeenAt), slicerAvailable: !!g.slicerAvailable,
      lastSeenAt: g.lastSeenAt, profiles: g.slicerAvailable ? profilesFromStored(g.sliceProfiles) : [] })),
    jobs: jobs.map((j) => ({ ...j, metadata: j.metadataJson ? safeMetadata(j.metadataJson) : null, metadataJson: undefined })),
  });
});

function safeMetadata(value: string) {
  try {
    const data = JSON.parse(value);
    if (data?.kind !== 'SLICED' || data?.printable !== true || !Array.isArray(data.plates)) return null;
    return { kind: 'SLICED', printable: true, printerModelId: data.printerModelId ?? null,
      projectFilamentCount: data.projectFilamentCount, nozzleDiameters: data.nozzleDiameters,
      plates: data.plates.map((p: any) => ({ id: p.id, name: p.name, estimatedSeconds: p.estimatedSeconds,
        filaments: Array.isArray(p.filaments) ? p.filaments.map((f: any) => ({ id: f.id, type: f.type, color: f.color, usedGrams: f.usedGrams, used: f.used })) : [] })) };
  } catch { return null; }
}

slicing.post('/jobs', async (c) => {
  const actor = c.get('actor'), db = c.env.DB;
  const body = await c.req.json<any>().catch(() => null);
  if (!body || typeof body.modelId !== 'string' || body.modelId.length > 80 || typeof body.gatewayId !== 'string' || body.gatewayId.length > 80 ||
      typeof body.nozzleId !== 'string' || !NOZZLES.has(body.nozzleId) || typeof body.filamentId !== 'string' || body.filamentId.length > 128) {
    throw bad('请检查模型、网关和切片配置');
  }
  const [model, gateway] = await Promise.all([
    one<any>(db, `SELECT m.id,m.title,m.source_key AS sourceKey,f.size AS sourceSize,f.sha256 AS sourceSha256
      FROM models m JOIN users owner ON owner.id=m.created_by AND owner.store_id=?
      JOIN files f ON f.key=m.source_key AND f.kind='model_source'
      WHERE m.id=? AND m.status IN ('READY','LISTED','UNLISTED')`, actor.storeId, body.modelId),
    one<any>(db, `SELECT id,name,last_seen_at,slicer_available,slice_profiles_json FROM gateways
      WHERE id=? AND store_id=? AND revoked_at IS NULL`, body.gatewayId, actor.storeId),
  ]);
  if (!model || !/\.stl$|\.3mf$/i.test(model.sourceKey) || model.sourceKey.toLowerCase().endsWith('.gcode.3mf') ||
      !Number.isSafeInteger(model.sourceSize) || model.sourceSize < 1 || model.sourceSize > MAX_SOURCE_BYTES || !/^[a-f0-9]{64}$/i.test(model.sourceSha256 ?? '')) {
    throw notFound('找不到本店可切片的源模型');
  }
  if (!gateway || !gateway.slicer_available || !online(gateway.last_seen_at)) throw conflict('本店网关离线，或尚未检测到可用的 Bambu Studio P2S 切片器');
  const profile = profilesFromStored(gateway.slice_profiles_json).find((item) => item.id === body.nozzleId);
  if (!profile?.filaments.some((item) => item.id === body.filamentId)) throw bad('这台网关没有对应的喷嘴和材料配置');

  const jobId = id(), timestamp = now(), outputKey = `model-slice-jobs/${jobId}/output.gcode.3mf`;
  const payload = { jobId, sourceKey: model.sourceKey, sourceName: String(model.sourceKey).split('/').at(-1),
    sourceSha256: String(model.sourceSha256).toLowerCase(), nozzleId: body.nozzleId, filamentId: body.filamentId, outputKey };
  await db.batch([
    stmt(db, `INSERT INTO model_slice_jobs
      (id,store_id,model_id,requested_by,gateway_id,source_key,source_sha256,nozzle_id,filament_id,output_key,status,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,'QUEUED',?,?)`, jobId, actor.storeId, model.id, actor.id, gateway.id, model.sourceKey,
      payload.sourceSha256, body.nozzleId, body.filamentId, outputKey, timestamp, timestamp),
    stmt(db, `INSERT INTO gateway_commands (id,store_id,gateway_id,model_id,type,dedupe_key,payload_json,created_at)
      VALUES(?,?,?,?,'model.slice',?,?,?)`, jobId, actor.storeId, gateway.id, model.id, `model-slice:${jobId}`, JSON.stringify(payload), timestamp),
    auditStmt(db, actor.id, 'model.slice.requested', 'model_slice_job', jobId, { modelId: model.id, gatewayId: gateway.id, nozzleId: body.nozzleId }),
  ]);
  kick(c.env, actor.storeId, (p) => c.executionCtx.waitUntil(p));
  invalidate(c.env, actor.storeId, { roles: ['ADMIN'], keys: ['model-slicing'] }, (p) => c.executionCtx.waitUntil(p));
  return c.json({ id: jobId, status: 'QUEUED' }, 201);
});

slicing.get('/jobs/:id/file', async (c) => {
  const actor = c.get('actor');
  const job = await one<any>(c.env.DB, `SELECT j.output_key AS outputKey,j.output_size AS outputSize,j.output_sha256 AS outputSha256
    FROM model_slice_jobs j WHERE j.id=? AND j.store_id=? AND j.status='DONE'`, c.req.param('id'), actor.storeId);
  if (!job) throw notFound();
  const file = await c.env.FILES.get(job.outputKey);
  if (!file || file.size !== job.outputSize) throw notFound('切片文件已不可用');
  return new Response(file.body, { headers: { 'content-type': 'application/vnd.ms-package.3dmanufacturing-3dmodel+zip',
    'content-length': String(file.size), 'content-disposition': 'attachment; filename="sliced-model.gcode.3mf"',
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-content-sha256': job.outputSha256 } });
});
