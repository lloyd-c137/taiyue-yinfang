import ssl

import pytest

from taiyue_gateway.printers.p2s_lan import P2SLan, _is_allowed_address, _trusted_context, _verify_serial


SERIAL = '22E8BJ680702271'


def test_p2s_context_keeps_ca_validation_enabled():
    context = _trusted_context()
    assert context.verify_mode == ssl.CERT_REQUIRED
    assert context.check_hostname is False  # P2S serial identity is checked after CA validation.


@pytest.mark.parametrize('cert', [
    {'subject': ((('commonName', SERIAL),),)},
    {'subjectAltName': (('DNS', SERIAL),)},
])
def test_p2s_certificate_identity_accepts_exact_serial(cert):
    _verify_serial(cert, SERIAL)


def test_p2s_certificate_identity_rejects_mismatch():
    with pytest.raises(ssl.SSLCertVerificationError, match='P2S_SERIAL_MISMATCH'):
        _verify_serial({'subject': ((('commonName', 'OTHER-SERIAL'),),)}, SERIAL)


def test_public_printer_address_requires_exact_allowlist(monkeypatch):
    monkeypatch.delenv('TAIYUE_P2S_ALLOWED_IPS', raising=False)
    assert not _is_allowed_address('172.10.19.69')
    monkeypatch.setenv('TAIYUE_P2S_ALLOWED_IPS', '172.10.19.69')
    assert _is_allowed_address('172.10.19.69')
    assert not _is_allowed_address('172.10.19.70')
    assert _is_allowed_address('192.168.1.10')


def test_disconnected_probe_does_not_reuse_stale_diagnostics(monkeypatch):
    monkeypatch.setenv('TAIYUE_P2S_ALLOWED_IPS', '172.10.19.69')
    monkeypatch.setattr('taiyue_gateway.printers.p2s_lan.tcp_reachable', lambda ip, port: True)
    driver = object.__new__(P2SLan)
    driver.ip = '172.10.19.69'
    driver.client = None
    driver._diag = {'network': 'PASS', 'tls': 'PASS', 'identity': 'PASS', 'mqttAuth': 'PASS', 'subscribe': 'PASS'}
    result = driver.probe('probe-id')
    assert result['network'] == 'PASS'
    assert result['error'] == 'P2S_MQTT_DISCONNECTED'
    assert all(result[key] == 'NOT_TESTED' for key in ('tls', 'identity', 'mqttAuth', 'subscribe', 'telemetry', 'ftps'))
