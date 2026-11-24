import type { Actor } from '../lib/core';
import { forbidden, notFound, one } from '../lib/core';
import { assertCanActOnStudent } from '../lib/auth';

type FileAccess = { key: string; kind: string; createdBy: string | null };
type GatewayIdentity = { id: string; store_id: string };

/** Restrict private R2 objects to the store and business object that owns them. */
export async function assertCanReadFile(db: D1Database, actor: Actor, file: FileAccess) {
  if (file.kind === 'cover' || file.kind === 'font') return;

  if (file.kind === 'proof') {
    const task = await one<{ student_id: string }>(db,
      'SELECT student_id FROM print_tasks WHERE proof_key=? AND store_id=?', file.key, actor.storeId);
    if (!task) throw notFound();
    if (actor.role === 'ADMIN') return;
    await assertCanActOnStudent(db, actor, task.student_id);
    return;
  }

  if (actor.role !== 'ADMIN') throw forbidden();
  if (file.kind === 'issue_photo' || file.kind === 'export') {
    if (!file.createdBy || file.createdBy.startsWith('gateway:')) throw notFound();
    const owner = await one(db, 'SELECT id FROM users WHERE id=? AND store_id=?', file.createdBy, actor.storeId);
    if (!owner) throw notFound();
    return;
  }

  // Production and source files are admin-only. Store ownership is checked
  // through the linked task where available.
  if (file.key.startsWith('tasks/')) {
    const task = await one(db, 'SELECT id FROM print_tasks WHERE store_id=? AND (artifact_key=? OR base_stl_key=?)', actor.storeId, file.key, file.key);
    if (!task) throw notFound();
  }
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
  if (/^(models|fonts)\//.test(key)) return;
  const task = /^tasks\/([0-9A-Z]{26})\/[A-Za-z0-9._-]{1,80}$/.exec(key);
  if (!task) throw forbidden();
  if (!(await one(db, 'SELECT id FROM print_tasks WHERE id=? AND store_id=?', task[1], gateway.store_id))) throw forbidden();
}

/** Gateway uploads may only target an existing model or task in its store. */
export async function assertGatewayCanWriteFile(db: D1Database, gateway: GatewayIdentity, key: string) {
  const model = /^models\/([0-9A-Z]{26}|mw-[0-9]{1,12})\/[A-Za-z0-9._-]{1,80}$/.exec(key);
  if (model) {
    if (!(await one(db, 'SELECT id FROM models WHERE id=? AND kind=\'HANDLE\'', model[1]))) throw forbidden();
    return;
  }
  const task = /^tasks\/([0-9A-Z]{26})\/[A-Za-z0-9._-]{1,80}$/.exec(key);
  if (task && await one(db, 'SELECT id FROM print_tasks WHERE id=? AND store_id=?', task[1], gateway.store_id)) return;
  throw forbidden();
}
