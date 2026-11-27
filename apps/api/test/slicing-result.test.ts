import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { sha256Hex } from '../src/lib/crypto';
import { handleGatewayEvent } from '../src/services/gateway';

const jobId = 'A'.repeat(26), storeId = 'store-1', gatewayId = 'gateway-1', outputKey = `model-slice-jobs/${jobId}/output.gcode.3mf`;
const validOutput = zipSync({
  'Metadata/slice_info.config': new TextEncoder().encode('<config><metadata key="printer_model_id" value="Bambu Lab P2S"/><metadata key="nozzle_diameters" value="0.4"/><plate><metadata key="index" value="1"/><metadata key="gcode_file" value="Metadata/plate_1.gcode"/><metadata key="filament_maps" value="1"/><filament id="1" type="PLA" color="#FFFFFF" used_g="1"/></plate></config>'),
  'Metadata/plate_1.gcode': new TextEncoder().encode('G28\n'),
  'Metadata/plate_1.png': new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),
});

function envFor(bytes: Uint8Array, fileSha256: string | null = null) {
  const batched: { sql: string; args: unknown[] }[][] = [], deleted: string[] = [];
  const DB = {
    prepare(sql: string) { return { bind(...args: unknown[]) { return { sql, args, async first() {
      if (sql.includes('FROM model_slice_jobs j JOIN gateway_commands')) return { id: jobId, store_id: storeId, gateway_id: gatewayId, status: 'RUNNING', command_status: 'SENT', command_gateway_id: gatewayId, output_key: outputKey };
      if (sql.includes('FROM files WHERE key=?')) return { size: bytes.byteLength, sha256: fileSha256, kind: 'model_slice' };
      return null;
    } }; } }; },
    async batch(items: any[]) { batched.push(items.map((item) => ({ sql: item.sql, args: item.args }))); return []; },
  } as any;
  const FILES = { async get(key: string) { return key === outputKey ? { size: bytes.byteLength, async arrayBuffer() { return bytes.slice().buffer; } } : null; }, async delete(key: string) { deleted.push(key); } } as any;
  return { env: { DB, FILES } as any, batched, deleted };
}

describe('local slice result verification', () => {
  it('marks only a hash-matched, parsed P2S sliced project DONE', async () => {
    const sha = await sha256Hex(validOutput.slice().buffer as ArrayBuffer);
    const { env, batched } = envFor(validOutput, sha);
    const result = await handleGatewayEvent(env, storeId, gatewayId, { id: 'independent-event-id', type: 'model.slice_result', payload: { jobId, ok: true, outputKey, size: validOutput.byteLength, sha256: sha } });
    expect(result.invalidate).toEqual({ roles: ['ADMIN'], keys: ['model-slicing'] });
    expect(batched.flat().some((statement) => statement.sql.includes("SET status='DONE'") && statement.args.includes(jobId))).toBe(true);
    expect(batched.flat().some((statement) => statement.sql.includes("SET status='DONE',acked_at") && statement.args.includes(jobId))).toBe(true);
    const metadataJson = batched.flat().find((statement) => statement.sql.includes('metadata_json=?'))?.args[2] as string;
    expect(metadataJson).not.toContain('data:image/');
    expect(JSON.parse(metadataJson).plates).toHaveLength(1);
  });

  it('rejects non-P2S/unparseable output and removes the untrusted R2 object', async () => {
    const bytes = zipSync({ 'metadata.txt': new TextEncoder().encode('not a sliced project') });
    const sha = await sha256Hex(bytes.slice().buffer as ArrayBuffer);
    const { env, batched, deleted } = envFor(bytes, sha);
    await handleGatewayEvent(env, storeId, gatewayId, { id: 'independent-event-id', type: 'model.slice_result', payload: { jobId, ok: true, outputKey, size: bytes.byteLength, sha256: sha } });
    expect(batched.flat().some((statement) => statement.sql.includes("SET status='FAILED'") && statement.args.includes('SLICER_RESULT_INVALID'))).toBe(true);
    expect(deleted).toEqual([outputKey]);
  });

  it.each(['DONE', 'UNKNOWN'])('ignores late or duplicate result events after a job reaches %s', async (status) => {
    const sha = await sha256Hex(validOutput.slice().buffer as ArrayBuffer);
    const { env, batched } = envFor(validOutput, sha);
    const original = env.DB.prepare;
    env.DB.prepare = (sql: string) => ({ bind(...args: unknown[]) { return { sql, args, async first() {
      if (sql.includes('FROM model_slice_jobs j JOIN gateway_commands')) return { id: jobId, store_id: storeId, gateway_id: gatewayId, status, command_status: status === 'DONE' ? 'DONE' : 'EXPIRED', command_gateway_id: gatewayId, output_key: outputKey };
      return original(sql).bind(...args).first();
    } }; } });
    const result = await handleGatewayEvent(env, storeId, gatewayId, { id: 'event-2', type: 'model.slice_result', payload: { jobId, ok: true, outputKey, size: validOutput.byteLength, sha256: sha } });
    expect(result.invalidate).toBeNull();
    expect(batched).toHaveLength(0);
  });
});
