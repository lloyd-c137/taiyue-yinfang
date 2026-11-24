#!/usr/bin/env python3
"""Real Worker + isolated D1 integration for enrollment, package, attendance, and credit idempotency."""
import argparse
import concurrent.futures
import http.cookies
import json
import secrets
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone


parser = argparse.ArgumentParser()
parser.add_argument('--base-url', required=True)
BASE = parser.parse_args().base_url.rstrip('/')
suffix = secrets.token_hex(4)


def call(method, path, body=None, token=None, extra=None):
    headers = {'content-type': 'application/json', 'x-requested-with': 'taiyue'}
    if token:
        headers['cookie'] = '__Host-ty_sid=' + token
    if extra:
        headers.update(extra)
    request = urllib.request.Request(BASE + path, data=None if body is None else json.dumps(body).encode(), headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            raw = response.read()
            data = json.loads(raw) if raw else None
            cookie = http.cookies.SimpleCookie()
            cookie.load(response.headers.get('set-cookie') or '')
            token_out = cookie['__Host-ty_sid'].value if '__Host-ty_sid' in cookie else None
            return response.status, data, token_out, dict(response.headers)
    except urllib.error.HTTPError as error:
        raw = error.read()
        return error.code, json.loads(raw) if raw else None, None, dict(error.headers)


def ok(method, path, body=None, token=None, extra=None):
    status, data, token_out, _ = call(method, path, body, token, extra)
    if status >= 400:
        raise AssertionError(f'{method} {path}: HTTP {status}: {data}')
    return data, token_out


def check(value, label):
    if not value:
        raise AssertionError(label)
    print('PASS', label)


now = datetime.now(timezone.utc)
setup, _ = ok('POST', '/auth/setup', {
    'token': 'v2-integration-setup-token', 'login': 'v2-admin',
    'displayName': '集成管理员', 'password': 'Local-Only-Admin-2026',
})
admin_data, admin = ok('POST', '/auth/login', {'login': 'v2-admin', 'password': 'Local-Only-Admin-2026'})
check(bool(setup.get('id') and admin_data['role'] == 'ADMIN' and admin), 'isolated D1 admin setup and password login')

klass, _ = ok('POST', '/admin/classes', {'name': '课时集成班'}, admin)
teacher, _ = ok('POST', '/admin/accounts', {
    'login': f'teacher-{suffix}', 'displayName': '集成老师', 'role': 'TEACHER', 'classIds': [],
}, admin)
student, _ = ok('POST', '/admin/accounts', {
    'login': f'student-{suffix}', 'displayName': '集成学生', 'role': 'STUDENT', 'classIds': [klass['id']],
}, admin)
ok('PATCH', f"/admin/accounts/{teacher['id']}", {'classIds': [klass['id']]}, admin)
check(bool(teacher.get('id') and student.get('id')), 'create teacher, student, and historical class relationships')

enrollment, _ = ok('POST', '/admin/courses/enrollments', {
    'studentId': student['id'], 'courseType': '书法基础', 'enrolledAt': (now - timedelta(days=20)).isoformat(),
}, admin)
package_body = {
    'studentId': student['id'], 'enrollmentId': enrollment['id'], 'name': '集成课包',
    'purchasedCredits': 2, 'giftedCredits': 1, 'paidAmountCents': 12000,
    'purchasedAt': (now - timedelta(days=1)).isoformat(), 'validFrom': (now - timedelta(days=1)).isoformat(),
    'expiresAt': None,
}
idem = {'idempotency-key': f'package-flow-{suffix}'}
status, package, _, _ = call('POST', '/admin/courses/packages', package_body, admin, idem)
check(status == 201, 'record package purchase and gift')
retry_status, retry_body, _, retry_headers = call('POST', '/admin/courses/packages', package_body, admin, idem)
check(retry_status == 201 and retry_body['id'] == package['id'] and retry_headers.get('x-idempotent-replay') == '1', 'identical package retry replays original response')
changed_status, changed, _, _ = call('POST', '/admin/courses/packages', {**package_body, 'name': '内容已变化'}, admin, idem)
check(changed_status == 409 and changed['code'] == 'IDEMPOTENCY_CONFLICT', 'same key with changed package content is rejected')

session, _ = ok('POST', '/admin/sessions', {
    'classId': klass['id'], 'startsAt': (now - timedelta(hours=2)).isoformat(),
    'endsAt': (now - timedelta(hours=1)).isoformat(), 'source': 'EXTRA',
}, admin)
teacher_data, teacher_token = ok('POST', '/auth/login', {'login': teacher['login'], 'password': teacher['tempPassword']})
check(teacher_data['mustChangePassword'] is True, 'teacher first login requires a password change')
ok('POST', '/auth/password', {
    'oldPassword': teacher['tempPassword'], 'newPassword': f'Local-Teacher-{suffix}-2026',
}, teacher_token)
me, _ = ok('GET', '/auth/me', token=teacher_token)
check(me['user']['mustChangePassword'] is False, 'teacher password change completes in the active session')
attendance, _ = ok('POST', f"/teacher/sessions/{session['id']}/attendance", {
    'records': [{'studentId': student['id'], 'status': 'PRESENT'}],
}, teacher_token)
check(attendance['changed'] == 1, 'teacher records actual attendance from the roster')

with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    close_calls = [pool.submit(ok, 'POST', f"/teacher/sessions/{session['id']}/close", None, teacher_token) for _ in range(2)]
    close_results = [future.result()[0] for future in close_calls]
profile, _ = ok('GET', f"/admin/courses/students/{student['id']}", token=admin)
current_package = next(item for item in profile['packages'] if item['id'] == package['id'])
entries = [item for item in profile['ledger'] if item['packageId'] == package['id']]
check(current_package['balance'] == 2, 'parallel classroom close consumes only one of three credits')
check(sum(item['kind'] == 'CONSUME' for item in entries) == 1, 'real D1 ledger contains exactly one classroom debit')
check(sum(item['kind'] == 'PURCHASE' and item['creditsDelta'] == 2 for item in entries) == 1 and
      sum(item['kind'] == 'GIFT' and item['creditsDelta'] == 1 for item in entries) == 1,
      'purchase and gift remain distinct authoritative ledger entries')
check(all(result['ok'] for result in close_results), 'parallel close requests return coherent outcomes')
repeat_close, _ = ok('POST', f"/teacher/sessions/{session['id']}/close", None, teacher_token)
check(repeat_close['alreadyCompleted'] is True and repeat_close['creditResults'][0]['status'] == 'ALREADY_RECORDED',
      'completed classroom retry does not debit another credit')
print('PASS isolated D1 migration chain and Worker API flow through course consumption')
