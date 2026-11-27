import { describe, expect, it } from 'vitest';
import { expireStaleSliceJob } from '../src/services/slicing-timeout';

const jobId = 'slice-job-1', storeId = 'store-1', gatewayId = 'gateway-1';
const outputKey = `model-slice-jobs/${jobId}/output.gcode.3mf`;

function fixture(job: { status: string; updated_at: string; output_key: string | null } | null) {
  const batches: any[][] = [];
  const deleted: string[] = [];
  const env: any = {
    DB: {
      prepare(sql: string) {
        return { bind(...args: unknown[]) { return { sql, args, async first() { return job; } }; } };
      },
      async batch(statements: any[]) { batches.push(statements); return []; },
    },
    FILES: { async delete(key: string) { deleted.push(key); } },
  };
  return { env, batches, deleted };
}

describe('stale local slice job handling', () => {
  it('marks a stale RUNNING job UNKNOWN, expires its command and deletes unverified output', async () => {
    const { env, batches, deleted } = fixture({
      status: 'RUNNING', updated_at: new Date(Date.now() - 13 * 60_000).toISOString(), output_key: outputKey,
    });

    await expect(expireStaleSliceJob(env, storeId, { id: jobId, gateway_id: gatewayId })).resolves.toBe(true);
    expect(batches).toHaveLength(1);
    const statements = batches[0];
    expect(statements[0].sql).toContain("SET status='UNKNOWN',error_code='SLICE_RESULT_UNKNOWN'");
    expect(statements[0].args).toContain(jobId);
    expect(statements[1].sql).toContain("SET status='EXPIRED',error='SLICE_RESULT_UNKNOWN'");
    expect(statements[1].args).toEqual([jobId, storeId]);
    expect(statements[2].sql).toBe('DELETE FROM files WHERE key=?');
    expect(deleted).toEqual([outputKey]);
  });

  it('leaves recent, completed and missing jobs unchanged', async () => {
    const recent = fixture({ status: 'RUNNING', updated_at: new Date().toISOString(), output_key: outputKey });
    await expect(expireStaleSliceJob(recent.env, storeId, { id: jobId, gateway_id: gatewayId })).resolves.toBe(false);
    expect(recent.batches).toHaveLength(0);
    expect(recent.deleted).toHaveLength(0);

    const done = fixture({ status: 'DONE', updated_at: new Date(Date.now() - 13 * 60_000).toISOString(), output_key: outputKey });
    await expect(expireStaleSliceJob(done.env, storeId, { id: jobId, gateway_id: gatewayId })).resolves.toBe(false);
    expect(done.batches).toHaveLength(0);

    const missing = fixture(null);
    await expect(expireStaleSliceJob(missing.env, storeId, { id: jobId, gateway_id: gatewayId })).resolves.toBe(false);
    expect(missing.batches).toHaveLength(0);
  });
});
