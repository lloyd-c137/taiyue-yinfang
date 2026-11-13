"""模拟 P2S：用于开发、CI 与预发环境演示。行为与真机状态机一致：PREPARE → RUNNING → FINISH。"""
from __future__ import annotations
import os
import threading
import time

from .base import PrinterDriver

DEFAULT_AMS = [
    [('#D23B32', 'PLA'), ('#F29A1F', 'PLA'), ('#2A2A2A', 'PLA'), ('#F4EEDF', 'PLA')],
    [('#3E9F2B', 'PLA'), ('#1A8FD6', 'PLA'), ('#2A2A2A', 'PLA'), ('#F4EEDF', 'PLA')],
]


class SimulatedP2S(PrinterDriver):
    def __init__(self, cfg, on_change, index: int = 0, speed: float | None = None, job_seconds: int | None = None):
        super().__init__(cfg, on_change)
        self.speed = speed or float(os.environ.get('TAIYUE_SIM_SPEED', '60'))
        self.job_seconds = job_seconds or int(os.environ.get('TAIYUE_SIM_JOB_SECONDS', '1800'))
        ams = DEFAULT_AMS[index % len(DEFAULT_AMS)]
        self.t.ams = [{'slot': i, 'hex': h, 'material': m, 'remain': 80} for i, (h, m) in enumerate(ams)]
        self.t.nozzle, self.t.bed, self.t.firmware = 26.0, 25.0, 'SIM-01.00'
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._files: set[str] = set()
        self._job: dict | None = None
        self._th: threading.Thread | None = None
        self.fail_at: int | None = int(os.environ['TAIYUE_SIM_FAIL_AT']) if os.environ.get('TAIYUE_SIM_FAIL_AT') else None

    def connect(self):
        self.t.online = True
        self._th = threading.Thread(target=self._loop, daemon=True, name=f'sim-{self.id}')
        self._th.start()
        self.on_change(self)

    def close(self):
        self._stop.set()

    def upload(self, local_path, remote_name):
        time.sleep(0.2)
        self._files.add(remote_name)

    def start(self, remote_name, job_name, ams_mapping, sliced):
        with self._lock:
            if self.t.gcodeState in ('RUNNING', 'PREPARE', 'PAUSE'):
                raise RuntimeError('打印机正在忙')
            if remote_name not in self._files:
                raise RuntimeError('打印机上没有这个文件')
            for slot in ams_mapping:
                if slot is not None and not any(a['slot'] == slot for a in self.t.ams):
                    raise RuntimeError(f'没有料槽 {slot}')
            self._job = {'name': job_name, 't0': time.time(), 'elapsed': 0.0}
            self.t.gcodeState, self.t.jobName, self.t.progress = 'PREPARE', job_name, 0
            self.t.totalLayers, self.t.layer = 134, 0
        self.on_change(self)

    def pause(self):
        with self._lock:
            if self.t.gcodeState == 'RUNNING':
                self.t.gcodeState = 'PAUSE'
        self.on_change(self)

    def resume(self):
        with self._lock:
            if self.t.gcodeState == 'PAUSE':
                self.t.gcodeState = 'RUNNING'
        self.on_change(self)

    def stop(self):
        with self._lock:
            if self.t.gcodeState in ('RUNNING', 'PAUSE', 'PREPARE'):
                self.t.gcodeState = 'FAILED'
                self._job = None
        self.on_change(self)

    def _loop(self):
        last = time.time()
        while not self._stop.wait(0.5):
            now = time.time(); dt = now - last; last = now
            changed = False
            with self._lock:
                j = self._job
                st = self.t.gcodeState
                if j and st == 'PREPARE' and now - j['t0'] > 2:
                    self.t.gcodeState, changed = 'RUNNING', True
                    self.t.nozzle, self.t.bed = 220.0, 55.0
                elif j and st == 'RUNNING':
                    j['elapsed'] += dt * self.speed
                    pct = min(100, int(j['elapsed'] / self.job_seconds * 100))
                    if self.fail_at is not None and pct >= self.fail_at:
                        self.t.gcodeState, self._job, changed = 'FAILED', None, True
                        self.t.hms = [{'code': '0300-1A00', 'severity': 'serious', 'text': '喷头堵了'}]
                    elif pct >= 100:
                        self.t.gcodeState, self.t.progress, self.t.remainingMin, self._job, changed = 'FINISH', 100, 0, None, True
                        self.t.nozzle, self.t.bed = 40.0, 35.0
                    elif pct != self.t.progress:
                        self.t.progress = pct
                        self.t.layer = int(134 * pct / 100)
                        self.t.remainingMin = max(0, int((self.job_seconds - j['elapsed']) / 60))
                        changed = True
            if changed:
                self.on_change(self)
