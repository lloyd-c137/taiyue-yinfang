import { describe, expect, it } from 'vitest';
import { assertCanReadFile, assertGatewayCanReadFile, assertGatewayCanWriteFile } from '../src/services/file-access';
import type { Actor } from '../src/lib/core';

const tech: Actor = { id: 'tech-1', role: 'TECH', displayName: 'Tech', storeId: 'store-1', mustChangePassword: false, sessionId: 'session-1' };
const teacher: Actor = { ...tech, role: 'TEACHER' };
const gateway = { id: 'gateway-1', store_id: 'store-1' };
const jobId = 'A'.repeat(26), sourceKey = 'models/model-1/source.stl', outputKey = `model-slice-jobs/${jobId}/output.gcode.3mf`;

function db({ jobStore = 'store-1', jobGateway = 'gateway-1', jobStatus = 'RUNNING', commandStatus = 'SENT' } = {}) {
  return { prepare(sql: string) { return { bind(...args: unknown[]) { return { async first() {
    if (sql.includes('FROM model_slice_jobs j') && sql.includes('gateway_commands')) {
      if (sql.includes('j.output_key=?')) return args[0] === jobId && args[1] === outputKey && jobStore === args[2] && jobGateway === args[3] && jobStatus === 'RUNNING' && commandStatus === 'SENT' ? { id: jobId } : null;
      const key = String(args[0]);
      return jobStore === args[1] && jobGateway === args[2] && jobStatus === 'RUNNING' && commandStatus === 'SENT' && key === sourceKey ? { id: jobId } : null;
    }
    if (sql.includes('FROM model_slice_jobs WHERE output_key')) {
      return jobStore === args[1] && jobStatus === 'DONE' && args[0] === outputKey ? { id: jobId } : null;
    }
    throw new Error(`Unexpected query: ${sql}`);
  } }; } }; } } as any;
}

describe('local slice artifacts remain store and job scoped', () => {
  it('allows TECH to download only a completed artifact in the same store', async () => {
    await expect(assertCanReadFile(db({ jobStatus: 'DONE' }), tech, { key: outputKey, kind: 'model_slice', createdBy: 'gateway:gateway-1' })).resolves.toBeUndefined();
    await expect(assertCanReadFile(db({ jobStatus: 'RUNNING' }), tech, { key: outputKey, kind: 'model_slice', createdBy: 'gateway:gateway-1' })).rejects.toMatchObject({ status: 404 });
    await expect(assertCanReadFile(db({ jobStore: 'store-2', jobStatus: 'DONE' }), tech, { key: outputKey, kind: 'model_slice', createdBy: 'gateway:gateway-1' })).rejects.toMatchObject({ status: 404 });
    await expect(assertCanReadFile(db({ jobStatus: 'DONE' }), teacher, { key: outputKey, kind: 'model_slice', createdBy: 'gateway:gateway-1' })).rejects.toMatchObject({ status: 403 });
  });

  it('allows the assigned gateway to read the source only for its sent running job', async () => {
    await expect(assertGatewayCanReadFile(db(), gateway, sourceKey)).resolves.toBeUndefined();
    await expect(assertGatewayCanReadFile(db({ jobStore: 'store-2' }), gateway, sourceKey)).rejects.toMatchObject({ status: 403 });
    await expect(assertGatewayCanReadFile(db({ commandStatus: 'PENDING' }), gateway, sourceKey)).rejects.toMatchObject({ status: 403 });
  });

  it('allows one exact output key while the assigned job is running', async () => {
    await expect(assertGatewayCanWriteFile(db(), gateway, outputKey)).resolves.toBeUndefined();
    await expect(assertGatewayCanWriteFile(db({ jobGateway: 'gateway-2' }), gateway, outputKey)).rejects.toMatchObject({ status: 403 });
    await expect(assertGatewayCanWriteFile(db({ commandStatus: 'DONE' }), gateway, outputKey)).rejects.toMatchObject({ status: 403 });
    await expect(assertGatewayCanWriteFile(db(), gateway, `model-slice-jobs/${jobId}/anything.3mf`)).rejects.toMatchObject({ status: 403 });
  });
});
