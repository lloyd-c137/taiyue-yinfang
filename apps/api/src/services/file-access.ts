import type { Actor } from '../lib/core';
import { forbidden, notFound, one } from '../lib/core';
import { assertCanActOnStudent, isAdminRole } from '../lib/auth';

type FileAccess = { key: string; kind: string; createdBy: string | null };
type GatewayIdentity = { id: string; store_id: string };

/** Restrict private R2 objects to the store and business object that owns them. */
export async function assertCanReadFile(db: D1Database, actor: Actor, file: FileAccess) {
  if (file.kind === 'cover' || file.kind === 'font') return;

  if (file.kind === 'proof') {
    const task = await one<{ student_id: string }>(db,
      'SELECT student_id FROM print_tasks WHERE proof_key=? AND store_id=?', file.key, actor.storeId);
    if (!task) throw notFound();
    if (isAdminRole(actor.role)) return;
    await assertCanActOnStudent(db, actor, task.student_id);
    return;
  }

  if (!isAdminRole(actor.role)) throw forbidden();
  if (file.kind === 'issue_photo' || file.kind === 'export') {
    if (!file.createdBy || file.createdBy.startsWith('gateway:')) throw notFound();
    const owner = await one(db, 'SELECT id FROM users WHERE id=? AND store_id=?', file.createdBy, actor.storeId);
    if (!owner) throw notFound();
    return;
  }

  if (file.kind === 'printer_upload') {
    const match = /^printer-uploads\/([0-9A-Z]{26})\/([0-9A-Z]{26})\/payload$/.exec(file.key);
    if (!match) throw notFound();
    const operation = await one(db, `SELECT o.id FROM printer_file_operations o
      JOIN printers p ON p.id=o.printer_id
      WHERE o.object_key=? AND o.id=? AND p.id=? AND p.store_id=? AND o.kind='UPLOAD'`,
    file.key, match[2], match[1], actor.storeId);
    if (!operation) throw notFound();
    return;
  }

  if (file.kind === 'model_slice') {
    const job = await one(db, "SELECT id FROM model_slice_jobs WHERE output_key=? AND store_id=? AND status='DONE'", file.key, actor.storeId);
    if (!job) throw notFound();
    if (!isAdminRole(actor.role)) throw forbidden();
    return;
  }

  if (file.kind === 'model_source' || file.kind === 'handle_stl') {
    const model = await one(db, file.kind === 'model_source'
      ? 'SELECT id FROM models WHERE source_key=?'
      : 'SELECT id FROM models WHERE handle_stl_key=?', file.key);
    if (model) return;
    if (file.kind === 'model_source' || !file.key.startsWith('tasks/')) throw notFound();
  }

  if (file.kind === 'handle_stl' || file.kind === 'base_stl' || file.kind === 'sliced') {
    const task = await one(db, 'SELECT id FROM print_tasks WHERE store_id=? AND (artifact_key=? OR base_stl_key=?)', actor.storeId, file.key, file.key);
    if (!task) throw notFound();
    return;
  }

  // New object types stay private until their owning business relationship is
  // explicitly added above.
  throw forbidden();
}

/** Gateway bearer tokens are store-scoped; validate task/model ownership before R2 reads. */
export async function assertGatewayCanReadFile(db: D1Database, gateway: GatewayIdentity, key: string) {
  const upload = /^printer-uploads\/([0-9A-Z]{26})\/([0-9A-Z]{26})\/payload$/.exec(key);
  if (upload) {
    const assigned = await one(db, 'SELECT id FROM printers WHERE id=? AND gateway_id=? AND store_id=?', upload[1], gateway.id, gateway.store_id);
    const operation = await one<any>(db, `SELECT id,status,object_key FROM printer_file_operations WHERE id=? AND printer_id=? AND gateway_id=? AND kind='UPLOAD'`, upload[2], upload[1], gateway.id);
    if (!assigned || !operation || operation.status !== 'RUNNING' || operation.object_key !== key) throw forbidden();
    return;
  }
  const font = /^fonts\/[A-Za-z0-9_-]{1,80}\.(?:ttf|otf|ttc|woff2?)$/i.test(key);
  if (font && await one(db, 'SELECT id FROM fonts WHERE file_key=?', key)) return;

  const sliceSource = await one(db, `SELECT j.id FROM model_slice_jobs j
    JOIN gateway_commands c ON c.id=j.id AND c.store_id=j.store_id AND c.gateway_id=j.gateway_id
    JOIN models m ON m.id=j.model_id JOIN users owner ON owner.id=m.created_by AND owner.store_id=j.store_id
    WHERE j.source_key=? AND j.store_id=? AND j.gateway_id=? AND j.status='RUNNING'
      AND c.type='model.slice' AND c.status='SENT'`, key, gateway.store_id, gateway.id);
  if (sliceSource) return;

  const modelValidation = /^models\/(?:[0-9A-Z]{26}|mw-[0-9]{1,12})\/source(?:-v[1-9][0-9]*)?\.(?:stl|3mf)$/i.test(key);
  if (modelValidation && await one(db, `SELECT m.id FROM models m JOIN gateway_commands c ON c.model_id=m.id
    WHERE m.source_key=? AND m.status='VALIDATING' AND c.store_id=? AND c.type='model.validate' AND c.status IN ('PENDING','SENT','ACKED')`, key, gateway.store_id)) return;

  const activeModel = /^models\/(?:[0-9A-Z]{26}|mw-[0-9]{1,12})\/[A-Za-z0-9._-]{1,80}$/i.test(key);
  if (activeModel && await one(db, `SELECT t.id FROM print_tasks t
    WHERE t.store_id=? AND t.status IN ('QUEUED','PREPARING','READY','PRINTING','PAUSED')
      AND json_extract(t.snapshot_json,'$.handle.stlKey')=?`, gateway.store_id, key)) return;

  const task = /^tasks\/([0-9A-Z]{26})\/(?:print\.3mf|print\.gcode\.3mf)$/.exec(key);
  if (!task) throw forbidden();
  const artifact = await one(db, `SELECT t.id FROM print_tasks t
    JOIN printers p ON p.id=t.printer_id AND p.store_id=t.store_id
    WHERE t.id=? AND t.store_id=? AND t.status='STARTING' AND t.artifact_key=?
      AND p.gateway_id=?`,
  task[1], gateway.store_id, key, gateway.id);
  if (!artifact) throw forbidden();
}

/** Gateway uploads may only target an existing model or task in its store. */
export async function assertGatewayCanWriteFile(db: D1Database, gateway: GatewayIdentity, key: string) {
  const slicedModel = /^model-slice-jobs\/([0-9A-Z]{26})\/output\.gcode\.3mf$/.exec(key);
  if (slicedModel) {
    const job = await one(db, `SELECT j.id FROM model_slice_jobs j
      JOIN gateway_commands c ON c.id=j.id AND c.store_id=j.store_id AND c.gateway_id=j.gateway_id
      WHERE j.id=? AND j.output_key=? AND j.store_id=? AND j.gateway_id=? AND j.status='RUNNING'
        AND c.type='model.slice' AND c.status='SENT'`, slicedModel[1], key, gateway.store_id, gateway.id);
    if (!job) throw forbidden();
    return;
  }
  const model = /^models\/([0-9A-Z]{26}|mw-[0-9]{1,12})\/handle\.stl$/.exec(key);
  if (model) {
    const validation = await one(db, `SELECT m.id FROM models m JOIN gateway_commands c ON c.model_id=m.id
      WHERE m.id=? AND m.kind='HANDLE' AND m.status='VALIDATING' AND c.store_id=? AND c.type='model.validate'
        AND c.status IN ('PENDING','SENT','ACKED')`, model[1], gateway.store_id);
    if (!validation) throw forbidden();
    return;
  }
  const task = /^tasks\/([0-9A-Z]{26})\/(?:proof\.png|base\.stl|print\.3mf|print\.gcode\.3mf)$/.exec(key);
  if (!task) throw forbidden();
  const preparation = await one(db, `SELECT t.id FROM print_tasks t
    JOIN gateway_commands c ON c.task_id=t.id
    WHERE t.id=? AND t.store_id=? AND t.status='PREPARING'
      AND c.store_id=? AND c.gateway_id=? AND c.type='task.prepare' AND c.status IN ('SENT','ACKED')`,
  task[1], gateway.store_id, gateway.store_id, gateway.id);
  if (preparation) return;
  throw forbidden();
}
