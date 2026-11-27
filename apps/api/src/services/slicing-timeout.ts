import { Env, one, stmt, now } from '../lib/core';

const SLICE_RESULT_TIMEOUT_MS = 12 * 60_000;

export async function expireStaleSliceJob(
  env: Env,
  storeId: string,
  command: { id: string; gateway_id: string | null },
  currentTimeMs = Date.now(),
): Promise<boolean> {
  const job = await one<any>(env.DB,
    'SELECT status,updated_at,output_key FROM model_slice_jobs WHERE id=? AND store_id=? AND gateway_id=?',
    command.id, storeId, command.gateway_id);
  if (!job || job.status !== 'RUNNING' || !(Date.parse(job.updated_at) < currentTimeMs - SLICE_RESULT_TIMEOUT_MS)) return false;

  const timestamp = now();
  await env.DB.batch([
    stmt(env.DB, "UPDATE model_slice_jobs SET status='UNKNOWN',error_code='SLICE_RESULT_UNKNOWN',completed_at=?,updated_at=? WHERE id=? AND status='RUNNING'", timestamp, timestamp, command.id),
    stmt(env.DB, "UPDATE gateway_commands SET status='EXPIRED',error='SLICE_RESULT_UNKNOWN' WHERE id=? AND store_id=? AND status='SENT'", command.id, storeId),
    ...(job.output_key ? [stmt(env.DB, 'DELETE FROM files WHERE key=?', job.output_key)] : []),
  ]);
  if (job.output_key) await env.FILES.delete(job.output_key);
  return true;
}
