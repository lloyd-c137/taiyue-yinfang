// 每个门店一个 StoreHub：
//  1) 浏览器实时通道（只推「什么变了」，前端重新拉取）
//  2) 门店网关长连接（指令下发、事件回传）
//  3) 打印机启动串行化（PrinterLock 职责：同一门店的启动请求排队执行）
import { DurableObject } from 'cloudflare:workers';
import { Env, one, all, stmt, now, id, auditStmt, ApiError, conflict, writeDiagnosticLog } from '../lib/core';
import { handleGatewayEvent, helloPayload, signCommand, claimPrepare, enqueueStmt, pendingGatewayCommands } from '../services/gateway';
import { loadTask, transition } from '../services/tasks';
import { startChecks, PrinterRow, gatewayOnline } from '../services/dispatch';
import { sanitizeSliceProfiles } from '../services/slicing-profiles';

type Invalidate = { users?: string[]; roles?: string[]; keys: string[] };

export class StoreHub extends DurableObject<Env> {
  private lock: Promise<unknown> = Promise.resolve();
  private socketLock: Promise<unknown> = Promise.resolve();
  private storeId = 'main';

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => undefined);
    return run;
  }

  private socketSerial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.socketLock.then(fn, fn);
    this.socketLock = run.catch(() => undefined);
    return run;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    this.storeId = req.headers.get('x-store-id') ?? this.storeId;
    try {
      switch (url.pathname) {
        case '/ws/browser': {
          const sessionId = req.headers.get('x-session-id');
          const userId = req.headers.get('x-user-id'), role = req.headers.get('x-user-role'), storeId = req.headers.get('x-store-id');
          if (!sessionId || !userId || !role || !storeId) return Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 });
          return this.socketSerial(async () => {
            const active = await one(this.env.DB, `SELECT 1 AS active FROM sessions s JOIN users u ON u.id=s.user_id
              WHERE s.id=? AND s.user_id=? AND u.role=? AND u.store_id=? AND u.status='ACTIVE' AND s.revoked_at IS NULL AND s.expires_at>?`, sessionId, userId, role, storeId, now());
            if (!active) return Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 });
            const pair = new WebSocketPair();
            this.ctx.acceptWebSocket(pair[1], [`u:${userId}`, `r:${role}`, `s:${sessionId}`]);
            return new Response(null, { status: 101, webSocket: pair[0] });
          });
        }
        case '/ws/gateway': {
          const gid = req.headers.get('x-gateway-id')!;
          for (const old of this.ctx.getWebSockets(`gw:${gid}`)) old.close(4000, 'replaced');
          const pair = new WebSocketPair();
          this.ctx.acceptWebSocket(pair[1], ['gw', `gw:${gid}`]);
          return new Response(null, { status: 101, webSocket: pair[0] });
        }
        case '/notify': { this.broadcast(await req.json()); return Response.json({ ok: true }); }
        case '/kick-sessions': {
          const body = await req.json<{ sessionIds?: unknown }>();
          if (!Array.isArray(body.sessionIds) || body.sessionIds.length > 200 || body.sessionIds.some((id) => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id))) {
            return Response.json({ code: 'INVALID_SESSION_IDS' }, { status: 400 });
          }
          await this.socketSerial(async () => {
            for (const sessionId of new Set(body.sessionIds as string[])) {
              for (const ws of this.ctx.getWebSockets(`s:${sessionId}`)) ws.close(4001, 'session revoked');
            }
          });
          return Response.json({ ok: true });
        }
        case '/kick': { await this.serial(() => this.pump()); return Response.json({ ok: true }); }
        case '/start': {
          const b = await req.json<{ taskId: string; printerId: string; actorId: string }>();
          const r = await this.serial(() => this.start(b.taskId, b.printerId, b.actorId));
          return Response.json(r);
        }
        case '/status': return Response.json({ gateways: this.ctx.getWebSockets('gw').length, browsers: this.ctx.getWebSockets().length });
      }
      return new Response('not found', { status: 404 });
    } catch (e) {
      if (e instanceof ApiError) return Response.json({ code: e.code, message: e.message, details: e.details }, { status: e.status });
      console.error('hub error', e);
      return Response.json({ code: 'HUB_ERROR', message: '服务出了点问题，请重试' }, { status: 500 });
    }
  }

  private broadcast(inv: Invalidate) {
    const msg = JSON.stringify({ type: 'invalidate', keys: inv.keys });
    const seen = new Set<WebSocket>();
    for (const u of inv.users ?? []) for (const ws of this.ctx.getWebSockets(`u:${u}`)) seen.add(ws);
    for (const r of inv.roles ?? []) {
      for (const ws of this.ctx.getWebSockets(`r:${r}`)) seen.add(ws);
      if (r === 'ADMIN') for (const ws of this.ctx.getWebSockets('r:TECH')) seen.add(ws);
    }
    for (const ws of seen) { try { ws.send(msg); } catch { /* closed */ } }
  }

  private gatewaySocket(gatewayId?: string): { ws: WebSocket; gid: string } | null {
    const ws = (gatewayId ? this.ctx.getWebSockets(`gw:${gatewayId}`) : this.ctx.getWebSockets('gw'))[0];
    if (!ws) return null;
    const tag = this.ctx.getTags(ws).find((t) => t.startsWith('gw:'))!;
    return { ws, gid: tag.slice(3) };
  }

  /** 把待发送的指令发给网关（网关断线时留在库里，重连后补发） */
  private async pump() {
    const gw = this.gatewaySocket();
    await claimPrepare(this.env, this.storeId);
    const cmds = await pendingGatewayCommands(this.env.DB, this.storeId, new Date(Date.now() - 60_000).toISOString());
    for (const c of cmds) {
      if (c.type === 'printer.probe') {
        const test = await one<any>(this.env.DB, 'SELECT expires_at,status,printer_id FROM printer_connection_tests WHERE id=?', c.id);
        if (!test || test.status !== 'QUEUED' || Date.parse(test.expires_at) <= Date.now()) {
          await this.env.DB.batch([
            stmt(this.env.DB, "UPDATE printer_connection_tests SET status='TIMEOUT',error_code='P2S_TELEMETRY_TIMEOUT',completed_at=? WHERE id=? AND status='QUEUED'", now(), c.id),
            stmt(this.env.DB, "UPDATE gateway_commands SET status='EXPIRED',error='P2S_TELEMETRY_TIMEOUT' WHERE id=? AND store_id=? AND status IN ('PENDING','SENT')", c.id, this.storeId),
            ...(test?.printer_id ? [stmt(this.env.DB, "UPDATE printers SET connection_status='FAILED',last_connection_error='P2S_TELEMETRY_TIMEOUT' WHERE id=? AND connection_status='NOT_TESTED'", test.printer_id)] : []),
          ]);
          continue;
        }
      }
      if (c.type === 'printer.file.upload' && c.status === 'SENT') {
        const operation = await one<any>(this.env.DB, 'SELECT object_key FROM printer_file_operations WHERE id=? AND status=\'RUNNING\'', c.id);
        await this.env.DB.batch([
          stmt(this.env.DB, "UPDATE printer_file_operations SET status='UNKNOWN',error_code='P2S_FILE_RESULT_UNKNOWN',updated_at=?,completed_at=? WHERE id=? AND status='RUNNING'", now(), now(), c.id),
          stmt(this.env.DB, "UPDATE gateway_commands SET status='EXPIRED',error='P2S_FILE_RESULT_UNKNOWN' WHERE id=? AND store_id=? AND status='SENT'", c.id, this.storeId),
          ...(operation?.object_key ? [stmt(this.env.DB, 'DELETE FROM files WHERE key=?', operation.object_key)] : []),
        ]);
        if (operation?.object_key) await this.env.FILES.delete(operation.object_key);
        continue;
      }
      if (c.type === 'printer.files.list' && c.status === 'SENT') {
        await this.env.DB.batch([
          stmt(this.env.DB, "UPDATE printer_file_operations SET status='FAILED',error_code='P2S_FILE_RESULT_TIMEOUT',updated_at=?,completed_at=? WHERE id=? AND status='RUNNING'", now(), now(), c.id),
          stmt(this.env.DB, "UPDATE gateway_commands SET status='EXPIRED',error='P2S_FILE_RESULT_TIMEOUT' WHERE id=? AND store_id=? AND status='SENT'", c.id, this.storeId),
        ]);
        continue;
      }
      if (c.type.startsWith('printer.native.') && c.status === 'SENT') {
        await this.env.DB.batch([
          stmt(this.env.DB, "UPDATE printer_native_operations SET status='UNKNOWN',error_code='DEVICE_RESULT_UNKNOWN',updated_at=?,completed_at=? WHERE id=? AND status='SENT'", now(), now(), c.id),
          stmt(this.env.DB, "UPDATE gateway_commands SET status='EXPIRED',error='DEVICE_RESULT_UNKNOWN' WHERE id=? AND store_id=? AND status='SENT'", c.id, this.storeId),
        ]);
        continue;
      }
      const commandGateway = c.type === 'model.slice' ? this.gatewaySocket(c.gateway_id ?? undefined) : gw;
      if (c.type === 'model.slice' && c.status === 'SENT') {
        const job = await one<any>(this.env.DB, 'SELECT status,updated_at,output_key FROM model_slice_jobs WHERE id=? AND store_id=? AND gateway_id=?', c.id, this.storeId, c.gateway_id);
        if (job?.status === 'RUNNING' && Date.parse(job.updated_at) < Date.now() - 12 * 60_000) {
          await this.env.DB.batch([
            stmt(this.env.DB, "UPDATE model_slice_jobs SET status='UNKNOWN',error_code='SLICE_RESULT_UNKNOWN',completed_at=?,updated_at=? WHERE id=? AND status='RUNNING'", now(), now(), c.id),
            stmt(this.env.DB, "UPDATE gateway_commands SET status='EXPIRED',error='SLICE_RESULT_UNKNOWN' WHERE id=? AND store_id=? AND status='SENT'", c.id, this.storeId),
            ...(job.output_key ? [stmt(this.env.DB, 'DELETE FROM files WHERE key=?', job.output_key)] : []),
          ]);
          if (job.output_key) await this.env.FILES.delete(job.output_key);
        }
        // Slicing can take up to ten minutes; never replay a sent local job.
        continue;
      }
      if (!commandGateway) continue;
      if (['printer.start', 'printer.light', 'printer.file.upload'].includes(c.type) && c.status === 'SENT') {
        // 设备写入指令状态未知时不自动重发；避免重复执行真实硬件操作。
        continue;
      }
      const cmd = await signCommand(this.env, commandGateway.gid, { id: c.id, type: c.type, payloadJson: c.payload_json, expiresAt: new Date(Date.now() + 60_000).toISOString() });
      if (c.type === 'model.slice') {
        const results = await this.env.DB.batch([
          stmt(this.env.DB, "UPDATE model_slice_jobs SET status='RUNNING',started_at=?,updated_at=? WHERE id=? AND store_id=? AND gateway_id=? AND status='QUEUED'", now(), now(), c.id, this.storeId, commandGateway.gid),
          stmt(this.env.DB, "UPDATE gateway_commands SET status='SENT',sent_at=?,attempts=attempts+1,gateway_id=? WHERE id=? AND store_id=? AND gateway_id=? AND status='PENDING'", now(), commandGateway.gid, c.id, this.storeId, commandGateway.gid),
        ]);
        if (results.some((result) => result.meta.changes !== 1)) continue;
        commandGateway.ws.send(JSON.stringify({ kind: 'command', ...cmd }));
        continue;
      }
      commandGateway.ws.send(JSON.stringify({ kind: 'command', ...cmd }));
      if (c.type === 'printer.probe') await this.env.DB.prepare("UPDATE printer_connection_tests SET status='RUNNING' WHERE id=? AND status='QUEUED'").bind(c.id).run();
      if (c.type === 'printer.files.list' || c.type === 'printer.file.upload') await this.env.DB.prepare("UPDATE printer_file_operations SET status='RUNNING',updated_at=? WHERE id=? AND status='QUEUED'").bind(now(), c.id).run();
      if (c.type.startsWith('printer.native.')) await this.env.DB.prepare("UPDATE printer_native_operations SET status='SENT',updated_at=? WHERE id=? AND status='QUEUED'").bind(now(), c.id).run();
      await this.env.DB.prepare("UPDATE gateway_commands SET status='SENT', sent_at=?, attempts=attempts+1, gateway_id=? WHERE id=? AND store_id=?").bind(now(), commandGateway.gid, c.id, this.storeId).run();
    }
  }

  /** 启动打印（串行执行；全部检查在锁内重新计算，不信任前端） */
  private async start(taskId: string, printerId: string, actorId: string) {
    const db = this.env.DB;
    const t = await loadTask(db, taskId, this.storeId);
    if (t.status !== 'READY') throw conflict('这个打印现在不能开始（状态已经变了）', 'STALE');
    if (t.cancel_requested_at) throw conflict('学生申请了取消，请先处理');
    const p = await one<PrinterRow>(db, 'SELECT * FROM printers WHERE id=? AND store_id=?', printerId, t.store_id);
    if (!p) throw conflict('找不到这台打印机');
    const online = !!this.gatewaySocket() && (await gatewayOnline(db, t.store_id));
    const { checks, slots } = await startChecks(this.env, t, p, online);
    const failed = checks.filter((c) => !c.ok);
    if (failed.length) throw new ApiError(422, 'CHECKS_FAILED', failed[0].detail ?? `${failed[0].label}：没通过`, { checks });
    const payload = {
      taskId: t.id, taskNo: t.task_no, printerId: p.id, serial: p.serial, artifactKey: t.artifact_key, artifactSha256: (t as any).artifact_sha256 ?? null,
      amsMapping: { handle: slots.handle, base: slots.base },
    };
    await transition(db, t, 'start', { type: 'USER', id: actorId }, {
      set: { printer_id: p.id }, note: `在 ${p.name} 开始打印（已确认平台清空）`,
      extra: [
        stmt(db, "UPDATE printers SET status='RESERVED', current_task_id=?, bed_clear_confirmed_at=?, bed_clear_confirmed_by=?, updated_at=? WHERE id=? AND status='IDLE' AND current_task_id IS NULL AND needs_bed_clear=0 AND maintenance=0", t.id, now(), actorId, now(), p.id),
        stmt(db, 'INSERT INTO guard_fail (x) SELECT 0 WHERE changes() = 0'),
        enqueueStmt(db, 'printer.start', payload, { storeId: this.storeId, taskId: t.id, printerId: p.id, dedupe: `start:${t.id}:${t.revision + 1}` }),
        auditStmt(db, actorId, 'dispatch.start', 'print_task', t.id, { printerId: p.id, bedClearConfirmed: true }),
      ],
    });
    await this.pump();
    this.broadcast({ roles: ['ADMIN', 'TEACHER'], users: [t.student_id], keys: ['tasks', 'dispatch', 'printers'] });
    return { ok: true };
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const tags = this.ctx.getTags(ws);
    if (!tags.includes('gw')) {
      if (raw === 'ping') {
        const sessionId = tags.find((tag) => tag.startsWith('s:'))?.slice(2);
        const session = sessionId ? await one<any>(this.env.DB, `SELECT s.last_seen_at,s.expires_at,s.revoked_at,u.role,u.status,u.store_id
          FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=?`, sessionId) : null;
        const idleMs = session?.role === 'ADMIN' ? 8 * 60 * 60_000 : 7 * 24 * 60 * 60_000;
        if (!session || session.revoked_at || session.status !== 'ACTIVE' || session.store_id !== this.storeId || Date.parse(session.expires_at) <= Date.now()
          || Date.parse(session.last_seen_at) + idleMs <= Date.now()) {
          ws.close(4001, 'session expired');
          return;
        }
        ws.send('pong');
      }
      return;
    }
    const gid = tags.find((t) => t.startsWith('gw:'))!.slice(3);
    let msg: any;
    try { msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }
    const db = this.env.DB;
    await db.prepare('UPDATE gateways SET last_seen_at=?, version=COALESCE(?, version) WHERE id=?').bind(now(), msg.type === 'hello' ? String(msg.payload?.version ?? '') : null, gid).run();
    if (msg.type === 'hello') {
      const profiles = sanitizeSliceProfiles(msg.payload?.slicer);
      await db.prepare('UPDATE gateways SET slicer_available=?,slice_profiles_json=? WHERE id=? AND store_id=? AND revoked_at IS NULL')
        .bind(profiles.length ? 1 : 0, JSON.stringify(profiles), gid, this.storeId).run();
      ws.send(JSON.stringify({ kind: 'hello.ok', payload: await helloPayload(this.env, this.storeId, gid) }));
      await this.serial(() => this.pump());
      this.broadcast({ roles: ['ADMIN'], keys: ['printers', 'dispatch', 'model-slicing'] });
      return;
    }
    if (msg.type === 'heartbeat') { ws.send(JSON.stringify({ kind: 'ack', id: msg.id })); return; }
    try {
      const r = await this.serial(() => handleGatewayEvent(this.env, this.storeId, gid, msg));
      if (r.invalidate) this.broadcast(r.invalidate);
      ws.send(JSON.stringify({ kind: 'ack', id: msg.id }));
      if (['task.prepared', 'task.prepare_failed', 'task.finished', 'task.failed', 'model.validated', 'model.slice_result'].includes(msg.type)) await this.serial(() => this.pump());
    } catch (e) {
      await writeDiagnosticLog(this.env.DB, {
        level: 'ERROR', service: 'gateway', storeId: this.storeId, event: 'gateway.event_failed', actorId: `gateway:${gid}`,
        errorCode: 'GATEWAY_EVENT_FAILED', message: e instanceof Error ? e.message : String(e),
        context: { messageType: String(msg?.type ?? 'unknown'), messageId: String(msg?.id ?? '').slice(0, 100), stack: e instanceof Error ? e.stack : undefined },
      });
      ws.send(JSON.stringify({ kind: 'nack', id: msg.id, error: String((e as any)?.message ?? e).slice(0, 200) }));
    }
  }

  async webSocketClose(ws: WebSocket) {
    if (this.ctx.getTags(ws).includes('gw')) this.broadcast({ roles: ['ADMIN'], keys: ['printers', 'dispatch', 'model-slicing'] });
  }
}

export { id };
