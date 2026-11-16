"""Bambu Lab P2S 局域网驱动（LAN Only + Developer Mode）。

通道：MQTT over TLS 8883（用户 bblp / 访问码），FTPS 隐式 TLS 990。
报告：device/<序列号>/report；指令：device/<序列号>/request。

⚠ 指令字段以选定固件版本实机抓包验证为准（docs/10 §6），本驱动尚未在实机上验收。
证书：打印机为自签名证书，首次连接记录指纹（TOFU），之后指纹变化即拒绝连接。
"""
from __future__ import annotations
import ftplib
import hashlib
import json
import socket
import ssl
import threading
import time
from pathlib import Path

import paho.mqtt.client as mqtt

from .base import PrinterDriver

SEVERITY = {1: 'fatal', 2: 'serious', 3: 'common', 4: 'info'}


class ImplicitFTPS(ftplib.FTP_TLS):
    """ftplib 只支持显式 TLS；P2S 使用隐式 TLS（990）。"""
    def __init__(self, *a, fingerprint_check=None, **kw):
        super().__init__(*a, **kw)
        self._sock = None
        self._check = fingerprint_check

    @property
    def sock(self):
        return self._sock

    @sock.setter
    def sock(self, value):
        if value is not None and not isinstance(value, ssl.SSLSocket):
            value = self.context.wrap_socket(value)
            if self._check:
                self._check(value.getpeercert(binary_form=True))
        self._sock = value

    def ntransfercmd(self, cmd, rest=None):
        conn, size = ftplib.FTP.ntransfercmd(self, cmd, rest)
        if self._prot_p:
            conn = self.context.wrap_socket(conn, server_hostname=self.host, session=self.sock.session)
        return conn, size


class P2SLan(PrinterDriver):
    def __init__(self, cfg, on_change, pin_store: Path):
        super().__init__(cfg, on_change)
        self.ip, self.code = cfg['lanIp'], cfg.get('accessCode') or ''
        self.pin_store = pin_store
        self.client: mqtt.Client | None = None
        self.seq = 0
        self._lock = threading.Lock()
        self.last_report_at = 0.0

    # ---- 证书指纹固定 ----
    def _check_fp(self, der: bytes):
        fp = hashlib.sha256(der).hexdigest()
        f = self.pin_store / f'{self.serial}.fp'
        if not f.exists():
            f.write_text(fp)
        elif f.read_text().strip() != fp:
            raise ssl.SSLError(f'打印机 {self.name} 的证书指纹变了，已拒绝连接（如更换过主板，请删除 {f} 后重试）')

    def _ctx(self):
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE   # 自签名；以指纹固定代替 CA 校验
        return ctx

    def connect(self):
        c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f'taiyue-{self.serial}-{int(time.time())}')
        c.username_pw_set('bblp', self.code)
        c.tls_set_context(self._ctx())
        c.on_connect = self._on_connect
        c.on_disconnect = lambda *a, **k: self._set_online(False)
        c.on_message = self._on_message
        c.reconnect_delay_set(2, 30)
        self.client = c
        c.connect_async(self.ip, 8883, keepalive=30)
        c.loop_start()

    def _set_online(self, v: bool):
        self.t.online = v
        self.on_change(self)

    def _on_connect(self, client, userdata, flags, rc, props=None):
        if rc != 0:
            self._set_online(False); return
        try:
            self._check_fp(client.socket().getpeercert(binary_form=True))
        except ssl.SSLError:
            client.disconnect(); self._set_online(False); return
        client.subscribe(f'device/{self.serial}/report')
        self._publish({'pushing': {'sequence_id': self._seq(), 'command': 'pushall'}})
        self._set_online(True)

    def _seq(self):
        self.seq += 1
        return str(self.seq)

    def _publish(self, payload: dict):
        if not self.client:
            raise RuntimeError('打印机未连接')
        r = self.client.publish(f'device/{self.serial}/request', json.dumps(payload), qos=1)
        r.wait_for_publish(10)

    def _on_message(self, client, userdata, msg):
        try:
            data = json.loads(msg.payload)
        except ValueError:
            return
        p = data.get('print')
        if not isinstance(p, dict):
            return
        lights = p.get('lights_report')
        if isinstance(lights, list):
            for light in lights:
                if isinstance(light, dict) and light.get('node') == 'chamber_light':
                    mode = str(light.get('mode', '')).lower()
                    if mode in ('on', 'off'):
                        self.t.chamberLight = mode
                    break
        t = self.t
        if 'gcode_state' in p: t.gcodeState = str(p['gcode_state']).upper()
        if 'mc_percent' in p: t.progress = int(p['mc_percent'])
        if 'mc_remaining_time' in p: t.remainingMin = int(p['mc_remaining_time'])
        if 'layer_num' in p: t.layer = int(p['layer_num'])
        if 'total_layer_num' in p: t.totalLayers = int(p['total_layer_num'])
        if 'nozzle_temper' in p: t.nozzle = float(p['nozzle_temper'])
        if 'bed_temper' in p: t.bed = float(p['bed_temper'])
        if 'subtask_name' in p: t.jobName = p['subtask_name']
        if 'hms' in p:
            t.hms = [{'code': f"{(h.get('attr', 0) >> 16):04X}-{(h.get('attr', 0) & 0xFFFF):04X}", 'severity': SEVERITY.get((h.get('code', 0) >> 16) & 0xF, 'common')} for h in p['hms']]
        ams = p.get('ams', {}).get('ams') if isinstance(p.get('ams'), dict) else None
        if ams:
            trays = []
            for unit in ams:
                for tray in unit.get('tray', []):
                    if tray.get('tray_color'):
                        slot = int(unit.get('id', 0)) * 4 + int(tray.get('id', 0))
                        trays.append({'slot': slot, 'hex': '#' + tray['tray_color'][:6], 'material': str(tray.get('tray_type', '')).upper(), 'remain': tray.get('remain', -1)})
            t.ams = trays
        t.online = True
        self.last_report_at = time.monotonic()
        self.on_change(self)

    def upload(self, local_path, remote_name):
        ftp = ImplicitFTPS(context=self._ctx(), fingerprint_check=self._check_fp)
        ftp.connect(self.ip, 990, timeout=30)
        ftp.login('bblp', self.code)
        ftp.prot_p()
        with open(local_path, 'rb') as f:
            ftp.storbinary(f'STOR {remote_name}', f)
        size = ftp.size(remote_name)
        ftp.quit()
        if size != Path(local_path).stat().st_size:
            raise RuntimeError('上传到打印机的文件大小不对')

    def start(self, remote_name, job_name, ams_mapping, sliced):
        if not sliced:
            raise RuntimeError('网关没有配置切片器，真机只能打印已切片的 .gcode.3mf')
        md5 = ''
        self._publish({'print': {
            'sequence_id': self._seq(), 'command': 'project_file', 'param': 'Metadata/plate_1.gcode',
            'url': f'ftp://{remote_name}', 'subtask_name': job_name, 'md5': md5,
            'use_ams': True, 'ams_mapping': [s for s in ams_mapping if s is not None],
            'timelapse': False, 'bed_leveling': True, 'flow_cali': False, 'vibration_cali': False, 'layer_inspect': False,
            'profile_id': '0', 'project_id': '0', 'subtask_id': '0', 'task_id': '0',
        }})

    def _cmd(self, name):
        self._publish({'print': {'sequence_id': self._seq(), 'command': name, 'param': ''}})

    def light(self, mode: str):
        if mode not in ('on', 'off'):
            raise ValueError('invalid chamber light mode')
        self._publish({'system': {'sequence_id': self._seq(), 'command': 'ledctrl', 'led_node': 'chamber_light', 'led_mode': mode}})

    def pause(self): self._cmd('pause')
    def resume(self): self._cmd('resume')
    def stop(self): self._cmd('stop')

    def close(self):
        if self.client:
            self.client.loop_stop(); self.client.disconnect()


def tcp_reachable(ip: str, port: int, timeout=3) -> bool:
    try:
        with socket.create_connection((ip, port), timeout=timeout):
            return True
    except OSError:
        return False
