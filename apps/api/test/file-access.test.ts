import { describe, expect, it } from 'vitest';
import { assertCanReadFile, assertGatewayCanReadFile, assertGatewayCanWriteFile } from '../src/services/file-access';
import type { Actor } from '../src/lib/core';

const teacher: Actor = { id: 'teacher-1', role: 'TEACHER', displayName: 'Teacher', storeId: 'store-1', mustChangePassword: false, sessionId: 'session-1' };
const admin: Actor = { ...teacher, id: 'admin-1', role: 'ADMIN' };

function fakeDb({ taskStudent = 'student-1', visibleStudents = ['student-1'], owner = true, printerUploadStore = 'store-1', printerUploadOperation = true, modelReference = true,
  taskAssetKeys = ['tasks/task-1/handle.stl', 'tasks/task-1/base.stl', 'tasks/task-1/plate.3mf'] } = {}) {
  return {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            async first() {
              if (sql.includes('FROM print_tasks WHERE proof_key')) return args[0] === 'proofs/task-1.png' && args[1] === 'store-1' && taskStudent !== 'student-other-store' ? { student_id: taskStudent } : null;
              if (sql.includes('FROM print_tasks WHERE store_id')) return taskAssetKeys.includes(String(args[1])) && args[0] === 'store-1' ? { id: 'task-1' } : null;
              if (sql.includes('FROM printer_file_operations o')) return printerUploadOperation && printerUploadStore === args[3] && args[0] === `printer-uploads/${args[2]}/${args[1]}/payload` ? { id: args[1] } : null;
              if (sql.includes('FROM models WHERE source_key')) return modelReference && args[0] === 'models/model-1/source.stl' ? { id: 'model-1' } : null;
              if (sql.includes('FROM models WHERE handle_stl_key')) return modelReference && args[0] === 'models/model-1/handle.stl' ? { id: 'model-1' } : null;
              if (sql.includes('FROM users WHERE id=? AND store_id=?')) return owner ? { id: args[0] } : null;
              throw new Error(`Unexpected query: ${sql}`);
            },
            async all() { return { results: visibleStudents.map((user_id) => ({ user_id })) }; },
          };
        },
      };
    },
  } as any;
}

function gatewayDb({ task = true, model = true, printer = true, operation = true, validation = false, font = false, activeModel = false,
  modelValidation = false, validationStore = 'store-1', modelStatus = 'VALIDATING', commandStatus = 'SENT',
  taskArtifact = false, taskPreparation = false, taskStatus = 'STARTING', taskCommandStatus = 'SENT', taskCommandGateway = 'gateway-1', taskPrinterGateway = 'gateway-1', taskId = '01M00000000000000000000000', taskArtifactKey = `tasks/01M00000000000000000000000/print.3mf` } = {}) {
  return {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return { async first() {
            if (sql.includes('FROM fonts WHERE file_key')) return font ? { id: 'font-1' } : null;
            if (sql.includes("m.kind='HANDLE' AND m.status='VALIDATING'")) return modelValidation && args[0] === 'mw-1218053' && args[1] === validationStore && modelStatus === 'VALIDATING' && ['PENDING', 'SENT', 'ACKED'].includes(String(commandStatus)) ? { id: 'mw-1218053' } : null;
            if (sql.includes("t.status='STARTING'")) return taskArtifact && taskStatus === 'STARTING' && args[0] === taskId && args[1] === 'store-1' && args[2] === taskArtifactKey && args[3] === taskPrinterGateway ? { id: taskId } : null;
            if (sql.includes("t.status='PREPARING'")) return taskPreparation && taskStatus === 'PREPARING' && args[0] === taskId && args[1] === 'store-1' && args[2] === 'store-1' && args[3] === taskCommandGateway && ['SENT', 'ACKED'].includes(taskCommandStatus) ? { id: taskId } : null;
            if (sql.includes('m.source_key=?')) return validation && args[1] === 'store-1' ? { id: 'model-1' } : null;
            if (sql.includes('JOIN gateway_commands')) return validation && args[1] === 'store-1' ? { id: 'model-1' } : null;
            if (sql.includes('FROM print_tasks t')) return activeModel && args[0] === 'store-1' ? { id: 'task-1' } : null;
            if (sql.includes('FROM print_tasks')) return task && args[1] === 'store-1' ? { id: args[0] } : null;
            if (sql.includes('FROM models')) return model ? { id: args[0] } : null;
            if (sql.includes('FROM printers')) return printer ? { id: args[0] } : null;
            if (sql.includes('FROM printer_file_operations')) return operation ? { id: args[0], status: 'RUNNING', object_key: `printer-uploads/${args[1]}/${args[0]}/payload` } : null;
            throw new Error(`Unexpected query: ${sql}`);
          } };
        },
      };
    },
  } as any;
}

describe('R2 file object authorization', () => {
  it('keeps catalog covers and fonts available to signed-in teachers', async () => {
    await expect(assertCanReadFile(fakeDb(), teacher, { key: 'covers/model.png', kind: 'cover', createdBy: 'admin-1' })).resolves.toBeUndefined();
    await expect(assertCanReadFile(fakeDb(), teacher, { key: 'fonts/font.woff2', kind: 'font', createdBy: 'admin-1' })).resolves.toBeUndefined();
  });

  it('limits proof images to an existing same-store task and assigned teachers', async () => {
    await expect(assertCanReadFile(fakeDb(), teacher, { key: 'proofs/task-1.png', kind: 'proof', createdBy: 'gateway:gw-1' })).resolves.toBeUndefined();
    await expect(assertCanReadFile(fakeDb({ visibleStudents: [] }), teacher, { key: 'proofs/task-1.png', kind: 'proof', createdBy: 'gateway:gw-1' }))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertCanReadFile(fakeDb({ taskStudent: 'student-other-store' }), admin, { key: 'proofs/task-1.png', kind: 'proof', createdBy: null }))
      .rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('keeps issue photos admin-only and checks their creator store', async () => {
    const file = { key: 'issues/issue-1/photo.png', kind: 'issue_photo', createdBy: 'teacher-1' };
    await expect(assertCanReadFile(fakeDb(), teacher, file)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertCanReadFile(fakeDb({ owner: false }), admin, file)).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(assertCanReadFile(fakeDb(), admin, file)).resolves.toBeUndefined();
    const exportFile = { key: 'exports/report.csv', kind: 'export', createdBy: 'teacher-1' };
    await expect(assertCanReadFile(fakeDb(), teacher, exportFile)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertCanReadFile(fakeDb({ owner: false }), admin, exportFile)).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(assertCanReadFile(fakeDb(), admin, exportFile)).resolves.toBeUndefined();
  });

  it('checks private task production assets against task store ownership', async () => {
    for (const [key, kind] of [['tasks/task-1/handle.stl', 'handle_stl'], ['tasks/task-1/base.stl', 'base_stl'], ['tasks/task-1/plate.3mf', 'sliced']]) {
      await expect(assertCanReadFile(fakeDb(), admin, { key, kind, createdBy: 'gateway:gw-1' })).resolves.toBeUndefined();
      await expect(assertCanReadFile(fakeDb(), teacher, { key, kind, createdBy: 'gateway:gw-1' }))
        .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    }
    await expect(assertCanReadFile(fakeDb(), admin, { key: 'tasks/task-x/handle.stl', kind: 'handle_stl', createdBy: 'gateway:gw-1' }))
      .rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('scopes printer upload payloads to the owning store and operation', async () => {
    const key = `printer-uploads/${'A'.repeat(26)}/${'B'.repeat(26)}/payload`;
    const file = { key, kind: 'printer_upload', createdBy: 'tech:owner-1' };
    await expect(assertCanReadFile(fakeDb(), admin, file)).resolves.toBeUndefined();
    await expect(assertCanReadFile(fakeDb({ printerUploadStore: 'store-2' }), admin, file))
      .rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(assertCanReadFile(fakeDb({ printerUploadOperation: false }), admin, file))
      .rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(assertCanReadFile(fakeDb(), teacher, file))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertCanReadFile(fakeDb(), admin, { ...file, key: 'printer-uploads/unknown/payload' }))
      .rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('fails closed for private file types without a registered ownership rule', async () => {
    await expect(assertCanReadFile(fakeDb(), admin, { key: 'private/object.bin', kind: 'unknown', createdBy: null }))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('allows only model source and handle files referenced by the catalog', async () => {
    await expect(assertCanReadFile(fakeDb(), admin, { key: 'models/model-1/source.stl', kind: 'model_source', createdBy: 'admin-1' })).resolves.toBeUndefined();
    await expect(assertCanReadFile(fakeDb(), admin, { key: 'models/model-1/handle.stl', kind: 'handle_stl', createdBy: 'gateway:gw-1' })).resolves.toBeUndefined();
    await expect(assertCanReadFile(fakeDb({ modelReference: false }), admin, { key: 'models/orphan/source.stl', kind: 'model_source', createdBy: 'admin-1' }))
      .rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(assertCanReadFile(fakeDb({ modelReference: false }), admin, { key: 'models/orphan/handle.stl', kind: 'handle_stl', createdBy: 'gateway:gw-1' }))
      .rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('scopes gateway reads to referenced production assets and active validation work', async () => {
    const gateway = { id: 'gateway-1', store_id: 'store-1' };
    const printerId = 'A'.repeat(26), uploadId = 'B'.repeat(26);
    const modelKey = 'models/01M00000000000000000000000/handle.stl';
    await expect(assertGatewayCanReadFile(gatewayDb({ activeModel: true }), gateway, modelKey)).resolves.toBeUndefined();
    await expect(assertGatewayCanReadFile(gatewayDb(), gateway, modelKey)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanReadFile(gatewayDb({ activeModel: true }), gateway, 'models/mw-1218053/handle.stl')).resolves.toBeUndefined();
    await expect(assertGatewayCanReadFile(gatewayDb(), gateway, 'models/mw-1218053/handle.stl')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanReadFile(gatewayDb({ validation: true }), gateway, 'models/01M00000000000000000000000/source-v2.stl')).resolves.toBeUndefined();
    await expect(assertGatewayCanReadFile(gatewayDb(), gateway, 'models/01M00000000000000000000000/source-v2.stl')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanReadFile(gatewayDb({ validation: true }), gateway, 'models/mw-1218053/source-v2.stl')).resolves.toBeUndefined();
    await expect(assertGatewayCanReadFile(gatewayDb(), gateway, 'models/mw-1218053/source-v2.stl')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanReadFile(gatewayDb({ font: true }), gateway, 'fonts/font_1.woff2')).resolves.toBeUndefined();
    await expect(assertGatewayCanReadFile(gatewayDb(), gateway, 'fonts/unknown.woff2')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    const taskId = '01M00000000000000000000000', artifactKey = `tasks/${taskId}/print.gcode.3mf`;
    await expect(assertGatewayCanReadFile(gatewayDb({ taskArtifact: true, taskArtifactKey: artifactKey }), gateway, artifactKey)).resolves.toBeUndefined();
    await expect(assertGatewayCanReadFile(gatewayDb(), gateway, artifactKey)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanReadFile(gatewayDb({ taskArtifact: true, taskArtifactKey: artifactKey, taskStatus: 'READY' }), gateway, artifactKey))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanReadFile(gatewayDb({ taskArtifact: true, taskArtifactKey: artifactKey, taskPrinterGateway: 'gateway-2' }), gateway, artifactKey))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanReadFile(gatewayDb({ taskArtifact: true, taskArtifactKey: artifactKey }), gateway, `tasks/${taskId}/proof.png`))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanReadFile(gatewayDb(), gateway, 'tasks/not-a-task/print.3mf'))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanReadFile(gatewayDb(), gateway, `printer-uploads/${printerId}/${uploadId}/payload`)).resolves.toBeUndefined();
    await expect(assertGatewayCanReadFile(gatewayDb({ operation: false }), gateway, `printer-uploads/${printerId}/${uploadId}/payload`))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanWriteFile(gatewayDb({ modelValidation: true }), gateway, 'models/mw-1218053/handle.stl')).resolves.toBeUndefined();
    await expect(assertGatewayCanWriteFile(gatewayDb({ modelValidation: true }), gateway, 'models/mw-1218053/other-file.json'))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanWriteFile(gatewayDb(), gateway, 'models/mw-1218053/handle.stl'))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanWriteFile(gatewayDb({ modelValidation: true, validationStore: 'store-2' }), gateway, 'models/mw-1218053/handle.stl'))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanWriteFile(gatewayDb({ modelValidation: true, modelStatus: 'READY', commandStatus: 'DONE' }), gateway, 'models/mw-1218053/handle.stl'))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    for (const name of ['proof.png', 'base.stl', 'print.3mf', 'print.gcode.3mf']) {
      await expect(assertGatewayCanWriteFile(gatewayDb({ taskPreparation: true, taskStatus: 'PREPARING', taskCommandStatus: 'ACKED' }), gateway, `tasks/${taskId}/${name}`)).resolves.toBeUndefined();
    }
    await expect(assertGatewayCanWriteFile(gatewayDb({ taskPreparation: true, taskStatus: 'PREPARING', taskCommandStatus: 'SENT' }), gateway, `tasks/${taskId}/print.3mf`)).resolves.toBeUndefined();
    await expect(assertGatewayCanWriteFile(gatewayDb({ taskPreparation: true, taskStatus: 'PREPARING', taskCommandStatus: 'FAILED' }), gateway, `tasks/${taskId}/print.3mf`))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanWriteFile(gatewayDb({ taskPreparation: true, taskStatus: 'READY' }), gateway, `tasks/${taskId}/print.3mf`))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(assertGatewayCanWriteFile(gatewayDb({ taskPreparation: true, taskStatus: 'PREPARING', taskCommandGateway: 'gateway-2' }), gateway, `tasks/${taskId}/print.3mf`))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    for (const name of ['other.bin', 'handle.stl', 'proof.png.bak']) {
      await expect(assertGatewayCanWriteFile(gatewayDb({ taskPreparation: true, taskStatus: 'PREPARING' }), gateway, `tasks/${taskId}/${name}`))
        .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    }
    await expect(assertGatewayCanWriteFile(gatewayDb(), gateway, `tasks/${taskId}/print.3mf`))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });
});
