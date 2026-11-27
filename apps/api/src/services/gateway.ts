// 门店网关事件处理与指令构造（协议见 docs/10-STORE-GATEWAY.md）
import { colorById, humanFailure, sealText } from '@taiyue/shared';
import { Env, one, all, stmt, id, now, getSettings, auditStmt, notifyStmt, writeDiagnosticLog } from '../lib/core';
import { decrypt, hmacHex, sha256Hex } from '../lib/crypto';
import { loadTask, transition, captureStmts, pickupCode, itemLabel, techNotifyStmts, TaskRow } from './tasks';
import { runBatch } from './ledger';
import type { Telemetry } from './dispatch';
import { inspectSliced3MF } from '../lib/p2s-3mf';

export interface Command { id: string; type: string; payloadJson: string; expiresAt: string; sig?: string }

export async function signCommand(env: Env, gatewayId: string, c: Command) {
  const g = await one<{ sign_key_enc: string }>(env.DB, 'SELECT sign_key_enc FROM gateways WHERE id=?', gatewayId);
  if (!g) throw new Error('gateway missing');
  const key = await decrypt(env.DATA_KEY, g.sign_key_enc);
  c.sig = await hmacHex(key, `${c.id}.${c.type}.${c.expiresAt}.${await sha256Hex(c.payloadJson)}`);
  return c;
}

export const enqueueStmt = (db: D1Database, type: string, payload: unknown, keys: { storeId: string; taskId?: string; printerId?: string; modelId?: string; dedupe?: string }) =>
  stmt(db, 'INSERT OR IGNORE INTO gateway_commands (id, store_id, type, payload_json, task_id, printer_id, model_id, dedupe_key, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    id(), keys.storeId, type, JSON.stringify(payload), keys.taskId ?? null, keys.printerId ?? null, keys.modelId ?? null, keys.dedupe ?? null, now());

export const pendingGatewayCommands = (db: D1Database, storeId: string, staleBefore: string) =>
  all<any>(db, "SELECT * FROM gateway_commands WHERE store_id=? AND (status='PENDING' OR (status='SENT' AND sent_at < ?)) ORDER BY created_at LIMIT 20", storeId, staleBefore);

export async function commandGatewayTarget(db: D1Database, command: { type: string; gateway_id?: string | null; printer_id?: string | null }, storeId: string) {
  if (command.type === 'model.slice') return command.gateway_id ?? null;
  if (!command.printer_id) return command.gateway_id ?? null;
  const printer = await one<{ gateway_id: string | null }>(db, 'SELECT gateway_id FROM printers WHERE id=? AND store_id=?', command.printer_id, storeId);
  if (!printer?.gateway_id || (command.gateway_id && command.gateway_id !== printer.gateway_id)) return null;
  return printer.gateway_id;
}

export const acknowledgeGatewayCommandStmt = (db: D1Database, gatewayId: string, commandId: string, storeId: string, ok: boolean, error: string | null) =>
  stmt(db, 'UPDATE gateway_commands SET status=?, acked_at=?, error=? WHERE id=? AND gateway_id=? AND store_id=?',
    ok ? 'ACKED' : 'FAILED', now(), error, commandId, gatewayId, storeId);

export const revokeGatewayStmt = (db: D1Database, gatewayId: string, storeId: string) =>
  stmt(db, 'UPDATE gateways SET revoked_at=? WHERE id=? AND store_id=?', now(), gatewayId, storeId);

/** 网关一连上：打印机列表（含解密后的访问码，只发给网关） */
export async function helloPayload(env: Env, storeId: string, gatewayId?: string) {
  const ps = await all<any>(env.DB, `SELECT id, name, serial, lan_ip, access_code_enc, driver FROM printers
    WHERE store_id=? AND gateway_id=?`, storeId, gatewayId ?? '');
  const s = await getSettings(env.DB);
  return {
    printers: await Promise.all(ps.map(async (p) => ({ id: p.id, name: p.name, serial: p.serial, lanIp: p.lan_ip, driver: p.driver, accessCode: p.access_code_enc ? await decrypt(env.DATA_KEY, p.access_code_enc) : null }))),
    clearance: s.qd18Clearance,
    colors: (await import('@taiyue/shared')).COLORS,
  };
}

export async function preparePayload(env: Env, t: TaskRow) {
  const snap = JSON.parse(t.snapshot_json);
  const s = await getSettings(env.DB);
  let fonts: any[] = [];
  if (snap.base) {
    const ids = [...new Set((snap.base.design.layers as any[]).map((l) => l.font_id))];
    fonts = await all(env.DB, `SELECT id, file_key AS key, sha256 FROM fonts WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
  }
  return {
    taskId: t.id, taskNo: t.task_no, quantity: t.quantity, clearance: s.qd18Clearance,
    handle: { stlKey: snap.handle.stlKey, color: t.handle_color, hex: colorById(t.handle_color)?.hex, material: colorById(t.handle_color)?.material },
    base: snap.base ? { design: snap.base.design, color: t.base_color, hex: colorById(t.base_color!)?.hex, material: colorById(t.base_color!)?.material, text: sealText(snap.base.design) } : null,
    fonts, uploadPrefix: `tasks/${t.id}/`,
  };
}

/** QUEUED → PREPARING 并入队准备指令（并发上限 2） */
export async function claimPrepare(env: Env, storeId: string) {
  // 人工打印模式：订单留在「新订单」等技术员，不交给网关
  if ((await getSettings(env.DB)).printMode === 'MANUAL') return 0;
  const busy = (await one<{ n: number }>(env.DB, "SELECT COUNT(*) AS n FROM print_tasks WHERE store_id=? AND status='PREPARING'", storeId))?.n ?? 0;
  const free = Math.max(0, 2 - busy);
  if (!free) return 0;
  const rows = await all<TaskRow>(env.DB, "SELECT * FROM print_tasks WHERE store_id=? AND status='QUEUED' ORDER BY queue_priority DESC, created_at ASC LIMIT ?", storeId, free);
  let n = 0;
  for (const t of rows) {
    const payload = await preparePayload(env, t);
    try {
      await transition(env.DB, t, 'prepare', { type: 'SYSTEM' }, { note: '开始生成模型并切片', extra: [enqueueStmt(env.DB, 'task.prepare', payload, { storeId: t.store_id, taskId: t.id, dedupe: `prepare:${t.id}:${t.revision + 1}` })] });
      n++;
    } catch { /* 被并发改动，跳过 */ }
  }
  return n;
}

// ---------- 事件 ----------
export async function handleGatewayEvent(env: Env, storeId: string, gatewayId: string, msg: any): Promise<{ invalidate: { users?: string[]; roles?: string[]; keys: string[] } | null; reply?: any }> {
  const db = env.DB;
  const p = msg.payload ?? {};
  switch (msg.type) {
    case 'telemetry': return onTelemetry(env, storeId, p);
    case 'printer.file_progress': {
      const operation = await one<any>(db, `SELECT printer_id,gateway_id,status,progress_total FROM printer_file_operations WHERE id=?`, p.operationId);
      if (!operation || operation.gateway_id !== gatewayId || operation.printer_id !== p.printerId || operation.status !== 'RUNNING' || !Number.isSafeInteger(p.bytes) || !Number.isSafeInteger(p.total) || p.total !== operation.progress_total || p.bytes < 0 || p.bytes > p.total) return { invalidate: null };
      await db.prepare('UPDATE printer_file_operations SET progress_bytes=?,updated_at=? WHERE id=? AND status=\'RUNNING\'').bind(p.bytes, now(), p.operationId).run();
      return { invalidate: { roles: ['ADMIN'], keys: [`printer:${p.printerId}`] } };
    }
    case 'printer.file_result': {
      const operation = await one<any>(db, `SELECT * FROM printer_file_operations WHERE id=?`, p.operationId);
      if (!operation || operation.gateway_id !== gatewayId || operation.printer_id !== p.printerId || operation.status !== 'RUNNING') return { invalidate: null };
      let ok = p.ok === true, result: any = null;
      if (operation.kind === 'LIST' && ok) {
        const uploaded = await all<any>(db, `SELECT file_name,metadata_json FROM printer_file_operations WHERE printer_id=? AND kind='UPLOAD' AND status='DONE' AND metadata_json IS NOT NULL ORDER BY completed_at DESC LIMIT 100`, operation.printer_id);
        const metadataByName = new Map(uploaded.map((row) => [row.file_name, row.metadata_json ? JSON.parse(row.metadata_json) : null]));
        const files = Array.isArray(p.result?.files) ? p.result.files.slice(0, 500).flatMap((item: any) => {
          if (!item || typeof item.name !== 'string' || item.name.length > 180 || /[\\/\0\r\n]/.test(item.name) || !['file', 'directory'].includes(item.type)) return [];
          return [{ name: item.name, type: item.type, size: Number.isSafeInteger(item.size) && item.size >= 0 ? item.size : null,
            modifiedAt: typeof item.modifiedAt === 'string' && Number.isFinite(Date.parse(item.modifiedAt)) ? item.modifiedAt : null,
            printMetadata: metadataByName.get(item.name) ?? null }];
        }) : [];
        result = { files, truncated: (p.result?.files?.length ?? 0) > 500 };
      } else if (operation.kind === 'UPLOAD' && ok) {
        const uploaded = p.result;
        ok = uploaded?.verified === true && uploaded.name === operation.file_name && uploaded.size === operation.expected_size &&
          typeof uploaded.sha256 === 'string' && uploaded.sha256.toLowerCase() === String(operation.expected_sha256).toLowerCase();
        if (ok) result = { name: uploaded.name, size: uploaded.size, sha256: uploaded.sha256, verified: true };
      }
      const errorCode = ok ? null : typeof p.error === 'string' && /^[A-Z0-9_]{2,80}$/.test(p.error) ? p.error : operation.kind === 'UPLOAD' ? 'P2S_FILE_INTEGRITY_MISMATCH' : 'P2S_FTPS_ERROR';
      const timestamp = now();
      const operationStatus = ok ? 'DONE' : errorCode === 'P2S_FILE_RESULT_UNKNOWN' ? 'UNKNOWN' : 'FAILED';
      await db.batch([
        stmt(db, `UPDATE printer_file_operations SET status=?,result_json=?,error_code=?,progress_bytes=CASE WHEN ?='DONE' THEN progress_total ELSE progress_bytes END,updated_at=?,completed_at=? WHERE id=? AND status='RUNNING'`, operationStatus, result ? JSON.stringify(result) : null, errorCode, operationStatus, timestamp, timestamp, operation.id),
        stmt(db, `UPDATE gateway_commands SET status=?,error=?,acked_at=? WHERE id=? AND store_id=? AND type IN ('printer.files.list','printer.file.upload')`, operationStatus === 'UNKNOWN' ? 'EXPIRED' : operationStatus === 'DONE' ? 'DONE' : 'FAILED', errorCode, timestamp, operation.id, storeId),
        ...(operation.object_key ? [stmt(db, 'DELETE FROM files WHERE key=?', operation.object_key)] : []),
        auditStmt(db, `gateway:${gatewayId}`, `printer.file.${operation.kind.toLowerCase()}.completed`, 'printer', operation.printer_id, { operationId: operation.id, status: ok ? 'DONE' : 'FAILED', fileName: operation.file_name ?? null, size: operation.expected_size ?? null, errorCode }),
      ]);
      if (operation.object_key) await env.FILES.delete(operation.object_key);
      await writeDiagnosticLog(db, { level: ok ? 'INFO' : 'ERROR', service: 'gateway', storeId, event: `printer.file.${operation.kind.toLowerCase()}.completed`, actorId: `gateway:${gatewayId}`, errorCode, context: { operationId: operation.id, printerId: operation.printer_id, status: ok ? 'DONE' : 'FAILED' } });
      return { invalidate: { roles: ['ADMIN'], keys: [`printer:${operation.printer_id}`] } };
    }
    case 'printer.native_result': {
      const operation = await one<any>(db, 'SELECT * FROM printer_native_operations WHERE id=?', p.operationId);
      if (!operation || operation.gateway_id !== gatewayId || operation.printer_id !== p.printerId || !['SENT','UNKNOWN','ACKED','PRINTING','PAUSED','COMPLETED','FAILED'].includes(operation.status)) return { invalidate: null };
      const unknown = p.unknown === true;
      const ok = p.ok === true && p.telemetryConfirmed === true;
      // A fresh report can confirm the start before the connector's result event arrives.
      // Preserve that stronger telemetry state instead of regressing it to ACKED/UNKNOWN.
      const telemetryState = ['PRINTING','PAUSED','COMPLETED','FAILED'].includes(operation.status) ? operation.status : null;
      const status = telemetryState ?? (unknown ? 'UNKNOWN' : !ok ? 'FAILED' : operation.kind === 'TRIAL_START' ? 'ACKED' : 'COMPLETED');
      const errorCode = ok ? null : typeof p.error === 'string' && /^[A-Z0-9_]{2,80}$/.test(p.error) ? p.error : unknown ? 'DEVICE_RESULT_UNKNOWN' : 'DEVICE_COMMAND_FAILED';
      const timestamp = now();
      await db.batch([
        stmt(db, 'UPDATE printer_native_operations SET status=?,result_json=?,error_code=?,acked_at=COALESCE(acked_at,?),telemetry_confirmed_at=CASE WHEN ? IN (\'PRINTING\',\'PAUSED\',\'COMPLETED\') THEN COALESCE(telemetry_confirmed_at,?) WHEN ? THEN ? ELSE telemetry_confirmed_at END,updated_at=?,completed_at=CASE WHEN ? IN (\'FAILED\',\'COMPLETED\') THEN COALESCE(completed_at,?) ELSE completed_at END WHERE id=?', status, JSON.stringify(p.result ?? {}), telemetryState ? null : errorCode, timestamp, status, timestamp, ok, timestamp, timestamp, status, timestamp, operation.id),
        stmt(db, 'UPDATE gateway_commands SET status=?,error=?,acked_at=? WHERE id=? AND store_id=? AND type LIKE \'printer.native.%\'', telemetryState ? 'DONE' : unknown ? 'EXPIRED' : ok ? 'DONE' : 'FAILED', telemetryState ? null : errorCode, timestamp, operation.id, storeId),
        auditStmt(db, `gateway:${gatewayId}`, `printer.${operation.kind.toLowerCase()}.${status.toLowerCase()}`, 'printer', operation.printer_id, { operationId: operation.id, status, errorCode }),
      ]);
      return { invalidate: { roles: ['ADMIN'], keys: [`printer:${operation.printer_id}`] } };
    }
    case 'printer.test_progress': {
      const test = await one<any>(db, 'SELECT printer_id,gateway_id,status,expires_at FROM printer_connection_tests WHERE id=?', p.testId);
      const columns: Record<string, string> = { network: 'network_result', tls: 'tls_result', identity: 'identity_result', mqttAuth: 'mqtt_auth_result', subscribe: 'subscribe_result', telemetry: 'telemetry_result' };
      const column = columns[p.stage];
      if (!test || test.gateway_id !== gatewayId || p.printerId !== test.printer_id || test.status !== 'RUNNING' || Date.parse(test.expires_at) <= Date.now() || !column || !['PASS', 'FAIL', 'NOT_TESTED'].includes(p.status)) return { invalidate: null };
      await db.prepare(`UPDATE printer_connection_tests SET ${column}=? WHERE id=? AND status='RUNNING'`).bind(p.status, p.testId).run();
      return { invalidate: null };
    }
    case 'printer.test_result': {
      const test = await one<any>(db, 'SELECT id, printer_id, gateway_id, status, expires_at FROM printer_connection_tests WHERE id=?', p.testId);
      if (!test || test.gateway_id !== gatewayId || p.printerId !== test.printer_id || !['QUEUED', 'RUNNING'].includes(test.status) || Date.parse(test.expires_at) <= Date.now()) return { invalidate: null };
      const fields = ['network', 'tls', 'identity', 'mqttAuth', 'subscribe', 'telemetry', 'ftps'];
      const safe = Object.fromEntries(fields.map((key) => [key, ['PASS', 'FAIL', 'NOT_TESTED'].includes(p[key]) ? p[key] : 'NOT_TESTED']));
      const requiredPass = ['network', 'tls', 'identity', 'mqttAuth', 'subscribe', 'telemetry'].every((key) => safe[key] === 'PASS');
      const probePass = requiredPass;
      const detail = JSON.stringify({ firmware: typeof p.firmware === 'string' ? p.firmware.slice(0, 80) : null,
        mqttSession: p.mqttSession === 'REUSED_LIVE_SESSION' ? 'REUSED_LIVE_SESSION' : 'UNKNOWN' });
      await db.batch([
        stmt(db, `UPDATE printer_connection_tests SET status=?, network_result=?,tls_result=?,identity_result=?,mqtt_auth_result=?,subscribe_result=?,telemetry_result=?,ftps_result=?,error_code=?,sanitized_details=?,completed_at=?
          WHERE id=? AND status IN ('QUEUED','RUNNING')`, probePass ? 'PASS' : 'FAIL', safe.network, safe.tls, safe.identity, safe.mqttAuth, safe.subscribe, safe.telemetry, safe.ftps,
          typeof p.error === 'string' && /^P2S_[A-Z_]+$/.test(p.error) ? p.error : null, detail, now(), test.id),
        stmt(db, `UPDATE printers SET connection_status=?, activation_level=CASE WHEN ?='PASS' THEN CASE WHEN activation_level='PRINT_READY' THEN activation_level ELSE 'CONNECTED' END ELSE 'UNVERIFIED' END,
          last_connection_test_at=?, last_connection_error=?, certificate_fingerprint=?, firmware_version=? WHERE id=? AND gateway_id=?`,
          requiredPass ? 'CONNECTED' : 'FAILED', requiredPass ? 'PASS' : 'FAIL', now(), typeof p.error === 'string' && /^P2S_[A-Z_]+$/.test(p.error) ? p.error : null,
          typeof p.fingerprint === 'string' && /^[A-F0-9:]{64,95}$/i.test(p.fingerprint) ? p.fingerprint : null,
          typeof p.firmware === 'string' ? p.firmware.slice(0, 80) : null, test.printer_id, gatewayId),
        stmt(db, `UPDATE gateway_commands SET status=?, acked_at=?, error=? WHERE id=? AND store_id=? AND type='printer.probe'`, probePass ? 'DONE' : 'FAILED', now(),
          typeof p.error === 'string' && /^P2S_[A-Z_]+$/.test(p.error) ? p.error : null, test.id, storeId),
        auditStmt(db, `gateway:${gatewayId}`, 'printer.connection_test.completed', 'printer', test.printer_id, { testId: test.id, status: probePass ? 'PASS' : 'FAIL', ...safe }),
      ]);
      await writeDiagnosticLog(db, { level: probePass ? 'INFO' : 'ERROR', service: 'gateway', storeId, event: 'printer.connection_test.completed', actorId: `gateway:${gatewayId}`, errorCode: probePass ? null : (typeof p.error === 'string' && /^P2S_[A-Z_]+$/.test(p.error) ? p.error : 'P2S_PROBE_FAILED'), message: `Printer connection diagnostic ${probePass ? 'passed' : 'failed'}`, context: { testId: test.id, printerId: test.printer_id, ...safe } });
      return { invalidate: { roles: ['ADMIN'], keys: [`printer:${test.printer_id}`, 'printers'] } };
    }
    case 'command.ack': {
      await acknowledgeGatewayCommandStmt(db, gatewayId, p.commandId, storeId, !!p.ok, p.error ?? null).run();
      if (!p.ok) await writeDiagnosticLog(db, { level: 'ERROR', service: 'gateway', storeId, event: 'command.ack_failed', actorId: `gateway:${gatewayId}`, errorCode: typeof p.error === 'string' && /^[A-Z0-9_]{2,80}$/.test(p.error) ? p.error : 'DEVICE_COMMAND_FAILED', context: { commandId: String(p.commandId ?? '').slice(0, 100) } });
      if (!p.ok) {
        const cmd = await one<any>(db, 'SELECT * FROM gateway_commands WHERE id=? AND gateway_id=? AND store_id=?', p.commandId, gatewayId, storeId);
        if (cmd?.type === 'printer.start' && cmd.task_id) {
          const t = await loadTask(db, cmd.task_id, storeId);
          if (t.status === 'STARTING') {
            await transition(db, t, 'start_failed', { type: 'GATEWAY', id: gatewayId }, {
              set: { failure_code: 'START_REJECTED', failure_detail: String(p.error ?? '').slice(0, 300) }, note: `打印机没有开始：${p.error ?? ''}`,
              extra: [stmt(db, "UPDATE printers SET status=CASE WHEN maintenance=1 THEN 'MAINTENANCE' ELSE 'IDLE' END, current_task_id=NULL, updated_at=? WHERE id=? AND current_task_id=?", now(), t.printer_id, t.id),
                ...(await techNotifyStmts(db, storeId, `${t.task_no} 没能开始打印`, '/tech/print?tab=problem'))],
            });
          }
        }
      }
      return { invalidate: { roles: ['ADMIN'], keys: ['dispatch', 'tasks', 'printers'] } };
    }
    case 'task.prepared': {
      const t = await loadTask(db, p.taskId, storeId);
      if (t.status !== 'PREPARING') return { invalidate: null };
      await transition(db, t, 'prepared', { type: 'GATEWAY', id: gatewayId }, {
        set: { artifact_key: p.artifactKey, artifact_sha256: p.artifactSha256 ?? null, proof_key: p.proofKey ?? null, base_stl_key: p.baseStlKey ?? null, est_seconds: p.seconds ?? null, est_grams: p.grams ?? null },
        note: '模型和打印文件都准备好了',
        extra: [stmt(db, "UPDATE gateway_commands SET status='DONE' WHERE task_id=? AND store_id=? AND type='task.prepare'", t.id, storeId)],
      });
      return { invalidate: { users: [t.student_id], roles: ['ADMIN'], keys: ['tasks', 'dispatch'] } };
    }
    case 'task.prepare_failed': {
      const t = await loadTask(db, p.taskId, storeId);
      if (t.status !== 'PREPARING') return { invalidate: null };
      await transition(db, t, 'prepare_failed', { type: 'GATEWAY', id: gatewayId }, {
        set: { failure_code: p.code ?? 'PREPARE_FAILED', failure_detail: String(p.detail ?? '').slice(0, 500) }, note: humanFailure(p.code ?? 'PREPARE_FAILED'),
        extra: [stmt(db, "UPDATE gateway_commands SET status='FAILED', error=? WHERE task_id=? AND type='task.prepare'", String(p.detail ?? '').slice(0, 300), t.id),
          ...(await techNotifyStmts(db, storeId, `${t.task_no} 准备失败：${humanFailure(p.code)}`, '/tech/print?tab=problem'))],
      });
      return { invalidate: { users: [t.student_id], roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'dispatch'] } };
    }
    case 'task.started': {
      const t = await loadTask(db, p.taskId, storeId);
      if (t.status !== 'STARTING') return { invalidate: null };
      await transition(db, t, 'started', { type: 'GATEWAY', id: gatewayId }, {
        set: { started_at: now(), captured: t.points_total > 0 ? 1 : 0 }, note: '打印机开始打印了',
        extra: [...captureStmts(db, t), stmt(db, "UPDATE printers SET status='PRINTING', updated_at=? WHERE id=?", now(), t.printer_id),
          stmt(db, "UPDATE gateway_commands SET status='DONE' WHERE task_id=? AND store_id=? AND type='printer.start'", t.id, storeId)],
      });
      return { invalidate: { users: [t.student_id], roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'wallet', 'dispatch', 'printers'] } };
    }
    case 'task.progress': {
      const t = await one<TaskRow>(db, 'SELECT * FROM print_tasks WHERE id=? AND store_id=?', p.taskId, storeId);
      if (!t || !['PRINTING', 'PAUSED'].includes(t.status)) return { invalidate: null };
      let st = t.status;
      if (p.paused === true && t.status === 'PRINTING') st = await transition(db, t, 'pause', { type: 'GATEWAY', id: gatewayId }, { note: '暂停了' });
      else if (p.paused === false && t.status === 'PAUSED') st = await transition(db, t, 'resume', { type: 'GATEWAY', id: gatewayId }, { note: '继续打印' });
      await db.prepare('UPDATE print_tasks SET progress=?, remaining_min=?, updated_at=? WHERE id=?').bind(Math.max(0, Math.min(100, Math.round(p.progress ?? 0))), p.remainingMin ?? null, now(), t.id).run();
      return { invalidate: { users: [t.student_id], roles: ['ADMIN', 'TEACHER'], keys: [`task:${t.id}`, ...(st !== t.status ? ['tasks'] : [])] } };
    }
    case 'task.finished': {
      const t = await loadTask(db, p.taskId, storeId);
      if (!['PRINTING', 'PAUSED'].includes(t.status)) return { invalidate: null };
      const t2 = t.status === 'PAUSED' ? await loadTask(db, t.id, storeId).then(async (x) => { await transition(db, x, 'resume', { type: 'GATEWAY', id: gatewayId }); return loadTask(db, t.id, storeId); }) : t;
      for (let i = 0; i < 5; i++) {
        try {
          await transition(db, t2, 'finish', { type: 'GATEWAY', id: gatewayId }, {
            set: { finished_at: now(), progress: 100, remaining_min: 0, pickup_code: pickupCode() }, note: '打印完成，可以交给学生了',
            extra: [stmt(db, "UPDATE printers SET status=CASE WHEN maintenance=1 THEN 'MAINTENANCE' ELSE 'NEEDS_BED_CLEAR' END, needs_bed_clear=1, current_task_id=NULL, updated_at=? WHERE id=?", now(), t.printer_id),
              notifyStmt(db, t.created_by, 'ready', `${itemLabel(t)} 做好了，可以交给学生`, t.created_by_role === 'TEACHER' ? '/t/handout' : '/a/pickup')],
          });
          break;
        } catch (e) { if (!/pickup_code|UNIQUE/.test(String((e as any)?.message))) throw e; }
      }
      return { invalidate: { users: [t.student_id, t.created_by], roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'dispatch', 'printers', 'pickup'] } };
    }
    case 'task.failed': {
      const t = await loadTask(db, p.taskId, storeId);
      if (!['PRINTING', 'PAUSED'].includes(t.status)) return { invalidate: null };
      await transition(db, t, 'fail', { type: 'GATEWAY', id: gatewayId }, {
        set: { failure_code: p.code ?? 'PRINT_FAILED', failure_detail: String(p.detail ?? '').slice(0, 500) }, note: humanFailure(p.code ?? 'PRINT_FAILED'),
        extra: [stmt(db, "UPDATE printers SET status=CASE WHEN maintenance=1 THEN 'MAINTENANCE' ELSE 'NEEDS_BED_CLEAR' END, needs_bed_clear=1, current_task_id=NULL, updated_at=? WHERE id=?", now(), t.printer_id),
          ...(await techNotifyStmts(db, storeId, `${t.task_no} 打印失败：${humanFailure(p.code)}`, '/tech/print?tab=problem'))],
      });
      return { invalidate: { users: [t.student_id], roles: ['ADMIN', 'TEACHER'], keys: ['tasks', 'dispatch', 'printers'] } };
    }
    case 'model.validated': {
      const m = await one<any>(db, 'SELECT id, status, auto_list, cover_key FROM models WHERE id=?', p.modelId);
      if (!m || m.status !== 'VALIDATING') return { invalidate: null };
      if (p.ok) {
        const next = m.auto_list && m.cover_key ? 'LISTED' : 'READY';
        await db.batch([stmt(db, "UPDATE models SET status=?, auto_list=0, handle_stl_key=?, size_x_mm=?, size_y_mm=?, size_z_mm=?, est_grams=?, est_seconds=?, adapter_version=?, invalid_reason=NULL, updated_at=? WHERE id=? AND status='VALIDATING'",
          next, p.handleStlKey, p.size?.[0] ?? null, p.size?.[1] ?? null, p.size?.[2] ?? null, p.grams ?? null, p.seconds ?? null, p.adapterVersion ?? 'qd18-v1', now(), m.id),
          stmt(db, "UPDATE gateway_commands SET status='DONE' WHERE model_id=? AND store_id=? AND type='model.validate'", m.id, storeId)]);
      } else {
        await db.batch([stmt(db, "UPDATE models SET status='INVALID', invalid_reason=?, updated_at=? WHERE id=?", String(p.error ?? '').slice(0, 300), now(), m.id),
          stmt(db, "UPDATE gateway_commands SET status='FAILED', error=? WHERE model_id=? AND store_id=? AND type='model.validate'", String(p.error ?? '').slice(0, 300), m.id, storeId)]);
      }
      return { invalidate: { roles: ['ADMIN', 'TEACHER'], keys: ['models'] } };
    }
    case 'model.slice_result': {
      if (typeof p.jobId !== 'string' || typeof p.ok !== 'boolean') return { invalidate: null };
      const job = await one<any>(db, `SELECT j.*,c.status AS command_status,c.gateway_id AS command_gateway_id
        FROM model_slice_jobs j JOIN gateway_commands c ON c.id=j.id AND c.store_id=j.store_id
        WHERE j.id=? AND j.store_id=? AND j.gateway_id=? AND c.type='model.slice'`, p.jobId, storeId, gatewayId);
      if (!job || job.status !== 'RUNNING' || job.command_status !== 'SENT' || job.command_gateway_id !== gatewayId) return { invalidate: null };
      const timestamp = now();
      const failJob = async (errorCode: string) => {
        await db.batch([
          stmt(db, "UPDATE model_slice_jobs SET status='FAILED',error_code=?,completed_at=?,updated_at=? WHERE id=? AND status='RUNNING'", errorCode, timestamp, timestamp, job.id),
          stmt(db, "UPDATE gateway_commands SET status='FAILED',error=?,acked_at=? WHERE id=? AND store_id=? AND gateway_id=? AND status='SENT'", errorCode, timestamp, job.id, storeId, gatewayId),
          stmt(db, 'DELETE FROM files WHERE key=?', job.output_key),
          auditStmt(db, `gateway:${gatewayId}`, 'model.slice.failed', 'model_slice_job', job.id, { errorCode }),
        ]);
        await env.FILES.delete(job.output_key);
        return { invalidate: { roles: ['ADMIN'], keys: ['model-slicing'] } };
      };
      if (!p.ok) {
        const errorCode = typeof p.errorCode === 'string' && /^SLICER_[A-Z0-9_]{2,72}$/.test(p.errorCode) ? p.errorCode : 'SLICER_FAILED';
        return failJob(errorCode);
      }
      const key = `model-slice-jobs/${job.id}/output.gcode.3mf`;
      if (p.outputKey !== key || !Number.isSafeInteger(p.size) || p.size < 4 || p.size > 24 * 1024 * 1024 || typeof p.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(p.sha256)) {
        return failJob('SLICER_RESULT_INVALID');
      }
      const fileRow = await one<any>(db, "SELECT size,sha256,kind FROM files WHERE key=? AND created_by=?", key, `gateway:${gatewayId}`);
      const object = await env.FILES.get(key);
      if (!fileRow || fileRow.kind !== 'model_slice' || fileRow.size !== p.size || fileRow.sha256 !== p.sha256 || !object || object.size !== p.size) return failJob('SLICER_RESULT_INVALID');
      let inspected;
      try {
        const bytes = new Uint8Array(await object.arrayBuffer());
        if (bytes.byteLength !== p.size || await sha256Hex(bytes.slice().buffer as ArrayBuffer) !== p.sha256) return failJob('SLICER_RESULT_INVALID');
        inspected = await inspectSliced3MF('sliced-model.gcode.3mf', bytes);
      } catch { return failJob('SLICER_RESULT_INVALID'); }
      if (inspected.kind !== 'SLICED' || inspected.printable !== true || inspected.printerModelId !== 'Bambu Lab P2S') return failJob('SLICER_RESULT_INVALID');
      // Store only production facts used by the UI; avoid persisting embedded 3MF preview images or object names.
      const metadata = {
        kind: inspected.kind, printable: inspected.printable, printerModelId: inspected.printerModelId,
        projectFilamentCount: inspected.projectFilamentCount, nozzleDiameters: inspected.nozzleDiameters,
        plates: inspected.plates.map((plate) => ({ id: plate.id, name: plate.name, estimatedSeconds: plate.estimatedSeconds,
          filaments: plate.filaments.map((filament) => ({ id: filament.id, type: filament.type, color: filament.color,
            usedGrams: filament.usedGrams, used: filament.used })) })),
      };
      await db.batch([
        stmt(db, "UPDATE model_slice_jobs SET status='DONE',output_sha256=?,output_size=?,metadata_json=?,completed_at=?,updated_at=? WHERE id=? AND status='RUNNING'", p.sha256, p.size, JSON.stringify(metadata), timestamp, timestamp, job.id),
        stmt(db, "UPDATE gateway_commands SET status='DONE',acked_at=? WHERE id=? AND store_id=? AND gateway_id=? AND status='SENT'", timestamp, job.id, storeId, gatewayId),
        auditStmt(db, `gateway:${gatewayId}`, 'model.slice.completed', 'model_slice_job', job.id, { outputSha256: p.sha256, outputSize: p.size, plateCount: inspected.plates.length }),
      ]);
      return { invalidate: { roles: ['ADMIN'], keys: ['model-slicing'] } };
    }
    default: return { invalidate: null };
  }
}

async function onTelemetry(env: Env, storeId: string, p: { printerId: string; reportedAt?: string | null } & Telemetry & { online?: boolean }) {
  const db = env.DB;
  const pr = await one<any>(db, 'SELECT id, status, maintenance, needs_bed_clear, current_task_id FROM printers WHERE id=? AND store_id=?', p.printerId, storeId);
  if (!pr) return { invalidate: null };
  const severe = (p.hms ?? []).some((h) => h.severity === 'fatal' || h.severity === 'serious');
  let status: string;
  const gs = (p.gcodeState ?? '').toUpperCase();
  if (p.online === false) status = 'OFFLINE';
  else if (pr.maintenance) status = 'MAINTENANCE';
  else if (severe) status = 'ERROR';
  else if (gs === 'RUNNING' || gs === 'PREPARE') status = 'PRINTING';
  else if (gs === 'PAUSE') status = 'PAUSED';
  else if (gs === 'FAILED') status = 'ERROR';
  else if (['IDLE', 'FINISH'].includes(gs)) {
    if (pr.status === 'RESERVED') status = 'RESERVED';
    else if (pr.needs_bed_clear) status = 'NEEDS_BED_CLEAR';
    else status = 'IDLE';
  } else status = pr.status;
  const { printerId, online, ...tel } = p;
  const parsedReportAt = typeof p.reportedAt === 'string' ? Date.parse(p.reportedAt) : NaN;
  const hasReportTimestamp = Object.prototype.hasOwnProperty.call(p, 'reportedAt');
  const reportAt = Number.isFinite(parsedReportAt) ? new Date(parsedReportAt).toISOString() : hasReportTimestamp || p.online === false ? null : now();
  await db.prepare('UPDATE printers SET status=?, telemetry_json=?, last_telemetry_at=COALESCE(?,last_telemetry_at), updated_at=? WHERE id=?')
    .bind(status, JSON.stringify(tel), reportAt, now(), pr.id).run();
  const trial = await one<any>(db, `SELECT id,status,file_name,plate_id FROM printer_native_operations WHERE printer_id=? AND kind='TRIAL_START' AND status IN ('SENT','ACKED','PRINTING','PAUSED','UNKNOWN') ORDER BY created_at DESC LIMIT 1`, pr.id);
  if (trial) {
    const state = String(p.gcodeState ?? '').toUpperCase();
    const expectedPlatePath = `Metadata/plate_${trial.plate_id}.gcode`;
    const reportedPath = String(p.gcodeFile ?? '').replace(/^\/+/, '');
    const expectedName = String(trial.file_name ?? '').replace(/\.gcode\.3mf$/i, '');
    const matchingFile = reportedPath === expectedPlatePath || reportedPath.endsWith(`/${expectedPlatePath}`) || String(p.jobName ?? '') === expectedName;
    let next: string | null = null;
    if (['RUNNING', 'PREPARE'].includes(state) && matchingFile) next = 'PRINTING';
    else if (state === 'PAUSE' && ['PRINTING', 'ACKED'].includes(trial.status)) next = 'PAUSED';
    else if (state === 'RUNNING' && trial.status === 'PAUSED' && matchingFile) next = 'PRINTING';
    else if (state === 'FINISH' && ['PRINTING', 'PAUSED'].includes(trial.status)) next = 'COMPLETED';
    else if (state === 'FAILED' && ['PRINTING', 'PAUSED'].includes(trial.status)) next = 'FAILED';
    else if (state === 'IDLE' && ['PRINTING', 'PAUSED'].includes(trial.status)) {
      const stop = await one<any>(db, `SELECT id FROM printer_native_operations WHERE printer_id=? AND kind='STOP' AND status IN ('SENT','ACKED','COMPLETED') AND created_at>=? ORDER BY created_at DESC LIMIT 1`, pr.id, new Date(Date.now() - 2 * 60_000).toISOString());
      if (stop) next = 'STOPPED';
    }
    if (next && next !== trial.status) {
      const finished = ['COMPLETED','FAILED'].includes(next) ? now() : null;
      await db.batch([
        stmt(db, 'UPDATE printer_native_operations SET status=?,telemetry_confirmed_at=?,updated_at=?,completed_at=COALESCE(?,completed_at) WHERE id=?', next, now(), now(), finished, trial.id),
        auditStmt(db, 'device:telemetry', `printer.trial.${next.toLowerCase()}`, 'printer', pr.id, { operationId: trial.id, deviceState: state }),
      ]);
    }
  }
  if (p.chamberLight === 'on' || p.chamberLight === 'off') {
    const lampCommands = await all<any>(db, "SELECT id,payload_json FROM gateway_commands WHERE printer_id=? AND store_id=? AND type='printer.light' AND status='ACKED'", pr.id, storeId);
    for (const command of lampCommands) {
      try {
        if (JSON.parse(command.payload_json).value === p.chamberLight) {
          await db.prepare("UPDATE gateway_commands SET status='DONE' WHERE id=? AND store_id=? AND status='ACKED'").bind(command.id, storeId).run();
        }
      } catch { /* ignore malformed historical command rows */ }
    }
  }
  return { invalidate: status !== pr.status ? { roles: ['ADMIN'], keys: ['printers', 'dispatch'] } : { roles: ['ADMIN'], keys: [`printer:${pr.id}`] } };
}

export { auditStmt, runBatch };
