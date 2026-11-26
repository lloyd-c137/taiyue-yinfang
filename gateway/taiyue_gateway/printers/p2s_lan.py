"""Bambu Lab P2S LAN driver. TLS trust and serial identity are both required."""
from __future__ import annotations
import ftplib
import hashlib
import ipaddress
import json
import socket
import ssl
import threading
import time
from pathlib import Path

import paho.mqtt.client as mqtt

from .base import PrinterDriver

SEVERITY = {1: 'fatal', 2: 'serious', 3: 'common', 4: 'info'}
CA_FILE = Path(__file__).with_name('printer.cer')


def _verify_serial(cert: dict, serial: str):
    names = [value for kind, value in cert.get('subjectAltName', ()) if kind == 'DNS']
    common_names = [value for group in cert.get('subject', ()) for key, value in group if key == 'commonName']
    if serial not in names and serial not in common_names:
        raise ssl.SSLCertVerificationError('P2S_SERIAL_MISMATCH')


def _trusted_context():
    # The printer presents its serial as CN rather than the LAN IP. Paho's
    # SNI is set to that serial and identity is checked explicitly after the
    # CA-verified handshake; certificate-chain validation remains enabled.
    ctx = ssl.create_default_context(cafile=str(CA_FILE))
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_REQUIRED
    return ctx


class SerialSniClient(mqtt.Client):
    """Paho transport override: keep the TCP host as IP, set TLS SNI to SN."""
    def __init__(self, *args, serial: str, **kwargs):
        self._p2s_serial = serial
        self._p2s_tls_error = None
        super().__init__(*args, **kwargs)

    def _ssl_wrap_socket(self, tcp_sock):
        if self._ssl_context is None:
            raise ssl.SSLError('P2S_TLS_UNTRUSTED')
        try:
            sock = self._ssl_context.wrap_socket(tcp_sock, server_hostname=self._p2s_serial, do_handshake_on_connect=False)
            sock.settimeout(self._connect_timeout)
            sock.do_handshake()
            try:
                _verify_serial(sock.getpeercert(), self._p2s_serial)
            except ssl.SSLCertVerificationError:
                self._p2s_tls_error = 'P2S_SERIAL_MISMATCH'
                sock.close()
                raise
            return sock
        except ssl.SSLError as e:
            if not self._p2s_tls_error:
                self._p2s_tls_error = 'P2S_TLS_UNTRUSTED'
            raise e


class ImplicitFTPS(ftplib.FTP_TLS):
    """ftplib 只支持显式 TLS；P2S 使用隐式 TLS（990）。"""
    def __init__(self, *a, serial, fingerprint_check=None, **kw):
        super().__init__(*a, **kw)
        self._sock = None
        self._check = fingerprint_check
        self._serial = serial

    @property
    def sock(self):
        return self._sock

    @sock.setter
    def sock(self, value):
        if value is not None and not isinstance(value, ssl.SSLSocket):
            value = self.context.wrap_socket(value, server_hostname=self._serial)
            _verify_serial(value.getpeercert(), self._serial)
            if self._check:
                self._check(value.getpeercert(binary_form=True))
        self._sock = value

    def ntransfercmd(self, cmd, rest=None):
        conn, size = ftplib.FTP.ntransfercmd(self, cmd, rest)
        if self._prot_p:
            conn = self.context.wrap_socket(conn, server_hostname=self._serial, session=self.sock.session)
            _verify_serial(conn.getpeercert(), self._serial)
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
        self.last_report_at_iso = None
        self._diag = {'network': 'NOT_TESTED', 'tls': 'NOT_TESTED', 'identity': 'NOT_TESTED', 'mqttAuth': 'NOT_TESTED', 'subscribe': 'NOT_TESTED'}
        self._diag_error = None
        self._fingerprint = None

    def telemetry(self) -> dict:
        data = super().telemetry()
        data['connectionDiagnostics'] = {
            'network': self._diag.get('network', 'NOT_TESTED'),
            'tls': self._diag.get('tls', 'NOT_TESTED'),
            'identity': self._diag.get('identity', 'NOT_TESTED'),
            'mqttAuth': self._diag.get('mqttAuth', 'NOT_TESTED'),
            'subscribe': self._diag.get('subscribe', 'NOT_TESTED'),
        }
        return data

    # ---- 证书指纹固定 ----
    def _check_fp(self, der: bytes):
        fp = hashlib.sha256(der).hexdigest()
        f = self.pin_store / f'{self.serial}.fp'
        if not f.exists():
            f.write_text(fp)
        elif f.read_text().strip() != fp:
            raise ssl.SSLError(f'打印机 {self.name} 的证书指纹变了，已拒绝连接（如更换过主板，请删除 {f} 后重试）')

    def _ctx(self):
        return _trusted_context()

    def connect(self):
        if not _is_allowed_address(self.ip):
            self._diag_error = 'P2S_TARGET_NOT_ALLOWLISTED'
            raise RuntimeError('P2S_TARGET_NOT_ALLOWLISTED')
        c = SerialSniClient(mqtt.CallbackAPIVersion.VERSION2, client_id=f'taiyue-{self.serial}-{int(time.time())}', serial=self.serial)
        c.username_pw_set('bblp', self.code)
        c.tls_set_context(self._ctx())
        c.on_connect = self._on_connect
        c.on_subscribe = self._on_subscribe
        c.on_connect_fail = self._on_connect_fail
        c.on_disconnect = self._on_disconnect
        c.on_message = self._on_message
        c.reconnect_delay_set(2, 30)
        self.client = c
        c.connect_async(self.ip, 8883, keepalive=30)
        c.loop_start()

    def _set_online(self, v: bool):
        self.t.online = v
        self.on_change(self)

    def _on_connect_fail(self, client, userdata):
        tls_error = getattr(client, '_p2s_tls_error', None)
        self._diag['network'] = 'PASS' if tls_error else 'FAIL'
        if tls_error:
            self._diag['tls'] = 'PASS' if tls_error == 'P2S_SERIAL_MISMATCH' else 'FAIL'
            self._diag['identity'] = 'FAIL' if tls_error == 'P2S_SERIAL_MISMATCH' else 'NOT_TESTED'
        self._diag_error = tls_error or 'P2S_NETWORK_UNREACHABLE'
        self._set_online(False)

    def _on_disconnect(self, client, userdata, flags, reason_code, properties=None):
        self._set_online(False)
        if str(reason_code) not in ('0', 'Success'):
            self._diag_error = 'P2S_DISCONNECTED'

    def _on_connect(self, client, userdata, flags, rc, props=None):
        if rc != 0:
            self._diag['network'] = 'PASS'
            self._diag['tls'] = 'PASS'
            self._diag['identity'] = 'PASS'
            self._diag['mqttAuth'] = 'FAIL'
            self._diag_error = 'P2S_AUTH_FAILED'
            self._set_online(False); return
        try:
            self._check_fp(client.socket().getpeercert(binary_form=True))
        except ssl.SSLError:
            self._diag_error = 'P2S_TLS_UNTRUSTED'
            client.disconnect(); self._set_online(False); return
        self._diag.update(network='PASS', tls='PASS', identity='PASS', mqttAuth='PASS', subscribe='PENDING')
        self._fingerprint = hashlib.sha256(client.socket().getpeercert(binary_form=True)).hexdigest().upper()
        result, mid = client.subscribe(f'device/{self.serial}/report')
        if result != mqtt.MQTT_ERR_SUCCESS:
            self._diag['subscribe'] = 'FAIL'
            self._diag_error = 'P2S_SUBSCRIBE_FAILED'
            self._set_online(False)

    def _on_subscribe(self, client, userdata, mid, reason_code_list, properties=None):
        if any(getattr(code, 'is_failure', False) for code in reason_code_list or []):
            self._diag['subscribe'] = 'FAIL'
            self._diag_error = 'P2S_SUBSCRIBE_FAILED'
            self._set_online(False)
            return
        self._diag['subscribe'] = 'PASS'
        try:
            self._publish({'pushing': {'sequence_id': self._seq(), 'command': 'pushall'}})
        except Exception:
            self._diag_error = 'P2S_SUBSCRIBE_FAILED'
            self._set_online(False)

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
        self._diag['telemetry'] = 'PASS'
        self.last_report_at = time.monotonic()
        self.last_report_at_iso = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
        self.on_change(self)

    def upload(self, local_path, remote_name):
        ftp = ImplicitFTPS(context=self._ctx(), serial=self.serial, fingerprint_check=self._check_fp)
        ftp.connect(self.ip, 990, timeout=30)
        ftp.login('bblp', self.code)
        ftp.prot_p()
        with open(local_path, 'rb') as f:
            ftp.storbinary(f'STOR {remote_name}', f)
        size = ftp.size(remote_name)
        ftp.quit()
        if size != Path(local_path).stat().st_size:
            raise RuntimeError('上传到打印机的文件大小不对')

    def probe(self, test_id: str, timeout: float = 12.0) -> dict:
        """Fresh read-only probe over the already-established MQTT session + FTPS login."""
        started = time.monotonic()
        result = {key: 'NOT_TESTED' for key in ('network', 'tls', 'identity', 'mqttAuth', 'subscribe', 'telemetry', 'ftps')}
        result.update(fingerprint=None, firmware=None, mqttSession='NOT_CONNECTED')
        try:
            ipaddress.ip_address(self.ip)
            if not _is_allowed_address(self.ip):
                raise RuntimeError('P2S_TARGET_NOT_ALLOWLISTED')
        except ValueError:
            result.update(error='P2S_TARGET_INVALID')
            return result
        except RuntimeError as e:
            result.update(error=str(e))
            return result

        connected = bool(self.client and self.client.is_connected() and self._diag.get('subscribe') == 'PASS')
        if not connected:
            result['network'] = 'PASS' if tcp_reachable(self.ip, 8883) else 'FAIL'
            result['error'] = 'P2S_MQTT_DISCONNECTED' if result['network'] == 'PASS' else 'P2S_NETWORK_UNREACHABLE'
            return result

        result.update({key: self._diag.get(key, 'NOT_TESTED') for key in ('network', 'tls', 'identity', 'mqttAuth', 'subscribe')})
        result.update(fingerprint=self._fingerprint, firmware=self.t.firmware, mqttSession='REUSED_LIVE_SESSION')
        before = self.last_report_at
        try:
            self._publish({'pushing': {'sequence_id': self._seq(), 'command': 'pushall'}})
        except Exception:
            result.update(telemetry='FAIL', ftps='NOT_TESTED', error='P2S_SUBSCRIBE_FAILED')
            return result
        while time.monotonic() - started < timeout and self.last_report_at <= before:
            time.sleep(0.1)
        result['telemetry'] = 'PASS' if self.last_report_at > before else 'FAIL'
        result['ftps'] = self._probe_ftps()
        result.update(fingerprint=self._fingerprint, firmware=self.t.firmware)
        result['error'] = None if result['telemetry'] == result['ftps'] == 'PASS' else self._diag_error or ('P2S_TELEMETRY_TIMEOUT' if result['telemetry'] != 'PASS' else 'P2S_FTPS_AUTH_FAILED')
        return result

    def _probe_ftps(self) -> str:
        ftp = ImplicitFTPS(context=self._ctx(), serial=self.serial, fingerprint_check=self._check_fp, timeout=5)
        try:
            ftp.connect(self.ip, 990, timeout=5)
            ftp.login('bblp', self.code)
            ftp.prot_p()
            ftp.pwd()  # authenticated, read-only command; no file/list transfer
            return 'PASS'
        except ssl.SSLCertVerificationError as e:
            self._diag_error = 'P2S_TLS_UNTRUSTED' if 'P2S_SERIAL_MISMATCH' not in str(e) else 'P2S_SERIAL_MISMATCH'
            return 'FAIL'
        except ssl.SSLError:
            self._diag_error = 'P2S_TLS_UNTRUSTED'
            return 'FAIL'
        except ftplib.error_perm:
            self._diag_error = 'P2S_FTPS_AUTH_FAILED'
            return 'FAIL'
        except (OSError, TimeoutError):
            self._diag_error = 'P2S_NETWORK_UNREACHABLE'
            return 'FAIL'
        except Exception:
            self._diag_error = 'P2S_FTPS_AUTH_FAILED'
            return 'FAIL'
        finally:
            try: ftp.close()
            except Exception: pass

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


def _is_allowed_address(ip: str) -> bool:
    address = ipaddress.ip_address(ip)
    rfc1918 = (ipaddress.ip_network('10.0.0.0/8'), ipaddress.ip_network('172.16.0.0/12'), ipaddress.ip_network('192.168.0.0/16'))
    if address.version == 4 and any(address in network for network in rfc1918):
        return True
    allowed = {x.strip() for x in __import__('os').environ.get('TAIYUE_P2S_ALLOWED_IPS', '').split(',') if x.strip()}
    return ip in allowed
