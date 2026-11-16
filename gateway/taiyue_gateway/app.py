"""门店网关主程序：与 StoreHub 的长连接、指令校验与执行、事件发件箱、遥测上报（docs/10）。"""
from __future__ import annotations
import asyncio
import hashlib
import hmac
import json
import logging
import os
import sqlite3
import tempfile
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import httpx
import websockets

from . import __version__
from .build import build_task, validate_model, PrepareError
from .printers.base import PrinterDriver
from .printers.simulated import SimulatedP2S
from .printers.p2s_lan import P2SLan

log = logging.getLogger('taiyue.gateway')


@dataclass
class Config:
    api: str
    token: str
    data_dir: Path
    slicer: str | None = None
    slicer_profiles: str | None = None
    force_simulated: bool = False

    @classmethod
    def from_env(cls):
        token = os.environ.get('TAIYUE_GATEWAY_TOKEN') or Path(os.environ.get('TAIYUE_GATEWAY_TOKEN_FILE', '/etc/taiyue-gateway/token')).read_text().strip()
        d = Path(os.environ.get('TAIYUE_DATA_DIR', '/var/lib/taiyue-gateway'))
        d.mkdir(parents=True, exist_ok=True)
        return cls(api=os.environ.get('TAIYUE_API', 'http://localhost:8787').rstrip('/'), token=token, data_dir=d,
                   slicer=os.environ.get('TAIYUE_SLICER') or None, slicer_profiles=os.environ.get('TAIYUE_SLICER_PROFILES') or None,
                   force_simulated=os.environ.get('TAIYUE_FORCE_SIMULATED') == '1')


class Store:
    """本地 SQLite：事件发件箱、已执行指令、打印机上的当前任务（重启后可恢复）。"""
    def __init__(self, path: Path):
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.lock = threading.Lock()
        self.db.executescript('''
          CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY, body TEXT NOT NULL, created REAL NOT NULL);
          CREATE TABLE IF NOT EXISTS done_cmds (id TEXT PRIMARY KEY, at REAL NOT NULL);
          CREATE TABLE IF NOT EXISTS jobs (printer_id TEXT PRIMARY KEY, task_id TEXT, task_no TEXT, phase TEXT, stop_code TEXT);
        ''')

    def x(self, sql, *a):
        with self.lock:
            return self.db.execute(sql, a).fetchall()


class Gateway:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.store = Store(cfg.data_dir / 'gateway.db')
        self.sign_key = hmac.new(cfg.token.encode(), b'taiyue-cmd', hashlib.sha256).hexdigest()
        self.http = httpx.Client(base_url=cfg.api, headers={'authorization': f'Bearer {cfg.token}'}, timeout=120)
        self.printers: dict[str, PrinterDriver] = {}
        self.ws = None
        self.loop: asyncio.AbstractEventLoop | None = None
        self.cache = cfg.data_dir / 'cache'; self.cache.mkdir(exist_ok=True)
        (cfg.data_dir / 'pins').mkdir(exist_ok=True)
        self.pool = asyncio.Semaphore(2)
        self.last_tel: dict[str, float] = {}

    # ---------- 文件 ----------
    def fetch(self, key: str) -> Path:
        suffix = ''.join(Path(key).suffixes[-2:]) if key.endswith('.gcode.3mf') else Path(key).suffix
        dest = self.cache / (hashlib.sha256(key.encode()).hexdigest() + suffix)
        if dest.exists():
            return dest
        r = self.http.get(f'/gateway/files/{key}')
        r.raise_for_status()
        tmp = dest.with_suffix('.part'); tmp.write_bytes(r.content); tmp.rename(dest)
        return dest

    def put(self, key: str, data: bytes, ct: str) -> str:
        r = self.http.put(f'/gateway/files/{key}', content=data, headers={'content-type': ct})
        r.raise_for_status()
        return r.json()['sha256']

    # ---------- 事件 ----------
    def emit(self, type_: str, payload: dict):
        eid = uuid.uuid4().hex
        self.store.x('INSERT INTO outbox (id, body, created) VALUES (?,?,?)', eid, json.dumps({'id': eid, 'type': type_, 'payload': payload}, ensure_ascii=False), time.time())
        if self.loop:
            self.loop.call_soon_threadsafe(lambda: asyncio.ensure_future(self.flush()))

    async def flush(self):
        if not self.ws:
            return
        for (body,) in self.store.x('SELECT body FROM outbox ORDER BY created LIMIT 50'):
            try:
                await self.ws.send(body)
            except Exception:  # noqa: BLE001
                return

    async def send_now(self, type_: str, payload: dict):
        if self.ws:
            try:
                await self.ws.send(json.dumps({'id': uuid.uuid4().hex, 'type': type_, 'payload': payload}, ensure_ascii=False))
            except Exception:  # noqa: BLE001
                pass

    # ---------- 打印机 ----------
    def configure(self, hello: dict):
        wanted = {p['id']: p for p in hello.get('printers', [])}
        for pid in list(self.printers):
            if pid not in wanted:
                self.printers.pop(pid).close()
        for i, (pid, p) in enumerate(wanted.items()):
            old = self.printers.get(pid)
            if old and old.cfg == p:
                continue
            if old:
                old.close()
            drv: PrinterDriver
            if p['driver'] == 'SIMULATED' or self.cfg.force_simulated:
                drv = SimulatedP2S(p, self.on_printer_change, index=i)
            else:
                drv = P2SLan(p, self.on_printer_change, self.cfg.data_dir / 'pins')
            self.printers[pid] = drv
            try:
                drv.connect()
            except Exception as e:  # noqa: BLE001
                log.warning('printer %s connect failed: %s', p['name'], e)

    def on_printer_change(self, drv: PrinterDriver):
        """驱动线程回调：根据打印机真实状态推进任务（只有运行中才算开始）。"""
        row = self.store.x('SELECT task_id, task_no, phase, stop_code FROM jobs WHERE printer_id=?', drv.id)
        t = drv.t
        if row:
            task_id, task_no, phase, stop_code = row[0]
            same_job = (t.jobName or '').startswith(task_no)
            if phase == 'starting' and t.gcodeState in ('RUNNING',) and same_job:
                self.store.x("UPDATE jobs SET phase='printing' WHERE printer_id=?", drv.id)
                self.emit('task.started', {'taskId': task_id})
            elif phase in ('printing', 'starting') and same_job and t.gcodeState in ('RUNNING', 'PAUSE'):
                if phase == 'printing':
                    now = time.time()
                    if now - self.last_tel.get(task_id, 0) > 3 or t.gcodeState == 'PAUSE':
                        self.last_tel[task_id] = now
                        self.emit('task.progress', {'taskId': task_id, 'progress': t.progress, 'remainingMin': t.remainingMin, 'paused': t.gcodeState == 'PAUSE'})
            elif phase == 'printing' and t.gcodeState == 'FINISH':
                self.store.x('DELETE FROM jobs WHERE printer_id=?', drv.id)
                self.emit('task.finished', {'taskId': task_id})
            elif phase in ('printing', 'starting') and t.gcodeState == 'FAILED':
                self.store.x('DELETE FROM jobs WHERE printer_id=?', drv.id)
                hms = (t.hms or [{}])[0]
                code = stop_code or ('NOZZLE_CLOG' if hms.get('code') == '0300-1A00' else 'PRINT_FAILED')
                self.emit('task.failed', {'taskId': task_id, 'code': code, 'detail': hms.get('text') or hms.get('code') or ''})
        if self.loop:
            self.loop.call_soon_threadsafe(lambda: asyncio.ensure_future(self.send_telemetry(drv)))

    async def send_telemetry(self, drv: PrinterDriver):
        payload = {'printerId': drv.id, **drv.telemetry()}
        if isinstance(drv, P2SLan):
            payload['reportedAt'] = drv.last_report_at_iso
        await self.send_now('telemetry', payload)

    # ---------- 指令 ----------
    def verify(self, c: dict) -> bool:
        exp = datetime.fromisoformat(c['expiresAt'].replace('Z', '+00:00'))
        if exp < datetime.now(timezone.utc):
            return False
        msg = f"{c['id']}.{c['type']}.{c['expiresAt']}.{hashlib.sha256(c['payloadJson'].encode()).hexdigest()}"
        return hmac.compare_digest(hmac.new(self.sign_key.encode(), msg.encode(), hashlib.sha256).hexdigest(), c.get('sig', ''))

    async def handle_command(self, c: dict):
        if not self.verify(c):
            log.warning('rejected command %s (signature/expiry)', c.get('id'))
            return
        if self.store.x('SELECT 1 FROM done_cmds WHERE id=?', c['id']):
            self.emit('command.ack', {'commandId': c['id'], 'ok': True, 'duplicate': True})
            return
        self.store.x('INSERT INTO done_cmds (id, at) VALUES (?,?)', c['id'], time.time())
        p = json.loads(c['payloadJson'])
        typ = c['type']
        log.info('command %s %s', typ, c['id'])
        if typ == 'config.reload':
            await self.hello(); self.emit('command.ack', {'commandId': c['id'], 'ok': True}); return
        if typ in ('task.prepare', 'model.validate'):
            self.emit('command.ack', {'commandId': c['id'], 'ok': True})
            asyncio.ensure_future(self.run_heavy(typ, p))
            return
        if typ == 'printer.probe':
            try:
                if set(p) != {'testId', 'printerId'} or p.get('testId') != c['id']:
                    raise RuntimeError('P2S_PROTOCOL_ERROR')
                result = await asyncio.to_thread(self.printer_probe, p['printerId'], p['testId'])
            except Exception as e:  # noqa: BLE001
                result = {'network': 'NOT_TESTED', 'tls': 'NOT_TESTED', 'identity': 'NOT_TESTED', 'mqttAuth': 'NOT_TESTED',
                          'subscribe': 'NOT_TESTED', 'telemetry': 'FAIL', 'ftps': 'NOT_TESTED', 'error': self.safe_probe_error(e)}
            self.emit('printer.test_result', {'testId': c['id'], 'printerId': p.get('printerId'), **result})
            return
        try:
            await asyncio.to_thread(self.printer_command, typ, p)
            self.emit('command.ack', {'commandId': c['id'], 'ok': True})
        except Exception as e:  # noqa: BLE001
            log.exception('command failed')
            if typ == 'printer.start':
                self.store.x('DELETE FROM jobs WHERE printer_id=?', p.get('printerId'))
            self.emit('command.ack', {'commandId': c['id'], 'ok': False, 'error': str(e)[:300]})

    def printer_command(self, typ: str, p: dict):
        drv = self.printers.get(p['printerId'])
        if not drv:
            raise RuntimeError('网关上没有这台打印机')
        if typ == 'printer.light':
            mode = p.get('value')
            if mode not in ('on', 'off') or set(p) != {'printerId', 'value'}:
                raise RuntimeError('灯光指令参数不受支持')
            if not drv.t.online or time.monotonic() - getattr(drv, 'last_report_at', 0.0) > 20:
                raise RuntimeError('打印机遥测离线或已过期')
            if drv.t.gcodeState not in ('IDLE', 'FINISH') or self.store.x('SELECT 1 FROM jobs WHERE printer_id=?', drv.id):
                raise RuntimeError('打印机正在执行任务，已拒绝灯光指令')
            light = getattr(drv, 'light', None)
            if not callable(light):
                raise RuntimeError('当前打印机驱动不支持灯光控制')
            light(mode)
        elif typ == 'printer.start':
            sliced = p['artifactKey'].endswith('.gcode.3mf')
            local = self.fetch(p['artifactKey'])
            if p.get('artifactSha256') and hashlib.sha256(local.read_bytes()).hexdigest() != p['artifactSha256']:
                raise RuntimeError('打印文件校验不对')
            remote = f"{p['taskNo']}{'.gcode.3mf' if sliced else '.3mf'}"
            drv.upload(str(local), remote)
            mapping = [p['amsMapping'].get('handle'), p['amsMapping'].get('base')]
            self.store.x('INSERT OR REPLACE INTO jobs (printer_id, task_id, task_no, phase) VALUES (?,?,?,?)', drv.id, p['taskId'], p['taskNo'], 'starting')
            drv.start(remote, p['taskNo'], mapping, sliced)
        elif typ == 'printer.pause':
            drv.pause()
        elif typ == 'printer.resume':
            drv.resume()
        elif typ == 'printer.stop':
            self.store.x('UPDATE jobs SET stop_code=? WHERE printer_id=?', p.get('code') or 'STOPPED_BY_ADMIN', drv.id)
            drv.stop()
        else:
            raise RuntimeError(f'不认识的指令 {typ}')

    @staticmethod
    def safe_probe_error(error: Exception) -> str:
        code = str(error).split(':', 1)[0].strip()
        allowed = {'P2S_TARGET_NOT_ALLOWLISTED', 'P2S_TARGET_INVALID', 'P2S_TLS_UNTRUSTED', 'P2S_SERIAL_MISMATCH',
                   'P2S_AUTH_FAILED', 'P2S_SUBSCRIBE_FAILED', 'P2S_TELEMETRY_TIMEOUT', 'P2S_FTPS_AUTH_FAILED',
                   'P2S_NETWORK_UNREACHABLE', 'P2S_MQTT_DISCONNECTED'}
        return code if code in allowed else 'P2S_PROTOCOL_ERROR'

    def printer_probe(self, printer_id: str, test_id: str) -> dict:
        drv = self.printers.get(printer_id)
        if not isinstance(drv, P2SLan):
            raise RuntimeError('P2S_PROTOCOL_ERROR')
        result = drv.probe(test_id)
        result['error'] = result.get('error') or None
        return result

    async def run_heavy(self, typ: str, p: dict):
        async with self.pool:
            await asyncio.to_thread(self._heavy, typ, p)

    def _heavy(self, typ: str, p: dict):
        if typ == 'model.validate':
            try:
                stl, info = validate_model(self.fetch(p['sourceKey']))
                key = f"{p['uploadPrefix']}handle.stl"
                self.put(key, stl, 'model/stl')
                self.emit('model.validated', {'modelId': p['modelId'], 'ok': True, 'handleStlKey': key, **info})
            except PrepareError as e:
                self.emit('model.validated', {'modelId': p['modelId'], 'ok': False, 'error': e.detail})
            except Exception as e:  # noqa: BLE001
                log.exception('validate failed')
                self.emit('model.validated', {'modelId': p['modelId'], 'ok': False, 'error': f'检查失败：{e}'[:300]})
            return
        try:
            built = build_task(p, self.fetch, self.cfg)
            keys = {}
            for name, (data, ct) in built.files.items():
                key = p['uploadPrefix'] + name
                keys[name] = (key, self.put(key, data, ct))
            art = keys.get('print.gcode.3mf') or keys.get('print.3mf')
            self.emit('task.prepared', {'taskId': p['taskId'], 'artifactKey': art[0], 'artifactSha256': art[1],
                                        'proofKey': keys.get('proof.png', (None,))[0], 'baseStlKey': keys.get('base.stl', (None,))[0],
                                        'grams': built.grams, 'seconds': built.seconds, 'sliced': built.sliced})
        except PrepareError as e:
            self.emit('task.prepare_failed', {'taskId': p['taskId'], 'code': e.code, 'detail': e.detail})
        except Exception as e:  # noqa: BLE001
            log.exception('prepare failed')
            self.emit('task.prepare_failed', {'taskId': p['taskId'], 'code': 'PREPARE_FAILED', 'detail': str(e)[:300]})

    # ---------- 连接 ----------
    async def hello(self):
        await self.send_now('hello', {'version': __version__, 'printers': {pid: d.t.online for pid, d in self.printers.items()},
                                      'outbox': len(self.store.x('SELECT id FROM outbox'))})

    async def telemetry_loop(self):
        while True:
            await asyncio.sleep(5)
            for d in list(self.printers.values()):
                await self.send_telemetry(d)
            await self.send_now('heartbeat', {})

    async def run(self):
        self.loop = asyncio.get_running_loop()
        asyncio.ensure_future(self.telemetry_loop())
        url = self.cfg.api.replace('http', 'ws', 1) + '/gateway/connect'
        backoff = 1
        while True:
            try:
                async with websockets.connect(url, additional_headers={'authorization': f'Bearer {self.cfg.token}'}, ping_interval=20, max_size=8 * 1024 * 1024) as ws:
                    self.ws, backoff = ws, 1
                    log.info('connected to %s', url)
                    await self.hello()
                    await self.flush()
                    async for raw in ws:
                        m = json.loads(raw)
                        k = m.get('kind')
                        if k == 'hello.ok':
                            self.configure(m['payload'])
                            for d in self.printers.values():
                                await self.send_telemetry(d)
                        elif k == 'command':
                            asyncio.ensure_future(self.handle_command(m))
                        elif k == 'ack':
                            self.store.x('DELETE FROM outbox WHERE id=?', m['id'])
                        elif k == 'nack':
                            log.warning('server nack %s: %s', m.get('id'), m.get('error'))
            except Exception as e:  # noqa: BLE001
                log.warning('link down: %s', e)
            self.ws = None
            await asyncio.sleep(backoff)
            backoff = min(30, backoff * 2)
