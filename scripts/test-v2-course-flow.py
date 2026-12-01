#!/usr/bin/env python3
"""Real Worker + isolated D1 integration for enrollment, package, attendance, and credit idempotency."""
import argparse
import atexit
import base64
import concurrent.futures
import csv
import hashlib
import http.cookies
import io
import json
import os
import secrets
import signal
import socket
import subprocess
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone


parser = argparse.ArgumentParser()
parser.add_argument('--base-url', required=True)
parser.add_argument('--d1-persist', required=True)
args = parser.parse_args()
BASE = args.base_url.rstrip('/')
D1_PERSIST = args.d1_persist
repo_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
suffix = secrets.token_hex(4)
secondary_process = None
secondary_base = None


def call(method, path, body=None, token=None, extra=None, base_url=None, cookie_name='__Host-ty_sid'):
    headers = {'content-type': 'application/json', 'x-requested-with': 'taiyue'}
    if token:
        headers['cookie'] = cookie_name + '=' + token
    if extra:
        headers.update(extra)
    root = (base_url or BASE).rstrip('/')
    request_url = root.split('/api/v1', 1)[0] + path if path.startswith('/gateway/') else root + path
    request = urllib.request.Request(request_url, data=None if body is None else json.dumps(body).encode(), headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            raw = response.read()
            is_json = 'application/json' in response.headers.get('content-type', '')
            data = json.loads(raw) if raw and is_json else raw.decode('utf-8') if raw else None
            cookie = http.cookies.SimpleCookie()
            cookie.load(response.headers.get('set-cookie') or '')
            token_out = cookie[cookie_name].value if cookie_name in cookie else None
            return response.status, data, token_out, {key.lower(): value for key, value in response.headers.items()}
    except urllib.error.HTTPError as error:
        raw = error.read()
        is_json = 'application/json' in error.headers.get('content-type', '')
        data = json.loads(raw) if raw and is_json else raw.decode('utf-8') if raw else None
        return error.code, data, None, {key.lower(): value for key, value in error.headers.items()}


def ok(method, path, body=None, token=None, extra=None, base_url=None, cookie_name='__Host-ty_sid'):
    status, data, token_out, _ = call(method, path, body, token, extra, base_url, cookie_name)
    if status >= 400:
        raise AssertionError(f'{method} {path}: HTTP {status}: {data}')
    return data, token_out


def check(value, label):
    if not value:
        raise AssertionError(label)
    print('PASS', label)


def d1(sql):
    return subprocess.run([
        'pnpm', 'exec', 'wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', D1_PERSIST,
        '--command', sql,
    ], cwd=os.path.join(repo_dir, 'apps', 'api'), check=True, stdout=subprocess.PIPE, text=True).stdout


def d1_rows(sql):
    output = d1(sql)
    start = output.find('[\n')
    if start < 0:
        raise AssertionError(f'could not parse local D1 result: {output}')
    return json.loads(output[start:])[0]['results']


def start_store_worker(store_id):
    global secondary_process, secondary_base
    with socket.socket() as server:
        server.bind(('127.0.0.1', 0))
        port = server.getsockname()[1]
    secondary_base = f'http://127.0.0.1:{port}/api/v1'
    log = open(os.path.join(D1_PERSIST, f'{store_id}-worker.log'), 'w')
    secondary_process = subprocess.Popen([
        'pnpm', 'exec', 'wrangler', 'dev', '--local', '--port', str(port), '--persist-to', D1_PERSIST,
        '--var', 'DATA_KEY:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', '--var', f'STORE_ID:{store_id}',
    ], cwd=os.path.join(repo_dir, 'apps', 'api'), stdout=log, stderr=subprocess.STDOUT,
       start_new_session=True)
    def stop_worker():
        if secondary_process and secondary_process.poll() is None:
            os.killpg(secondary_process.pid, signal.SIGTERM)
            try:
                secondary_process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(secondary_process.pid, signal.SIGKILL)
                secondary_process.wait(timeout=5)
        log.close()
    atexit.register(stop_worker)
    for _ in range(60):
        if secondary_process.poll() is not None:
            log.flush()
            raise AssertionError(f'second store Worker exited early; see {store_id}-worker.log')
        try:
            status, health, _, _ = call('GET', '/health', base_url=secondary_base)
            if status == 200 and health.get('ok'):
                return
        except (urllib.error.URLError, TimeoutError):
            pass
        time.sleep(.5)
    raise AssertionError(f'second store Worker did not become healthy; see {store_id}-worker.log')


now = datetime.now(timezone.utc)
setup, _ = ok('POST', '/auth/setup', {
    'token': 'v2-integration-setup-token', 'login': 'v2-admin',
    'displayName': '集成管理员', 'password': 'Local-Only-Admin-2026',
})
admin_data, admin = ok('POST', '/auth/login', {'login': 'v2-admin', 'password': 'Local-Only-Admin-2026'})
check(bool(setup.get('id') and admin_data['role'] == 'ADMIN' and admin), 'isolated D1 admin setup and password login')
admin_today, _ = ok('GET', '/admin/today', token=admin)
check(admin_today.get('timezone') == 'Asia/Shanghai', 'admin today response includes the store timezone for mobile lesson labels')
mini_status, mini_session, _, _ = call('POST', '/auth/miniprogram/login', {
    'login': 'v2-admin', 'password': 'Local-Only-Admin-2026',
}, extra={'x-taiyue-client': 'miniprogram'})
mini_me_status, mini_me, _, _ = call('GET', '/auth/me', extra={
    'x-taiyue-client': 'miniprogram', 'authorization': f"Bearer {mini_session.get('accessToken', '') if mini_session else ''}"
})
check(mini_status == 200 and mini_session.get('role') == 'ADMIN' and bool(mini_session.get('accessToken')) and
      mini_me_status == 200 and mini_me.get('user', {}).get('role') == 'ADMIN',
      'native mini-program login issues a Bearer session accepted by the shared auth endpoint')

secondary_store = f'store-{suffix}'
secondary_admin_id = f'admin-{suffix}'
secondary_login = f'admin-{suffix}'
d1(f"INSERT INTO stores(id,name,timezone) VALUES('{secondary_store}','隔离测试门店','UTC');")
d1(f"""INSERT INTO users(id,store_id,login,display_name,role,status,password_hash,password_salt,password_iter,must_change_password,created_at,updated_at)
SELECT '{secondary_admin_id}','{secondary_store}','{secondary_login}','隔离门店管理员','ADMIN',status,password_hash,password_salt,password_iter,0,created_at,updated_at
FROM users WHERE id='{setup['id']}';
INSERT INTO wallets(user_id,updated_at) VALUES('{secondary_admin_id}','{now.isoformat()}');""")
start_store_worker(secondary_store)
secondary_login_data, secondary_admin = ok('POST', '/auth/login', {
    'login': secondary_login, 'password': 'Local-Only-Admin-2026',
}, base_url=secondary_base)
check(secondary_login_data['role'] == 'ADMIN' and bool(secondary_admin), 'second store runtime logs in its own administrator')
secondary_class, _ = ok('POST', '/admin/classes', {'name': '隔离门店班级'}, secondary_admin, base_url=secondary_base)
secondary_student, _ = ok('POST', '/admin/accounts', {
    'login': f'foreign-{suffix}', 'displayName': '隔离门店学生', 'role': 'STUDENT', 'classIds': [secondary_class['id']],
}, secondary_admin, base_url=secondary_base)
pop_snapshot = json.dumps({'handle': {'title': '隔离热门测试'}}, ensure_ascii=False).replace("'", "''")
d1(f"INSERT INTO print_tasks(id,task_no,store_id,student_id,created_by,created_by_role,handle_model_id,handle_color,base_color,snapshot_json,quantity,handle_points,base_points,points_total,rule_version,status,status_changed_at,created_at,updated_at) "
   f"VALUES('cross-pop-{suffix}','CROSS-POP-{suffix}','main','{setup['id']}','{setup['id']}','ADMIN','mw-1218053','red',NULL,'{pop_snapshot}',1,20,0,20,1,'PENDING_REVIEW','{now.isoformat()}','{now.isoformat()}','{now.isoformat()}');")
foreign_task_no = f'FOREIGN-{suffix}'
main_catalog, _ = ok('GET', '/models', token=admin)
secondary_catalog, _ = ok('GET', '/models', token=secondary_admin, base_url=secondary_base)
main_fixture_model = next((item for item in main_catalog['items'] if item['id'] == 'mw-1218053'), None)
secondary_fixture_model = next((item for item in secondary_catalog['items'] if item['id'] == 'mw-1218053'), None)
check(main_fixture_model is not None and secondary_fixture_model is not None and
      main_fixture_model['popular30'] == secondary_fixture_model['popular30'] + 1,
      'cross-store catalog popularity counts only each runtime store’s own redemptions')
d1(f"INSERT INTO print_tasks(id,task_no,store_id,student_id,created_by,created_by_role,handle_model_id,handle_color,base_color,snapshot_json,quantity,handle_points,base_points,points_total,rule_version,status,status_changed_at,created_at,updated_at) "
   f"VALUES('cross-task-{suffix}','{foreign_task_no}','{secondary_store}','{secondary_student['id']}','{secondary_admin_id}','ADMIN','mw-1218053','blue',NULL,'{pop_snapshot}',1,20,0,20,1,'PENDING_REVIEW','{now.isoformat()}','{now.isoformat()}','{now.isoformat()}');")

main_me_status, main_me_with_secondary_cookie, _, _ = call('GET', '/auth/me', token=secondary_admin)
secondary_me_status, secondary_me_with_main_cookie, _, _ = call('GET', '/auth/me', token=admin, base_url=secondary_base)
main_foreign_logout_status, _, _, _ = call('POST', '/auth/logout', token=secondary_admin)
secondary_foreign_logout_status, _, _, _ = call('POST', '/auth/logout', token=admin, base_url=secondary_base)
secondary_after_foreign_logout_status, secondary_after_foreign_logout, _, _ = call('GET', '/auth/me', token=secondary_admin, base_url=secondary_base)
main_after_foreign_logout_status, main_after_foreign_logout, _, _ = call('GET', '/auth/me', token=admin)
main_foreign_session_status, _, _, _ = call('GET', '/classes', token=secondary_admin)
secondary_foreign_session_status, _, _, _ = call('GET', '/classes', token=admin, base_url=secondary_base)
main_class_list, _ = ok('GET', '/classes', token=admin)
secondary_class_list, _ = ok('GET', '/classes', token=secondary_admin, base_url=secondary_base)
foreign_profile_status, foreign_profile_body, _, _ = call(
    'GET', f"/admin/profiles/students/{secondary_student['id']}", token=admin)
check(main_me_status == 200 and secondary_me_status == 200 and
      main_me_with_secondary_cookie == {'user': None} and secondary_me_with_main_cookie == {'user': None} and
      main_foreign_logout_status == 200 and secondary_foreign_logout_status == 200 and
      secondary_after_foreign_logout_status == 200 and secondary_after_foreign_logout.get('user', {}).get('id') == secondary_admin_id and
      main_after_foreign_logout_status == 200 and main_after_foreign_logout.get('user', {}).get('id') == setup['id'] and
      main_foreign_session_status == 401 and secondary_foreign_session_status == 401 and
      not any(item['id'] == secondary_class['id'] for item in main_class_list['items']) and
      any(item['id'] == secondary_class['id'] for item in secondary_class_list['items']) and
      foreign_profile_status in (403, 404) and '隔离门店学生' not in json.dumps(foreign_profile_body, ensure_ascii=False),
      f"two store Workers isolate sessions, class lists, and student profiles at runtime "
      f"(me={main_me_with_secondary_cookie}/{secondary_me_with_main_cookie}, "
      f"cross-logout={main_foreign_logout_status}/{secondary_foreign_logout_status}, "
      f"cross-session-status={main_foreign_session_status}/{secondary_foreign_session_status}, "
      f"class-counts={len(main_class_list['items'])}/{len(secondary_class_list['items'])}, "
      f"foreign-profile={foreign_profile_status})")

foreign_task_id = f'cross-pop-{suffix}'
task_side_effect_sql = (f"SELECT (SELECT COUNT(*) FROM issues WHERE task_id='{foreign_task_id}') AS issues, "
                        f"(SELECT COUNT(*) FROM task_events WHERE task_id='{foreign_task_id}') AS events, "
                        f"(SELECT COUNT(*) FROM audit_logs WHERE entity_id='{foreign_task_id}') AS audits;")
foreign_task_baseline = d1_rows(task_side_effect_sql)
secondary_task_list_status, secondary_task_list, _, _ = call('GET', '/tasks', token=secondary_admin, base_url=secondary_base)
foreign_task_read_status, foreign_task_read, _, _ = call('GET', f'/tasks/{foreign_task_id}',
                                                         token=secondary_admin, base_url=secondary_base)
foreign_task_cancel_status, _, _, _ = call('POST', f'/tasks/{foreign_task_id}/cancel',
                                           {'reason': 'cross-store authorization probe'},
                                           secondary_admin, base_url=secondary_base)
foreign_task_issue_status, _, _, _ = call('POST', f'/tasks/{foreign_task_id}/issues',
                                          {'type': 'OTHER', 'description': 'cross-store authorization probe'},
                                          secondary_admin, base_url=secondary_base)
foreign_task_pickup_status, _, _, _ = call('POST', '/pickups/confirm', {'taskIds': [foreign_task_id]},
                                           secondary_admin, base_url=secondary_base)
foreign_task_after = d1_rows(task_side_effect_sql)
check(secondary_task_list_status == 200 and
      not any(item.get('id') == foreign_task_id or item.get('taskNo') == f'CROSS-POP-{suffix}'
              for item in secondary_task_list.get('items', [])) and
      [foreign_task_read_status, foreign_task_cancel_status, foreign_task_issue_status,
       foreign_task_pickup_status] == [404, 404, 404, 404] and
      '隔离门店学生' not in json.dumps(foreign_task_read, ensure_ascii=False) and
      foreign_task_baseline == foreign_task_after,
      f"secondary-store administrator cannot list, read, cancel, report, or pick up another store's print task "
      f"(list={secondary_task_list_status}, detail/cancel/issue/pickup="
      f"{foreign_task_read_status}/{foreign_task_cancel_status}/{foreign_task_issue_status}/{foreign_task_pickup_status}, "
      f"side-effects-unchanged={foreign_task_baseline == foreign_task_after})")

foreign_points_status, foreign_points_grant, _, _ = call('POST', '/points/grants', {
    'studentIds': [secondary_student['id']], 'direction': 'ADD', 'amount': 7, 'reason': '隔离门店测试积分',
}, secondary_admin, base_url=secondary_base)
secondary_wallet_status, secondary_wallet, _, _ = call('GET', f"/wallet?studentId={secondary_student['id']}",
                                                       token=secondary_admin, base_url=secondary_base)
main_wallet_status, main_wallet, _, _ = call('GET', f"/wallet?studentId={secondary_student['id']}", token=admin)
main_points_status, main_points, _, _ = call('GET', f"/points/ledger?studentId={secondary_student['id']}", token=admin)
main_course_status, main_course, _, _ = call('GET', f"/admin/courses/students/{secondary_student['id']}", token=admin)
main_timeline_status, main_timeline, _, _ = call('GET', f"/admin/profiles/students/{secondary_student['id']}/timeline", token=admin)
check(foreign_points_status == 200 and secondary_wallet_status == 200 and secondary_wallet.get('balance') == 7 and
      main_wallet_status in (403, 404) and main_points_status == 200 and not main_points.get('items') and
      main_course_status in (400, 403, 404) and main_timeline_status == 404 and
      all(value not in json.dumps(response, ensure_ascii=False)
          for value in (secondary_student['id'], secondary_student['login'], '隔离门店学生')
          for response in (main_wallet, main_points, main_course, main_timeline)),
      f"secondary-store points, wallet, course package, and student timeline stay private from main-store admin "
      f"(grant={foreign_points_status}, own-balance={secondary_wallet.get('balance')}, "
      f"foreign-wallet/ledger/course/timeline={main_wallet_status}/{main_points_status}/{main_course_status}/{main_timeline_status})")

tech_id = f'tech-{suffix}'
tech_login = f'tech-{suffix}'
tech_session = secrets.token_urlsafe(32)
tech_session_id = hashlib.sha256(tech_session.encode()).hexdigest()
d1(f"""INSERT INTO users(id,store_id,login,display_name,pinyin_initials,role,status,password_hash,password_salt,password_iter,must_change_password,created_at,updated_at)
SELECT '{tech_id}',store_id,'{tech_login}','隔离技术员',pinyin_initials,'TECH',status,password_hash,password_salt,password_iter,0,'{now.isoformat()}','{now.isoformat()}'
FROM users WHERE id='{setup['id']}';
INSERT INTO wallets(user_id,updated_at) VALUES('{tech_id}','{now.isoformat()}');
INSERT INTO sessions(id,user_id,mfa_pending,created_at,last_seen_at,expires_at)
VALUES('{tech_session_id}','{tech_id}',0,'{now.isoformat()}','{now.isoformat()}','{(now + timedelta(days=1)).isoformat()}');""")
tech_orders_status, _, _, _ = call('GET', '/tech/orders?tab=all', token=tech_session)
tech_cross_store_profile_status, _, _, _ = call('GET', f"/admin/profiles/students/{secondary_student['id']}", token=tech_session)
tech_account_list_status, tech_accounts, _, _ = call('GET', '/admin/accounts', token=tech_session)
tech_admin_login, tech_teacher_login, tech_student_login = (f'createdtechadmin{suffix}', f'createdtechteacher{suffix}', f'createdtechstudent{suffix}')
tech_admin_status, tech_admin_account, _, _ = call('POST', '/admin/accounts', {
    'login': tech_admin_login, 'displayName': '技术员创建管理员', 'role': 'ADMIN', 'classIds': [],
}, tech_session)
tech_teacher_status, tech_teacher_account, _, _ = call('POST', '/admin/accounts', {
    'login': tech_teacher_login, 'displayName': '技术员创建老师', 'role': 'TEACHER', 'classIds': [],
}, tech_session)
tech_student_status, tech_student_account, _, _ = call('POST', '/admin/accounts', {
    'login': tech_student_login, 'displayName': '技术员创建学生', 'role': 'STUDENT', 'classIds': [],
}, tech_session)
tech_student_profile_status, _, _, _ = call('GET', f"/admin/profiles/students/{tech_student_account.get('id')}", token=tech_session)
tech_guide_status, tech_guide, _, _ = call('GET', '/onboarding/progress', token=tech_session)
tech_guide_read_status, _, _, _ = call('POST', '/onboarding/steps/admin-workbench', {'action': 'review'}, tech_session)
business_tech_status, _, _, _ = call('GET', '/tech/orders?tab=all', token=admin)
check(tech_orders_status == 200 and tech_cross_store_profile_status == 404 and tech_account_list_status == 200 and
      tech_admin_status == 200 and tech_teacher_status == 200 and tech_student_status == 200 and
      tech_student_profile_status == 200 and tech_guide_status == 200 and tech_guide_read_status == 200 and
      tech_guide.get('steps') == [] and business_tech_status == 403 and
      tech_admin_account.get('tempPassword') and tech_teacher_account.get('tempPassword'),
      f"TECH uses all same-store admin operations, creates ADMIN and TEACHER accounts, retains TECH orders, and ADMIN cannot access TECH routes "
      f"(orders={tech_orders_status}, cross-store-profile={tech_cross_store_profile_status}, accounts={tech_account_list_status}, "
      f"create-admin/teacher/student={tech_admin_status}/{tech_teacher_status}/{tech_student_status}, "
      f"created-student-profile={tech_student_profile_status}, guide={tech_guide_status}/{tech_guide_read_status}, "
      f"admin-to-tech={business_tech_status})")

klass, _ = ok('POST', '/admin/classes', {'name': '课时集成班'}, admin)
invalid_class_login = f'invalid-class-{suffix}'
invalid_class_status, invalid_class_result, _, _ = call('POST', '/admin/accounts', {
    'login': invalid_class_login, 'displayName': '无效班级', 'role': 'STUDENT',
    'classIds': [f'missing-class-{suffix}'],
}, admin)
invalid_class_accounts, _ = ok('GET', f'/admin/accounts?q={invalid_class_login}', token=admin)
foreign_class_login = f'foreign-class-{suffix}'
foreign_class_status, foreign_class_result, _, _ = call('POST', '/admin/accounts', {
    'login': foreign_class_login, 'displayName': '跨店班级', 'role': 'STUDENT',
    'classIds': [secondary_class['id']],
}, admin)
check(invalid_class_status == 400 and invalid_class_result.get('code') == 'ACCOUNT_CLASS_INVALID' and
      not invalid_class_accounts['items'] and foreign_class_status == 400 and
      foreign_class_result.get('code') == 'ACCOUNT_CLASS_INVALID',
      'account creation rejects missing and cross-store classes without creating an unassigned account')
teacher, _ = ok('POST', '/admin/accounts', {
    'login': f'teacher-{suffix}', 'displayName': '集成老师', 'role': 'TEACHER', 'classIds': [],
}, admin)
student, _ = ok('POST', '/admin/accounts', {
    'login': f'student-{suffix}', 'displayName': '集成学生', 'role': 'STUDENT', 'classIds': [klass['id']],
}, admin)
mini_student_status, mini_student_error, _, _ = call('POST', '/auth/miniprogram/login', {
    'login': student['login'], 'password': 'Local-Only-Student-2026',
}, extra={'x-taiyue-client': 'miniprogram'})
check(mini_student_status == 403 and mini_student_error.get('code') == 'STUDENT_NO_LOGIN',
      'native mini-program login rejects student accounts')
ok('PATCH', f"/admin/accounts/{teacher['id']}", {'classIds': [klass['id']]}, admin)
invalid_patch_status, invalid_patch_result, _, _ = call('PATCH', f"/admin/accounts/{teacher['id']}", {
    'classIds': [secondary_class['id']],
}, admin)
teacher_after_invalid_patch, _ = ok('GET', f"/admin/accounts?q={teacher['login']}", token=admin)
check(invalid_patch_status == 400 and invalid_patch_result.get('code') == 'ACCOUNT_CLASS_INVALID' and
      teacher_after_invalid_patch['items'][0]['classIds'] == [klass['id']],
      'invalid class reassignment is rejected without deleting the teacher’s valid membership')
check(bool(teacher.get('id') and student.get('id')), 'create teacher, student, and historical class relationships')

role_change_teacher, _ = ok('POST', '/admin/accounts', {
    'login': f'role-change-{suffix}', 'displayName': '身份变更老师', 'role': 'TEACHER', 'classIds': [klass['id']],
}, admin)
role_change_status, _, _, _ = call('PATCH', f"/admin/accounts/{role_change_teacher['id']}", {'role': 'STUDENT'}, admin)
role_change_account, _ = ok('GET', f"/admin/accounts?q={role_change_teacher['login']}", token=admin)
role_change_history = d1("SELECT COUNT(*) AS n FROM class_membership_history WHERE user_id='{}' AND store_id='main' AND class_id='{}' AND member_role='TEACHER' AND valid_until IS NOT NULL;".format(role_change_teacher['id'], klass['id']))
check(role_change_status == 200 and role_change_account['items'][0]['role'] == 'STUDENT' and
      not role_change_account['items'][0]['classIds'] and '"n":1' in role_change_history.replace(' ', ''),
      'role-only change clears stale class membership and closes its historical teacher assignment')

rule_start = now.date() + timedelta(days=1)
rule_weekday = (rule_start.weekday() + 1) % 7
schedule_rule, _ = ok('POST', '/admin/schedule-rules', {
    'classId': klass['id'], 'weekday': rule_weekday, 'startsLocal': '10:00', 'durationMinutes': 60,
    'validFrom': rule_start.isoformat(),
}, admin)
manual_lesson, _ = ok('POST', '/admin/sessions', {
    'classId': klass['id'], 'scheduleRuleId': schedule_rule['id'], 'source': 'EXTRA',
    'startsAt': datetime.combine(rule_start + timedelta(days=1), datetime.min.time(), timezone.utc).replace(hour=12).isoformat(),
    'endsAt': datetime.combine(rule_start + timedelta(days=1), datetime.min.time(), timezone.utc).replace(hour=13).isoformat(),
}, admin)
generate_body = {'from': rule_start.isoformat(), 'through': (rule_start + timedelta(days=7)).isoformat()}
generated, _ = ok('POST', f"/admin/schedule-rules/{schedule_rule['id']}/generate", generate_body, admin)
generated_retry, _ = ok('POST', f"/admin/schedule-rules/{schedule_rule['id']}/generate", generate_body, admin)
stopped, _ = ok('POST', f"/admin/schedule-rules/{schedule_rule['id']}/stop", {}, admin)
stopped_retry, _ = ok('POST', f"/admin/schedule-rules/{schedule_rule['id']}/stop", {}, admin)
stopped_generation_status, stopped_generation, _, _ = call('POST', f"/admin/schedule-rules/{schedule_rule['id']}/generate", generate_body, admin)
schedule_rows = d1(
    "SELECT CASE WHEN r.status='ENDED' AND COUNT(DISTINCT CASE WHEN s.source='SCHEDULE' THEN s.id END)=2 AND "
    "SUM(CASE WHEN s.source='SCHEDULE' AND s.status='CANCELLED' AND lr.attendance_status='CANCELLED' THEN 1 ELSE 0 END)=2 AND "
    f"SUM(CASE WHEN s.id='{manual_lesson['id']}' AND s.source='EXTRA' AND s.status='SCHEDULED' AND lr.attendance_status='UNCONFIRMED' THEN 1 ELSE 0 END)=1 AND "
    "(SELECT COUNT(*) FROM attendance_changes ac WHERE ac.store_id='main' AND ac.lesson_session_id IN "
    f"(SELECT id FROM lesson_sessions WHERE schedule_rule_id='{schedule_rule['id']}') AND ac.to_status='CANCELLED' AND ac.reason='固定课表已停止，取消尚未开始的课堂')=2 "
    "THEN 'PASS' ELSE 'FAIL' END AS result FROM schedule_rules r JOIN lesson_sessions s ON s.schedule_rule_id=r.id "
    "JOIN lesson_roster lr ON lr.lesson_session_id=s.id WHERE r.id='" + schedule_rule['id'] + "' GROUP BY r.id;"
)
check(generated['created'] == 2 and generated_retry['created'] == 0 and generated_retry['skipped'] == 2 and
      stopped['changed'] is True and stopped['cancelledSessions'] == 2 and stopped_retry['changed'] is False and
      stopped_generation_status == 400 and stopped_generation['code'] == 'SCHEDULE_RULE_NOT_FOUND' and
      '"result": "PASS"' in schedule_rows,
      'recurring schedule generation is idempotent and stopping cancels only its future snapshot lessons with an audit trail')

revision_start = now.date() + timedelta(days=1)
revision_rule, _ = ok('POST', '/admin/schedule-rules', {
    'classId': klass['id'], 'weekday': (revision_start.weekday() + 1) % 7,
    'startsLocal': '10:00', 'durationMinutes': 60, 'validFrom': revision_start.isoformat(),
}, admin)
revision_generated, _ = ok('POST', f"/admin/schedule-rules/{revision_rule['id']}/generate", {
    'from': revision_start.isoformat(), 'through': (revision_start + timedelta(days=7)).isoformat(),
}, admin)
replacement_start = revision_start + timedelta(days=1)
revision_body = {
    'weekday': (revision_start.weekday() + 2) % 7, 'startsLocal': '11:00', 'durationMinutes': 90,
    'validFrom': replacement_start.isoformat(), 'validUntil': None, 'note': None,
}
revision_key = {'idempotency-key': f'schedule-replace-{suffix}'}
replacement_rule, _ = ok('POST', f"/admin/schedule-rules/{revision_rule['id']}/replace", revision_body, admin, extra=revision_key)
replacement_retry_status, replacement_retry, _, replacement_headers = call('POST', f"/admin/schedule-rules/{revision_rule['id']}/replace", revision_body, admin, revision_key)
replacement_generated, _ = ok('POST', f"/admin/schedule-rules/{replacement_rule['id']}/generate", {
    'from': replacement_start.isoformat(), 'through': (replacement_start + timedelta(days=7)).isoformat(),
}, admin)
revision_state = d1(
    "SELECT CASE WHEN old.status='ENDED' AND old.valid_until='{}' AND new.status='ACTIVE' AND "
    "(SELECT COUNT(*) FROM lesson_sessions s WHERE s.schedule_rule_id=old.id AND date(s.starts_at)<'{}' AND s.status='SCHEDULED')=1 AND "
    "(SELECT COUNT(*) FROM lesson_sessions s JOIN lesson_roster r ON r.lesson_session_id=s.id WHERE s.schedule_rule_id=old.id AND date(s.starts_at)>='{}' AND s.status='CANCELLED' AND r.attendance_status='CANCELLED')=1 AND "
    "(SELECT COUNT(*) FROM attendance_changes ac WHERE ac.lesson_session_id IN (SELECT id FROM lesson_sessions WHERE schedule_rule_id=old.id) AND ac.reason='固定课表已调整，未来课程按新规则重新生成' AND ac.to_status='CANCELLED')=1 AND "
    "EXISTS (SELECT 1 FROM audit_logs a WHERE a.entity_id=old.id AND a.action='schedule_rule.replaced') "
    "THEN 'PASS' ELSE 'FAIL' END AS result FROM schedule_rules old JOIN schedule_rules new ON new.id='{}' WHERE old.id='{}';"
    .format(revision_start.isoformat(), replacement_start.isoformat(), replacement_start.isoformat(), replacement_rule['id'], revision_rule['id'])
)
check(revision_generated['created'] == 2 and replacement_rule['id'] != revision_rule['id'] and
      replacement_retry_status == 200 and replacement_retry['id'] == replacement_rule['id'] and replacement_headers.get('x-idempotent-replay') == '1' and
      replacement_generated['created'] == 2 and '"result": "PASS"' in revision_state,
      'fixed schedule revision is idempotent, keeps earlier scheduled lessons, cancels only superseded lessons, and preserves audited rule history')

race_start = now.date() + timedelta(days=8)
race_rule, _ = ok('POST', '/admin/schedule-rules', {
    'classId': klass['id'], 'weekday': (race_start.weekday() + 1) % 7,
    'startsLocal': '12:00', 'durationMinutes': 60, 'validFrom': race_start.isoformat(),
}, admin)
race_body = {'from': race_start.isoformat(), 'through': (race_start + timedelta(days=7)).isoformat()}
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    generation_future = pool.submit(call, 'POST', f"/admin/schedule-rules/{race_rule['id']}/generate", race_body, admin)
    stop_future = pool.submit(call, 'POST', f"/admin/schedule-rules/{race_rule['id']}/stop", {}, admin)
    generation_result, stop_result = generation_future.result(), stop_future.result()
race_state = d1(
    "SELECT CASE WHEN r.status='ENDED' AND NOT EXISTS (SELECT 1 FROM lesson_sessions s WHERE s.schedule_rule_id=r.id AND s.status='SCHEDULED') "
    "AND NOT EXISTS (SELECT 1 FROM lesson_roster lr JOIN lesson_sessions s ON s.id=lr.lesson_session_id "
    f"WHERE s.schedule_rule_id=r.id AND lr.attendance_status='UNCONFIRMED') THEN 'PASS' ELSE 'FAIL' END AS result FROM schedule_rules r WHERE r.id='{race_rule['id']}';"
)
check((generation_result[0] == 200 or (generation_result[0] == 400 and generation_result[1].get('code') == 'SCHEDULE_RULE_NOT_FOUND')) and
      stop_result[0] == 200 and '"result": "PASS"' in race_state,
      'concurrent schedule generation and stop leave no scheduled or unconfirmed future lesson behind')

one_off_date = (now.date() + timedelta(days=5)).isoformat()
snapshot_student, _ = ok('POST', '/admin/accounts', {
    'login': f'snapshot-{suffix}', 'displayName': '历史名单测试学生', 'role': 'STUDENT', 'classIds': [klass['id']],
}, admin)
one_off_body = {'classId': klass['id'], 'source': 'MAKEUP', 'localDate': one_off_date,
                'startsLocal': '15:00', 'durationMinutes': 60, 'note': '管理员补课流程集成验证'}
one_off, _ = ok('POST', '/admin/sessions', one_off_body, admin,
                {'idempotency-key': f'one-off-create-{suffix}'})
transfer_class, _ = ok('POST', '/admin/classes', {'name': f'名单调整班-{suffix}'}, admin)
ok('PATCH', f"/admin/accounts/{snapshot_student['id']}", {'classIds': [transfer_class['id']]}, admin)
upcoming, _ = ok('GET', '/admin/sessions/upcoming?days=14', token=admin)
listed_one_off = next((item for item in upcoming['sessions'] if item['id'] == one_off['id']), None)
conflict_status, conflict_data, _, _ = call('POST', '/admin/sessions', {
    **one_off_body, 'source': 'EXTRA', 'startsLocal': '15:30', 'note': '重叠冲突验证',
}, admin, {'idempotency-key': f'one-off-conflict-{suffix}'})
snapshot_conflict_status, snapshot_conflict, _, _ = call('POST', '/admin/sessions', {
    'studentId': snapshot_student['id'], 'source': 'EXTRA', 'localDate': one_off_date,
    'startsLocal': '15:15', 'durationMinutes': 30,
}, admin, {'idempotency-key': f'one-off-snapshot-conflict-{suffix}'})
check(one_off['rosterSize'] == 2 and listed_one_off and listed_one_off['source'] == 'MAKEUP' and
      listed_one_off['rosterSize'] == 2 and conflict_status == 409 and conflict_data['code'] == 'SCHEDULE_CONFLICT' and
      snapshot_conflict_status == 409 and snapshot_conflict['code'] == 'SCHEDULE_CONFLICT',
      'one-off makeup uses store-local time, snapshots students, appears upcoming, blocks overlaps, and honors historical roster snapshots after a class transfer')
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    cancel_results = [future.result() for future in [
        pool.submit(call, 'POST', f"/admin/sessions/{one_off['id']}/cancel", {}, admin),
        pool.submit(call, 'POST', f"/admin/sessions/{one_off['id']}/cancel", {}, admin),
    ]]
repeat_cancel, _ = ok('POST', f"/admin/sessions/{one_off['id']}/cancel", {}, admin)
cancel_rows = d1(
    "SELECT CASE WHEN s.status='CANCELLED' AND r.attendance_status='CANCELLED' AND "
    "(SELECT COUNT(*) FROM attendance_changes ac WHERE ac.lesson_session_id=s.id AND ac.to_status='CANCELLED' "
    "AND ac.reason='管理员取消了尚未开始的单节课堂')=(SELECT COUNT(*) FROM lesson_roster rr WHERE rr.lesson_session_id=s.id) AND "
    "(SELECT COUNT(*) FROM audit_logs a WHERE a.entity_id=s.id AND a.action='lesson_session.cancelled')=1 AND "
    "(SELECT COUNT(*) FROM domain_events e WHERE e.entity_id=s.id AND e.type='schedule.session.cancelled')=1 "
    f"THEN 'PASS' ELSE 'FAIL' END AS result FROM lesson_sessions s JOIN lesson_roster r ON r.lesson_session_id=s.id WHERE s.id='{one_off['id']}';"
)
after_cancel, _ = ok('GET', '/admin/sessions/upcoming?days=14', token=admin)
http_cancel_results = [result[0] for result in cancel_results]
changed_cancel_results = [result[1].get('changed') for result in cancel_results if result[0] == 200]
check(all(status in (200, 409) for status in http_cancel_results) and changed_cancel_results.count(True) == 1 and
      repeat_cancel['changed'] is False and
      '"result": "PASS"' in cancel_rows and all(item['id'] != one_off['id'] for item in after_cancel['sessions']),
      'concurrent one-off cancellation is atomic, audited once, idempotent, and removed from upcoming')

concurrent_body = {'classId': klass['id'], 'source': 'EXTRA', 'localDate': (now.date() + timedelta(days=6)).isoformat(),
                   'startsLocal': '17:00', 'durationMinutes': 45, 'note': '并发冲突集成验证'}
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    create_results = [future.result() for future in [
        pool.submit(call, 'POST', '/admin/sessions', concurrent_body, admin, {'idempotency-key': f'concurrent-create-a-{suffix}'}),
        pool.submit(call, 'POST', '/admin/sessions', concurrent_body, admin, {'idempotency-key': f'concurrent-create-b-{suffix}'}),
    ]]
created_results = [result for result in create_results if result[0] == 201]
concurrent_conflicts = [result for result in create_results if result[0] == 409 and result[1].get('code') == 'SCHEDULE_CONFLICT']
created_session_id = created_results[0][1]['id'] if created_results else ''
concurrent_create_rows = d1(
    "SELECT CASE WHEN COUNT(*)=1 AND MIN(s.status)='SCHEDULED' AND MIN(roster.roster_size)=1 AND "
    "(SELECT COUNT(*) FROM audit_logs a WHERE a.entity_id=s.id AND a.action='lesson_session.created')=1 AND "
    "(SELECT COUNT(*) FROM domain_events e WHERE e.entity_id=s.id AND e.type='schedule.session.created')=1 "
    f"THEN 'PASS' ELSE 'FAIL' END AS result FROM lesson_sessions s JOIN (SELECT lesson_session_id,COUNT(*) AS roster_size FROM lesson_roster GROUP BY lesson_session_id) roster ON roster.lesson_session_id=s.id WHERE s.id='{created_session_id}';"
) if created_session_id else ''
check(len(created_results) == 1 and len(concurrent_conflicts) == 1 and
      '"result": "PASS"' in concurrent_create_rows,
      'concurrent distinct-key requests for one time slot create only one lesson, roster, audit, and event')
if created_session_id:
    ok('POST', f"/admin/sessions/{created_session_id}/cancel", {}, admin)

schedule_rollback_note = f"排课原子回滚-{suffix}"
schedule_rollback_body = {'classId': klass['id'], 'source': 'EXTRA',
                          'localDate': (now.date() + timedelta(days=8)).isoformat(),
                          'startsLocal': '19:00', 'durationMinutes': 45, 'note': schedule_rollback_note}
schedule_rollback_sql = (
    f"SELECT (SELECT COUNT(*) FROM lesson_sessions WHERE store_id='main' AND class_id='{klass['id']}' AND note='{schedule_rollback_note}') AS sessions, "
    f"(SELECT COUNT(*) FROM lesson_roster r JOIN lesson_sessions s ON s.id=r.lesson_session_id AND s.store_id=r.store_id WHERE s.store_id='main' AND s.note='{schedule_rollback_note}') AS roster, "
    f"(SELECT COUNT(*) FROM audit_logs a JOIN lesson_sessions s ON s.id=a.entity_id WHERE s.store_id='main' AND s.note='{schedule_rollback_note}' AND a.action='lesson_session.created') AS audits, "
    f"(SELECT COUNT(*) FROM domain_events e JOIN lesson_sessions s ON s.id=e.entity_id WHERE s.store_id='main' AND s.note='{schedule_rollback_note}' AND e.type='schedule.session.created') AS events;"
)
schedule_rollback_baseline = d1_rows(schedule_rollback_sql)
d1(f"CREATE TRIGGER fail_schedule_event_for_test BEFORE INSERT ON domain_events "
   f"WHEN NEW.type='schedule.session.created' AND NEW.actor_id='{setup['id']}' "
   "BEGIN SELECT RAISE(ABORT,'injected schedule event failure'); END;")
schedule_failure_status, _, _, _ = call('POST', '/admin/sessions', schedule_rollback_body, admin,
                                        {'idempotency-key': f'schedule-rollback-{suffix}'})
d1('DROP TRIGGER fail_schedule_event_for_test;')
schedule_rollback_after = d1_rows(schedule_rollback_sql)
check(schedule_failure_status >= 500 and schedule_rollback_after == schedule_rollback_baseline,
      f"failed schedule-event write rolls back session, roster, and audit "
      f"(status={schedule_failure_status}, unchanged={schedule_rollback_after == schedule_rollback_baseline})")

enrollment_rollback_sql = (
    f"SELECT (SELECT COUNT(*) FROM enrollments WHERE store_id='main' AND student_id='{student['id']}') AS enrollments, "
    f"(SELECT COUNT(*) FROM audit_logs WHERE action='enrollment.created' AND json_extract(detail_json,'$.studentId')='{student['id']}') AS audits, "
    f"(SELECT COUNT(*) FROM domain_events WHERE store_id='main' AND student_id='{student['id']}' AND type='enrollment.created') AS events;"
)
enrollment_rollback_baseline = d1_rows(enrollment_rollback_sql)
d1("CREATE TRIGGER fail_enrollment_event_for_test BEFORE INSERT ON domain_events "
   "WHEN NEW.type='enrollment.created' BEGIN SELECT RAISE(ABORT,'injected enrollment event failure'); END;")
enrollment_failure_status, _, _, _ = call('POST', '/admin/courses/enrollments', {
    'studentId': student['id'], 'courseType': '回滚验证', 'enrolledAt': (now - timedelta(days=21)).isoformat(),
}, admin)
d1('DROP TRIGGER fail_enrollment_event_for_test;')
enrollment_rollback_after = d1_rows(enrollment_rollback_sql)
check(enrollment_failure_status >= 500 and enrollment_rollback_after == enrollment_rollback_baseline,
      f"failed enrollment-event write rolls back enrollment and audit "
      f"(status={enrollment_failure_status}, unchanged={enrollment_rollback_after == enrollment_rollback_baseline})")
enrollment, _ = ok('POST', '/admin/courses/enrollments', {
    'studentId': student['id'], 'courseType': '书法基础', 'enrolledAt': (now - timedelta(days=20)).isoformat(),
}, admin)
package_body = {
    'studentId': student['id'], 'enrollmentId': enrollment['id'], 'name': '集成课包',
    'purchasedCredits': 2, 'giftedCredits': 1, 'paidAmountCents': 12000,
    'purchasedAt': (now - timedelta(days=1)).isoformat(), 'validFrom': (now - timedelta(days=1)).isoformat(),
    'expiresAt': None,
}
rollback_sql = (
    f"SELECT (SELECT COUNT(*) FROM course_packages WHERE store_id='main' AND student_id='{student['id']}') AS packages, "
    f"(SELECT COUNT(*) FROM course_credit_ledger WHERE store_id='main' AND student_id='{student['id']}') AS credits, "
    f"(SELECT COUNT(*) FROM audit_logs WHERE action='course_package.created' AND json_extract(detail_json,'$.studentId')='{student['id']}') AS audits, "
    f"(SELECT COUNT(*) FROM domain_events WHERE store_id='main' AND student_id='{student['id']}' "
    "AND type IN ('course.package.created','course.credit.purchase','course.credit.gift')) AS events;"
)
rollback_baseline = d1_rows(rollback_sql)
d1("CREATE TRIGGER fail_package_event_for_test BEFORE INSERT ON domain_events "
   "WHEN NEW.type='course.credit.purchase' BEGIN SELECT RAISE(ABORT,'injected course event failure'); END;")
failed_status, _, _, _ = call('POST', '/admin/courses/packages', {**package_body, 'name': '事务回滚验证'}, admin,
                              {'idempotency-key': f'package-rollback-{suffix}'})
d1('DROP TRIGGER fail_package_event_for_test;')
rollback_after = d1_rows(rollback_sql)
check(failed_status >= 500 and rollback_after == rollback_baseline,
      f"failed purchase-event write rolls back package, credit ledgers, audit, and domain events "
      f"(status={failed_status}, unchanged={rollback_after == rollback_baseline})")
idem = {'idempotency-key': f'package-flow-{suffix}'}
status, package, _, _ = call('POST', '/admin/courses/packages', package_body, admin, idem)
check(status == 201, 'record package purchase and gift')
retry_status, retry_body, _, retry_headers = call('POST', '/admin/courses/packages', package_body, admin, idem)
check(retry_status == 201 and retry_body['id'] == package['id'] and retry_headers.get('x-idempotent-replay') == '1', 'identical package retry replays original response')
changed_status, changed, _, _ = call('POST', '/admin/courses/packages', {**package_body, 'name': '内容已变化'}, admin, idem)
check(changed_status == 409 and changed['code'] == 'IDEMPOTENCY_CONFLICT', 'same key with changed package content is rejected')
enrolled_profile, _ = ok('GET', f"/admin/courses/students/{student['id']}", token=admin)
enrolled_package = next(item for item in enrolled_profile['packages'] if item['id'] == package['id'])
enrolled_entries = [item for item in enrolled_profile['ledger'] if item['packageId'] == package['id']]
check(any(item['id'] == enrollment['id'] for item in enrolled_profile['enrollments']) and enrolled_package['balance'] == 3 and
      sum(item['kind'] == 'PURCHASE' for item in enrolled_entries) == 1 and sum(item['kind'] == 'GIFT' for item in enrolled_entries) == 1,
      'student course profile reconciles enrollment, initial package balance, purchase, and gift')

session, _ = ok('POST', '/admin/sessions', {
    'classId': klass['id'], 'startsAt': (now - timedelta(hours=2)).isoformat(),
    'endsAt': (now - timedelta(hours=1)).isoformat(), 'source': 'EXTRA',
}, admin)
teacher_data, teacher_token = ok('POST', '/auth/login', {'login': teacher['login'], 'password': teacher['tempPassword']})
check(teacher_data['mustChangePassword'] is False, 'teacher first login does not force a password change')
teacher_cancel_status, _, _, _ = call('POST', f"/admin/sessions/{one_off['id']}/cancel", {}, teacher_token)
check(teacher_cancel_status == 403, 'teacher cannot cancel administrator-managed one-off lessons')
ok('POST', '/auth/password', {
    'oldPassword': teacher['tempPassword'], 'newPassword': f'Local-Teacher-{suffix}-2026',
}, teacher_token)
me, _ = ok('GET', '/auth/me', token=teacher_token)
check(me['user']['mustChangePassword'] is False, 'teacher password change completes in the active session')
d1(f"INSERT INTO lesson_roster(lesson_session_id,store_id,student_id,snapshot_class_id,snapshot_student_name) VALUES('{session['id']}','{secondary_store}','{secondary_student['id']}','{secondary_class['id']}','隔离门店学生')")
today_sessions, _ = ok('GET', '/teacher/sessions/today', token=teacher_token)
today_session = next((item for item in today_sessions['sessions'] if item['id'] == session['id']), None)
d1(f"DELETE FROM lesson_roster WHERE lesson_session_id='{session['id']}' AND store_id='{secondary_store}' AND student_id='{secondary_student['id']}'")
check(today_session is not None and any(row['studentId'] == student['id'] for row in today_session['roster']) and
      all(row['studentId'] != secondary_student['id'] and row['studentName'] != '隔离门店学生' for row in today_session['roster']),
      'teacher today-session roster excludes mismatched foreign-store membership rows')
foreign_personal_session = f'cross-store-session-{suffix}'
foreign_lesson_start = (now - timedelta(hours=3)).isoformat()
foreign_lesson_end = (now - timedelta(hours=2, minutes=30)).isoformat()
d1(f"INSERT INTO class_members(class_id,user_id,member_role) VALUES('{secondary_class['id']}','{teacher['id']}','TEACHER'); "
   f"INSERT INTO lesson_sessions(id,store_id,student_id,starts_at,ends_at,status,source,created_by,created_at,updated_at) "
   f"VALUES('{foreign_personal_session}','main','{secondary_student['id']}','{foreign_lesson_start}','{foreign_lesson_end}','SCHEDULED','EXTRA','{setup['id']}','{now.isoformat()}','{now.isoformat()}'); "
   f"INSERT INTO lesson_roster(lesson_session_id,store_id,student_id,snapshot_class_id,snapshot_student_name) "
   f"VALUES('{foreign_personal_session}','main','{secondary_student['id']}','{secondary_class['id']}','隔离门店个人课学生')")
today_sessions_after_corrupt_membership, _ = ok('GET', '/teacher/sessions/today', token=teacher_token)
d1(f"DELETE FROM lesson_roster WHERE lesson_session_id='{foreign_personal_session}'; "
   f"DELETE FROM lesson_sessions WHERE id='{foreign_personal_session}'; "
   f"DELETE FROM class_members WHERE class_id='{secondary_class['id']}' AND user_id='{teacher['id']}' AND member_role='TEACHER'")
check(not any(item['id'] == foreign_personal_session for item in today_sessions_after_corrupt_membership['sessions']),
      'foreign class-membership corruption cannot expose a cross-store student lesson to a teacher')

experiment_class, _ = ok('POST', '/admin/classes', {'name': f'实验紧凑班-{suffix}'}, admin)
experiment_standard_class, _ = ok('POST', '/admin/classes', {'name': f'实验常规班-{suffix}'}, admin)
ok('PATCH', f"/admin/accounts/{teacher['id']}", {'classIds': [klass['id'], experiment_class['id'], experiment_standard_class['id']]}, admin)
experiment_student, _ = ok('POST', '/admin/accounts', {
    'login': f'experiment-student-{suffix}', 'displayName': '实验样例学生', 'role': 'STUDENT',
    'classIds': [experiment_class['id']],
}, admin)
experiment_standard_student, _ = ok('POST', '/admin/accounts', {
    'login': f'exp-std-{suffix}', 'displayName': '常规组实验学生', 'role': 'STUDENT',
    'classIds': [experiment_standard_class['id']],
}, admin)
invalid_experiment_status, invalid_experiment, _, _ = call('POST', '/experiments/admin', {
    'name': '跨门店实验', 'hypothesis': '测试拒绝跨门店班级', 'classIds': [klass['id'], secondary_class['id']],
    'durationDays': 7, 'primaryMetric': 'MEDIAN_DURATION',
}, admin)
experiment, _ = ok('POST', '/experiments/admin', {
    'name': '课堂名单紧凑排版集成测试', 'hypothesis': '紧凑名单降低滚动和课堂处理时长，不增加失败。',
    'classIds': [experiment_standard_class['id'], experiment_class['id']], 'durationDays': 14, 'primaryMetric': 'MEDIAN_DURATION',
}, admin)
active_conflict_status, active_conflict, _, _ = call('POST', '/experiments/admin', {
    'name': '不应同时运行', 'hypothesis': '当前门店只允许一项活动实验。',
    'classIds': [experiment_standard_class['id'], experiment_class['id']], 'durationDays': 7, 'primaryMetric': 'COMPLETION_RATE',
}, admin)
standard_class = next(row['classId'] for row in experiment['assignments'] if row['variant'] == 'STANDARD')
compact_class = next(row['classId'] for row in experiment['assignments'] if row['variant'] == 'COMPACT')
experiment_student_by_class = {
    experiment_standard_class['id']: experiment_standard_student,
    experiment_class['id']: experiment_student,
}
for class_id in (standard_class, compact_class):
    experiment_student_for_class = experiment_student_by_class[class_id]
    experiment_enrollment, _ = ok('POST', '/admin/courses/enrollments', {
        'studentId': experiment_student_for_class['id'], 'courseType': '名单实验验证', 'enrolledAt': now.isoformat(),
    }, admin)
    package_time = datetime.now(timezone.utc).isoformat()
    ok('POST', '/admin/courses/packages', {
        'studentId': experiment_student_for_class['id'], 'enrollmentId': experiment_enrollment['id'],
        'name': '实验验证课包', 'purchasedCredits': 1, 'giftedCredits': 0, 'paidAmountCents': None,
        'purchasedAt': package_time, 'validFrom': package_time, 'expiresAt': None,
    }, admin, {'idempotency-key': f'experiment-package-{suffix}-{class_id}'})
experiment_started_at = datetime.fromisoformat(experiment['startsAt'].replace('Z', '+00:00'))
experiment_session_start = max(datetime.now(timezone.utc), experiment_started_at + timedelta(seconds=1))
experiment_sessions = {}
for class_id in (standard_class, compact_class):
    experiment_sessions[class_id], _ = ok('POST', '/admin/sessions', {
        'classId': class_id, 'startsAt': experiment_session_start.isoformat(),
        'endsAt': (experiment_session_start + timedelta(hours=1)).isoformat(), 'source': 'EXTRA',
    }, admin)
cancelled_session, _ = ok('POST', '/admin/sessions', {
    'classId': compact_class, 'startsAt': (experiment_session_start + timedelta(hours=2)).isoformat(),
    'endsAt': (experiment_session_start + timedelta(hours=3)).isoformat(), 'source': 'EXTRA',
}, admin)
ok('POST', f"/admin/sessions/{cancelled_session['id']}/cancel", {}, admin)
d1(f"UPDATE lesson_sessions SET starts_at='{(experiment_session_start - timedelta(seconds=1)).isoformat()}', ends_at='{experiment_session_start.isoformat()}' WHERE id='{cancelled_session['id']}'")
time_until_session = (experiment_session_start - datetime.now(timezone.utc)).total_seconds()
if time_until_session > 0:
    time.sleep(time_until_session + 0.1)
standard_session = experiment_sessions[standard_class]
compact_session = experiment_sessions[compact_class]
standard_flow, compact_flow = f"experiment-standard-{suffix}", f"experiment-compact-{suffix}"
teacher_standard_assignment, _ = ok('GET', f"/experiments/teacher/active?classId={standard_class}", token=teacher_token)
teacher_compact_assignment, _ = ok('GET', f"/experiments/teacher/active?classId={compact_class}", token=teacher_token)
standard_exposure, _ = ok('POST', '/experiments/teacher/exposures', {
    'experimentId': experiment['id'], 'lessonSessionId': standard_session['id'], 'flowId': standard_flow,
}, teacher_token)
standard_exposure_retry, _ = ok('POST', '/experiments/teacher/exposures', {
    'experimentId': experiment['id'], 'lessonSessionId': standard_session['id'], 'flowId': standard_flow,
}, teacher_token)
compact_exposure, _ = ok('POST', '/experiments/teacher/exposures', {
    'experimentId': experiment['id'], 'lessonSessionId': compact_session['id'], 'flowId': compact_flow,
}, teacher_token)
attendance_guide_before_experiment, _ = ok('POST', '/onboarding/steps/teacher-attendance', {'action': 'verify'}, teacher_token)
standard_attendance, _ = ok('POST', f"/teacher/sessions/{standard_session['id']}/attendance", {
    'records': [{'studentId': experiment_student_by_class[standard_class]['id'], 'status': 'PRESENT'}],
}, teacher_token)
compact_attendance, _ = ok('POST', f"/teacher/sessions/{compact_session['id']}/attendance", {
    'records': [{'studentId': experiment_student_by_class[compact_class]['id'], 'status': 'PRESENT'}],
}, teacher_token)
standard_completion, _ = ok('POST', f"/teacher/sessions/{standard_session['id']}/close", {}, teacher_token)
compact_completion, _ = ok('POST', f"/teacher/sessions/{compact_session['id']}/close", {}, teacher_token)
wrong_role_experiment_status, _, _, _ = call('GET', '/experiments/admin', token=teacher_token)
second_store_experiments, _ = ok('GET', '/experiments/admin', token=secondary_admin, base_url=secondary_base)
ok('POST', '/events', {'events': [
    {'name': 'classroom_open', 'sessionId': standard_flow, 'props': {'rosterSize': 1}},
    {'name': 'classroom_attendance_saved', 'sessionId': standard_flow, 'props': {'rosterSize': 1}},
    {'name': 'classroom_completed', 'sessionId': standard_flow, 'props': {'durationSeconds': 42, 'rosterSize': 1, 'consumedCredits': 1, 'noValidCredits': 0}},
    {'name': 'classroom_open', 'sessionId': compact_flow, 'props': {'rosterSize': 1}},
    {'name': 'classroom_attendance_saved', 'sessionId': compact_flow, 'props': {'rosterSize': 1}},
    {'name': 'classroom_completed', 'sessionId': compact_flow, 'props': {'durationSeconds': 30, 'rosterSize': 1, 'consumedCredits': 1, 'noValidCredits': 0}},
]}, teacher_token)
experiment_list, _ = ok('GET', '/experiments/admin', token=admin)
experiment_result = next(row for row in experiment_list['items'] if row['id'] == experiment['id'])
metrics_by_variant = {row['variant']: row for row in experiment_result['metrics']}
check(invalid_experiment_status == 400 and invalid_experiment.get('code') == 'EXPERIMENT_CLASS_INVALID' and
      active_conflict_status == 409 and active_conflict.get('code') == 'EXPERIMENT_ALREADY_ACTIVE' and
      len(experiment['assignments']) == 2 and {row['variant'] for row in experiment['assignments']} == {'STANDARD', 'COMPACT'} and
      teacher_standard_assignment['assignment']['variant'] == 'STANDARD' and teacher_compact_assignment['assignment']['variant'] == 'COMPACT' and
      standard_exposure['recorded'] and standard_exposure_retry['recorded'] and standard_exposure_retry['idempotent'] and compact_exposure['recorded'] and
      standard_attendance['changed'] == 1 and compact_attendance['changed'] == 1 and
      len(standard_completion['creditResults']) == 1 and standard_completion['creditResults'][0]['status'] == 'CONSUMED' and
      len(compact_completion['creditResults']) == 1 and compact_completion['creditResults'][0]['status'] == 'CONSUMED' and
      wrong_role_experiment_status == 403 and second_store_experiments['items'] == [] and
      metrics_by_variant['STANDARD']['completedFlows'] == 1 and metrics_by_variant['STANDARD']['medianDurationSeconds'] == 42 and
      metrics_by_variant['COMPACT']['completedFlows'] == 1 and metrics_by_variant['COMPACT']['medianDurationSeconds'] == 30 and
      all(row['scheduledSessions'] == 1 and row['completedSessions'] == 1 and row['attended'] == 1 and
          row['attendanceDenominator'] == 1 and row['attendanceRate'] == 1 and row['consumedCredits'] == 1 and
          row['noValidCredits'] == 0 and row['creditCoverageRate'] == 1 for row in metrics_by_variant.values()) and
      experiment_result['evidence'] == 'INSUFFICIENT',
      'classroom experiment balances cohorts and joins exposure metrics to actual attendance and consumed-credit records with a low-sample warning')
finished_experiment, _ = ok('POST', f"/experiments/admin/{experiment['id']}/finish", {}, admin)
after_experiment, _ = ok('GET', f"/experiments/teacher/active?classId={standard_class}", token=teacher_token)
check(finished_experiment['status'] == 'COMPLETED' and after_experiment['assignment'] is None,
      'finishing an experiment stops new teacher exposures while preserving its result rows')

teacher_guide, _ = ok('GET', '/onboarding/progress', token=teacher_token)
admin_guide, _ = ok('GET', '/onboarding/progress', token=admin)
reviewed, _ = ok('POST', '/onboarding/steps/teacher-workbench', {'action': 'review'}, teacher_token)
wrong_review_status, wrong_review, _, _ = call('POST', '/onboarding/steps/teacher-workbench', {'action': 'verify'}, teacher_token)
wrong_role_status, _, _, _ = call('POST', '/onboarding/steps/teacher-workbench', {'action': 'review'}, admin)
verified_attendance, _ = ok('POST', '/onboarding/steps/teacher-attendance', {'action': 'verify'}, teacher_token)
verified_package, _ = ok('POST', '/onboarding/steps/admin-packages', {'action': 'verify'}, admin)
check(teacher_guide['version'] == 2 and admin_guide['version'] == 2 and reviewed['status'] == 'REVIEWED' and
      wrong_review_status == 400 and wrong_review['code'] == 'ONBOARDING_STEP_INVALID' and wrong_role_status == 400 and
      attendance_guide_before_experiment['verified'] is False and verified_attendance['verified'] is True and verified_package['verified'] is True,
      'guide reading, actual-evidence checks, and role isolation behave truthfully')

catalog, _ = ok('GET', f"/models?forStudent={student['id']}", token=teacher_token)
model = next((item for item in catalog['items'] if item['id'] == 'mw-1218053'), None)
check(bool(model and model['status'] == 'LISTED' and model['price'] == 20),
      'isolated synthetic catalog fixture is listed with its configured price')
flow_id = f'v2-flow-{suffix}'
ok('POST', '/events', {'events': [
    {'schemaVersion': 2, 'name': 'shop_open', 'sessionId': flow_id, 'studentId': student['id'], 'ts': now.isoformat(), 'props': {'email': 'child@example.test', 'taskId': 'private-order-id'}},
    {'schemaVersion': 2, 'name': 'shop_search', 'sessionId': flow_id, 'props': {'q': '13800138000', 'results': 0}},
    {'schemaVersion': 2, 'name': 'redeem_submit', 'sessionId': flow_id, 'modelId': model['id'], 'studentId': student['id'], 'props': {'total': 20, 'withBase': False, 'qty': 1, 'taskId': 'private-order-id'}},
]}, teacher_token)
secondary_flow_id = f'v2-secondary-flow-{suffix}'
ok('POST', '/events', {'events': [
    {'schemaVersion': 2, 'name': 'shop_open', 'sessionId': secondary_flow_id, 'ts': now.isoformat(), 'props': {}},
]}, secondary_admin, base_url=secondary_base)
events_csv, _ = ok('GET', '/admin/analytics/export?type=events', token=admin)
event_rows = list(csv.DictReader(io.StringIO(events_csv.lstrip('\ufeff'))))
flow_rows = [row for row in event_rows if row['流程ID'] == flow_id]
by_name = {row['事件']: row for row in flow_rows}
check(len(flow_rows) == 3 and all(row['版本'] == '2' for row in flow_rows) and by_name['shop_open']['学生'] == '' and
      json.loads(by_name['shop_open']['参数']) == {} and json.loads(by_name['shop_search']['参数']) == {'results': 0} and
      'taskId' not in by_name['redeem_submit']['参数'] and student['id'] not in events_csv,
      'behavior events version the contract and omit student, client-time, contact, and order identifiers')
ok('POST', '/points/grants', {
    'studentIds': [student['id']], 'direction': 'ADD', 'amount': 100, 'reason': '心愿兑换测试奖励',
}, teacher_token, extra={'idempotency-key': f'wishlist-points-{suffix}'})
favorite, _ = ok('POST', '/wishlist', {'studentId': student['id'], 'modelId': model['id']}, teacher_token)
ok('POST', f"/wishlist/{favorite['id']}/goal", None, teacher_token)
favorite_evidence, _ = ok('POST', '/onboarding/steps/teacher-favorite', {'action': 'verify'}, teacher_token)
goal_evidence, _ = ok('POST', '/onboarding/steps/teacher-goal', {'action': 'verify'}, teacher_token)
check(favorite_evidence['verified'] is True and goal_evidence['verified'] is True,
      'teacher wishlist and goal lessons verify from the respective business actions')
wishlist, _ = ok('GET', f"/wishlist?studentId={student['id']}", token=teacher_token)
goal = next(item for item in wishlist['items'] if item['id'] == favorite['id'])
check(goal['isGoal'] is True and goal['price'] == 20 and goal['gap'] == 0 and wishlist['available'] == 100,
      'student wish goal shows real wallet balance, price, and affordability')
quote, _ = ok('POST', '/quotes', {
    'studentId': student['id'], 'handleModelId': model['id'], 'quantity': 1,
}, teacher_token)
task_body = {'studentId': student['id'], 'handleModelId': model['id'], 'handleColor': 'red', 'quantity': 1, 'expectedTotal': quote['total']}
order_key = {'idempotency-key': f'wish-redemption-{suffix}'}
redemption_rollback_sql = (
    f"SELECT (SELECT COUNT(*) FROM print_tasks WHERE store_id='main' AND student_id='{student['id']}') AS tasks, "
    f"(SELECT COUNT(*) FROM point_ledger WHERE user_id='{student['id']}' AND kind='HOLD') AS holds, "
    f"(SELECT COUNT(*) FROM audit_logs WHERE actor_id='{teacher['id']}' AND action='task.create') AS audits, "
    f"COALESCE((SELECT balance FROM wallets WHERE user_id='{student['id']}'),0) AS balance, "
    f"COALESCE((SELECT held FROM wallets WHERE user_id='{student['id']}'),0) AS held;"
)
redemption_rollback_baseline = d1_rows(redemption_rollback_sql)
d1(f"CREATE TRIGGER fail_redemption_event_for_test BEFORE INSERT ON task_events "
   f"WHEN NEW.actor_id='{teacher['id']}' AND NEW.from_status IS NULL AND NEW.to_status='QUEUED' "
   "BEGIN SELECT RAISE(ABORT,'injected redemption event failure'); END;")
redemption_failure_status, _, _, _ = call('POST', '/tasks', task_body, teacher_token,
                                          {'idempotency-key': f'redemption-rollback-{suffix}'})
d1('DROP TRIGGER fail_redemption_event_for_test;')
redemption_rollback_after = d1_rows(redemption_rollback_sql)
check(redemption_failure_status >= 500 and redemption_rollback_after == redemption_rollback_baseline,
      f"failed redemption task-event write rolls back task, point hold, audit, and wallet "
      f"(status={redemption_failure_status}, unchanged={redemption_rollback_after == redemption_rollback_baseline})")
order_status, order, _, _ = call('POST', '/tasks', task_body, teacher_token, order_key)
order_retry_status, order_retry, _, order_retry_headers = call('POST', '/tasks', task_body, teacher_token, order_key)
changed_order_status, changed_order, _, _ = call('POST', '/tasks', {**task_body, 'quantity': 2}, teacher_token, order_key)
teacher_orders, _ = ok('GET', '/tasks?status=QUEUED', token=teacher_token)
check(teacher_orders.get('timezone') == 'Asia/Shanghai', 'teacher order list includes the store timezone for mobile timestamps')
reserved_wallet, _ = ok('GET', f"/wallet?studentId={student['id']}", token=teacher_token)
check(order_status == 200 and order['status'] == 'QUEUED' and order_retry_status == 200 and order_retry['id'] == order['id'] and
      order_retry_headers.get('x-idempotent-replay') == '1' and changed_order_status == 409 and changed_order['code'] == 'IDEMPOTENCY_CONFLICT' and
      reserved_wallet['available'] == 80 and reserved_wallet['held'] == 0,
      'wish redemption captures real points on order once and rejects changed-payload replay')
issue_key = f'mini-issue-{suffix}'
issue_body = {'type': 'BROKEN', 'description': '隔离集成测试反馈'}
issue_status, issue, _, _ = call('POST', f"/tasks/{order['id']}/issues", issue_body, teacher_token,
                                {'idempotency-key': issue_key})
issue_retry_status, issue_retry, _, issue_retry_headers = call(
    'POST', f"/tasks/{order['id']}/issues", issue_body, teacher_token, {'idempotency-key': issue_key})
issue_detail, _ = ok('GET', f"/tasks/{order['id']}", token=teacher_token)
check(issue_detail.get('timezone') == 'Asia/Shanghai', 'teacher order detail includes the store timezone for progress timestamps')
issue_count = d1_rows(f"SELECT COUNT(*) AS n FROM issues WHERE task_id='{order['id']}' AND reporter_id='{teacher['id']}';")[0]['n']
check(issue_status == 200 and issue_retry_status == 200 and issue_retry.get('id') == issue.get('id') and
      issue_retry_headers.get('x-idempotent-replay') == '1' and issue_count == 1 and
      len(issue_detail.get('issues', [])) == 1,
      'delivery issue retry replays the original response without duplicate issue records')
cancel_rollback_sql = (
    f"SELECT (SELECT status FROM print_tasks WHERE id='{order['id']}' AND store_id='main') AS status, "
    f"COALESCE((SELECT balance FROM wallets WHERE user_id='{student['id']}'),0) AS balance, "
    f"COALESCE((SELECT held FROM wallets WHERE user_id='{student['id']}'),0) AS held, "
    f"(SELECT COUNT(*) FROM point_ledger WHERE task_id='{order['id']}' AND kind='REFUND') AS refunds, "
    f"(SELECT COUNT(*) FROM audit_logs WHERE actor_id='{teacher['id']}' AND entity_id='{order['id']}' AND action='task.cancel') AS audits;"
)
cancel_rollback_baseline = d1_rows(cancel_rollback_sql)
d1(f"CREATE TRIGGER fail_cancel_event_for_test BEFORE INSERT ON task_events "
   f"WHEN NEW.actor_id='{teacher['id']}' AND NEW.to_status='CANCELLED' "
   "BEGIN SELECT RAISE(ABORT,'injected task cancellation event failure'); END;")
cancel_failure_status, _, _, _ = call('POST', f"/tasks/{order['id']}/cancel", {'reason': '取消回滚故障注入'}, teacher_token)
d1('DROP TRIGGER fail_cancel_event_for_test;')
cancel_rollback_after = d1_rows(cancel_rollback_sql)
check(cancel_failure_status >= 500 and cancel_rollback_after == cancel_rollback_baseline,
      f"failed cancellation event rolls back task and point release "
      f"(status={cancel_failure_status}, unchanged={cancel_rollback_after == cancel_rollback_baseline})")
cancelled, _ = ok('POST', f"/tasks/{order['id']}/cancel", {'reason': '隔离集成取消'}, teacher_token)
released_wallet, _ = ok('GET', f"/wallet?studentId={student['id']}", token=teacher_token)
order_detail, _ = ok('GET', f"/tasks/{order['id']}", token=teacher_token)
check(cancelled['cancelled'] is True and order_detail['task']['status'] == 'CANCELLED' and
      released_wallet['available'] == 100 and released_wallet['held'] == 0,
      'cancelled synthetic order refunds points captured at order time')

attendance_rollback_sql = (
    f"SELECT (SELECT status FROM lesson_sessions WHERE id='{session['id']}' AND store_id='main') AS session_status, "
    f"(SELECT attendance_status FROM lesson_roster WHERE lesson_session_id='{session['id']}' AND student_id='{student['id']}' AND store_id='main') AS attendance_status, "
    f"(SELECT COUNT(*) FROM attendance_changes WHERE lesson_session_id='{session['id']}' AND store_id='main') AS changes, "
    f"(SELECT COUNT(*) FROM audit_logs WHERE entity_id='{session['id']}' AND action='lesson.attendance_recorded') AS audits, "
    f"(SELECT COUNT(*) FROM domain_events WHERE entity_id='{session['id']}' AND type='attendance.recorded' AND store_id='main') AS events;"
)
attendance_rollback_before = d1_rows(attendance_rollback_sql)
d1(f"CREATE TRIGGER fail_attendance_event_for_test BEFORE INSERT ON domain_events "
   f"WHEN NEW.type='attendance.recorded' AND NEW.entity_id='{session['id']}' "
   "BEGIN SELECT RAISE(ABORT,'injected attendance event failure'); END;")
attendance_failure_status, _, _, _ = call('POST', f"/teacher/sessions/{session['id']}/attendance", {
    'records': [{'studentId': student['id'], 'status': 'PRESENT'}],
}, teacher_token)
d1('DROP TRIGGER fail_attendance_event_for_test;')
attendance_rollback_after = d1_rows(attendance_rollback_sql)
check(attendance_failure_status >= 500 and attendance_rollback_after == attendance_rollback_before,
      f"failed attendance event rolls back roster, session, history, audit, and domain event "
      f"(status={attendance_failure_status}, unchanged={attendance_rollback_after == attendance_rollback_before})")
attendance, _ = ok('POST', f"/teacher/sessions/{session['id']}/attendance", {
    'records': [{'studentId': student['id'], 'status': 'PRESENT'}],
}, teacher_token)
check(attendance['changed'] == 1, 'teacher records actual attendance from the roster')
attendance_record_counts_sql = (
    f"SELECT "
    f"(SELECT COUNT(*) FROM attendance_changes WHERE lesson_session_id='{session['id']}' AND store_id='main' AND student_id='{student['id']}') AS changes, "
    f"(SELECT COUNT(*) FROM audit_logs WHERE entity_id='{session['id']}' AND action='lesson.attendance_recorded') AS audits, "
    f"(SELECT COUNT(*) FROM domain_events WHERE entity_id='{session['id']}' AND type='attendance.recorded' AND store_id='main') AS events;"
)
attendance_record_counts_before_retry = d1_rows(attendance_record_counts_sql)
attendance_retry, _ = ok('POST', f"/teacher/sessions/{session['id']}/attendance", {
    'records': [{'studentId': student['id'], 'status': 'PRESENT'}],
}, teacher_token)
attendance_record_counts_after_retry = d1_rows(attendance_record_counts_sql)
check(attendance_retry['changed'] == 0 and attendance_record_counts_after_retry == attendance_record_counts_before_retry,
      'replayed attendance status is a no-op without duplicate history, audit, or event')
attendance_evidence, _ = ok('POST', '/onboarding/steps/teacher-attendance', {'action': 'verify'}, teacher_token)
check(attendance_evidence['verified'] is True, 'teacher attendance guide verifies after an actual attendance change')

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
      f'completed classroom retry does not debit another credit (actual: {repeat_close})')
attendance_rollback_sql = (
    f"SELECT (SELECT attendance_status FROM lesson_roster WHERE lesson_session_id='{session['id']}' AND store_id='main' AND student_id='{student['id']}') AS attendance, "
    f"(SELECT status||':'||COALESCE(credit_ledger_id,'') FROM lesson_credit_outcomes WHERE lesson_session_id='{session['id']}' AND store_id='main' AND student_id='{student['id']}') AS outcome, "
    f"(SELECT version FROM course_packages WHERE id='{package['id']}' AND store_id='main') AS package_version, "
    f"(SELECT COALESCE(SUM(credits_delta),0) FROM course_credit_ledger WHERE package_id='{package['id']}') AS balance, "
    f"(SELECT COUNT(*) FROM course_credit_ledger WHERE package_id='{package['id']}' AND kind='REVERSAL') AS reversals, "
    f"(SELECT COUNT(*) FROM attendance_changes WHERE lesson_session_id='{session['id']}' AND store_id='main' AND student_id='{student['id']}') AS changes, "
    f"(SELECT COUNT(*) FROM audit_logs WHERE actor_id='{setup['id']}' AND entity_id='{session['id']}' AND action='lesson.attendance_corrected' "
    f"AND json_extract(detail_json,'$.studentId')='{student['id']}') AS audits, "
    f"(SELECT COUNT(*) FROM domain_events WHERE store_id='main' AND entity_id='{session['id']}' AND student_id='{student['id']}' AND type='attendance.corrected') AS events;"
)
attendance_rollback_baseline = d1_rows(attendance_rollback_sql)
d1(f"CREATE TRIGGER fail_attendance_event_for_test BEFORE INSERT ON domain_events "
   f"WHEN NEW.type='attendance.corrected' AND NEW.actor_id='{setup['id']}' "
   "BEGIN SELECT RAISE(ABORT,'injected attendance correction event failure'); END;")
attendance_failure_status, _, _, _ = call('POST', f"/admin/sessions/{session['id']}/attendance-corrections", {
    'studentId': student['id'], 'status': 'ABSENT', 'reason': '更正回滚故障注入',
}, admin, extra={'idempotency-key': f'attendance-correction-{suffix}-rollback'})
d1('DROP TRIGGER fail_attendance_event_for_test;')
attendance_rollback_after = d1_rows(attendance_rollback_sql)
check(attendance_failure_status >= 500 and attendance_rollback_after == attendance_rollback_baseline,
      f"failed attendance-correction event rolls back attendance and credit reversal "
      f"(status={attendance_failure_status}, unchanged={attendance_rollback_after == attendance_rollback_baseline})")
corrected_absent, _ = ok('POST', f"/admin/sessions/{session['id']}/attendance-corrections", {
    'studentId': student['id'], 'status': 'ABSENT', 'reason': '隔离集成纠错测试',
}, admin, extra={'idempotency-key': f'attendance-correction-{suffix}-absent'})
check(corrected_absent['changed'] is True, 'admin correction reverses the completed lesson debit')
corrected_present, _ = ok('POST', f"/admin/sessions/{session['id']}/attendance-corrections", {
    'studentId': student['id'], 'status': 'PRESENT', 'reason': '隔离集成恢复测试',
}, admin, extra={'idempotency-key': f'attendance-correction-{suffix}-present'})
check(corrected_present['changed'] is True, 'admin correction restores attendance with one audited debit')
corrected_profile, _ = ok('GET', f"/admin/courses/students/{student['id']}", token=admin)
corrected_package = next(item for item in corrected_profile['packages'] if item['id'] == package['id'])
correction_entries = [item for item in corrected_profile['ledger'] if item['referenceType'] == 'attendance_correction']
check(corrected_package['balance'] == 2 and sum(item['kind'] == 'REVERSAL' for item in corrected_profile['ledger']) == 1 and
      sum(item['kind'] == 'ADJUSTMENT' for item in correction_entries) == 1,
      'attendance corrections reconcile package balance and append one reversal plus one adjustment')
teacher_course_status, _, _, _ = call('GET', f"/admin/courses/students/{student['id']}", token=teacher_token)
check(teacher_course_status == 403, 'teacher cannot read package balances or payment records')

default_settings, _ = ok('GET', '/admin/settings', token=admin)
check(default_settings['chargeMakeupLessonCredits'] is True and
      default_settings['chargeExcusedLessonCredits'] is False and
      default_settings['chargeAbsentLessonCredits'] is False,
      'course-credit policy has an explicit non-punitive default')

def complete_with_attendance(status, hours_ago):
    starts_at = now - timedelta(hours=hours_ago)
    lesson, _ = ok('POST', '/admin/sessions', {
        'classId': klass['id'], 'startsAt': starts_at.isoformat(),
        'endsAt': (starts_at + timedelta(minutes=45)).isoformat(), 'source': 'EXTRA',
    }, admin)
    ok('POST', f"/teacher/sessions/{lesson['id']}/attendance", {
        'records': [{'studentId': student['id'], 'status': status}],
    }, teacher_token)
    closed, _ = ok('POST', f"/teacher/sessions/{lesson['id']}/close", None, teacher_token)
    return lesson, next(item for item in closed['creditResults'] if item['studentId'] == student['id'])

excused_lesson, excused_result = complete_with_attendance('EXCUSED', 3)
absent_lesson, absent_result = complete_with_attendance('ABSENT', 5)
default_policy_profile, _ = ok('GET', f"/admin/courses/students/{student['id']}", token=admin)
default_policy_balance = next(item['balance'] for item in default_policy_profile['packages'] if item['id'] == package['id'])
check(excused_result['status'] == 'NOT_ATTENDED' and absent_result['status'] == 'NOT_ATTENDED' and
      default_policy_balance == 2 and not any(item['kind'] in ('CONSUME', 'ADJUSTMENT') and
          item['referenceId'] in (excused_lesson['id'], absent_lesson['id']) for item in default_policy_profile['ledger']),
      'default excused and absent rules save outcomes without consuming course credits')

absent_charge_settings, _ = ok('PUT', '/admin/settings', {'chargeAbsentLessonCredits': True}, admin)
absent_retry, _ = ok('POST', f"/teacher/sessions/{absent_lesson['id']}/close", None, teacher_token)
metrics_before_policy_billed_absence, _ = ok('GET', '/admin/analytics/lessons?days=7', token=admin)
charged_absent_lesson, charged_absent_result = complete_with_attendance('ABSENT', 7)
metrics_after_policy_billed_absence, _ = ok('GET', '/admin/analytics/lessons?days=7', token=admin)
charged_absent_profile, _ = ok('GET', f"/admin/courses/students/{student['id']}", token=admin)
charged_absent_balance = next(item['balance'] for item in charged_absent_profile['packages'] if item['id'] == package['id'])
check(absent_charge_settings['chargeAbsentLessonCredits'] is True and
      absent_retry['creditResults'][0]['status'] == 'NOT_ATTENDED' and
      charged_absent_result['status'] == 'CONSUMED' and charged_absent_balance == 1,
      'administrator can enable absence billing for future lessons without back-charging history')
check(metrics_after_policy_billed_absence['counts']['policyBilledNonAttendanceCredits'] == metrics_before_policy_billed_absence['counts']['policyBilledNonAttendanceCredits'] + 1 and
      metrics_after_policy_billed_absence['counts']['consumedCredits'] == metrics_before_policy_billed_absence['counts']['consumedCredits'] and
      metrics_after_policy_billed_absence['rates']['creditDecisionCount'] == metrics_before_policy_billed_absence['rates']['creditDecisionCount'],
      'policy-billed absence is reported separately and excluded from effective lesson consumption and coverage')
ok('PUT', '/admin/settings', {'chargeAbsentLessonCredits': False}, admin)
charged_absent_retry, _ = ok('POST', f"/teacher/sessions/{charged_absent_lesson['id']}/close", None, teacher_token)
reversed_absence, _ = ok('POST', f"/admin/sessions/{charged_absent_lesson['id']}/attendance-corrections", {
    'studentId': student['id'], 'status': 'EXCUSED', 'reason': '纠正为请假并冲正配置课时',
}, admin, extra={'idempotency-key': f'absence-correction-{suffix}'})
post_absence_correction, _ = ok('GET', f"/admin/courses/students/{student['id']}", token=admin)
post_absence_balance = next(item['balance'] for item in post_absence_correction['packages'] if item['id'] == package['id'])
check(charged_absent_retry['creditResults'][0]['status'] == 'ALREADY_RECORDED' and
      reversed_absence['creditStatus'] == 'REVERSED' and post_absence_balance == 2,
      'completed lesson retry uses its saved policy and correcting a billable absence reverses one debit')

ok('PUT', '/admin/settings', {'chargeMakeupLessonCredits': False}, admin)
free_makeup_lesson, free_makeup_result = complete_with_attendance('MAKEUP', 9)
free_makeup_retry, _ = ok('POST', f"/teacher/sessions/{free_makeup_lesson['id']}/close", None, teacher_token)
free_makeup_profile, _ = ok('GET', f"/admin/courses/students/{student['id']}", token=admin)
free_makeup_balance = next(item['balance'] for item in free_makeup_profile['packages'] if item['id'] == package['id'])
check(free_makeup_result['status'] == 'NOT_ATTENDED' and free_makeup_retry['creditResults'][0]['status'] == 'NOT_ATTENDED' and
      free_makeup_balance == 2,
      'administrator can configure makeups as non-billable and retries keep the saved policy')
ok('PUT', '/admin/settings', {'chargeMakeupLessonCredits': True}, admin)

ok('PUT', '/admin/settings', {'chargeExcusedLessonCredits': True}, admin)
charged_excused_lesson, charged_excused_result = complete_with_attendance('EXCUSED', 11)
charged_excused_profile, _ = ok('GET', f"/admin/courses/students/{student['id']}", token=admin)
charged_excused_balance = next(item['balance'] for item in charged_excused_profile['packages'] if item['id'] == package['id'])
ok('PUT', '/admin/settings', {'chargeExcusedLessonCredits': False}, admin)
reversed_excuse, _ = ok('POST', f"/admin/sessions/{charged_excused_lesson['id']}/attendance-corrections", {
    'studentId': student['id'], 'status': 'ABSENT', 'reason': '纠正为缺课并冲正请假课时',
}, admin, extra={'idempotency-key': f'excused-correction-{suffix}'})
post_excuse_correction, _ = ok('GET', f"/admin/courses/students/{student['id']}", token=admin)
post_excuse_balance = next(item['balance'] for item in post_excuse_correction['packages'] if item['id'] == package['id'])
check(charged_excused_result['status'] == 'CONSUMED' and charged_excused_balance == 1 and
      reversed_excuse['creditStatus'] == 'REVERSED' and post_excuse_balance == 2,
      'administrator can enable excuse billing and attendance correction reverses by the saved session policy')

future_session, _ = ok('POST', '/admin/sessions', {
    'classId': klass['id'], 'startsAt': (now + timedelta(hours=1)).isoformat(),
    'endsAt': (now + timedelta(hours=2)).isoformat(), 'source': 'SCHEDULE',
}, admin)
future_status, future_error, _, _ = call('POST', f"/teacher/sessions/{future_session['id']}/attendance", {
    'records': [{'studentId': student['id'], 'status': 'ABSENT'}],
}, teacher_token)
check(future_status == 409 and future_error['code'] == 'FUTURE_LESSON',
      'teacher cannot mark a student absent before a future lesson starts')
future_leave, _ = ok('POST', f"/teacher/sessions/{future_session['id']}/attendance", {
    'records': [{'studentId': student['id'], 'status': 'EXCUSED', 'note': '家长提前报请假'}],
}, teacher_token)
future_unleave, _ = ok('POST', f"/teacher/sessions/{future_session['id']}/attendance", {
    'records': [{'studentId': student['id'], 'status': 'UNCONFIRMED'}],
}, teacher_token)
future_leave_state = d1(
    "SELECT CASE WHEN s.status='SCHEDULED' AND r.attendance_status='UNCONFIRMED' AND "
    "(SELECT COUNT(*) FROM attendance_changes WHERE lesson_session_id=s.id AND student_id='{}' AND to_status IN ('EXCUSED','UNCONFIRMED'))=2 "
    "THEN 'PASS' ELSE 'FAIL' END AS result FROM lesson_sessions s JOIN lesson_roster r ON r.lesson_session_id=s.id "
    "WHERE s.id='{}' AND r.student_id='{}';".format(student['id'], future_session['id'], student['id']))
check(future_leave['changed'] == 1 and future_unleave['changed'] == 1 and 'PASS' in future_leave_state,
      'teacher can record and revoke a future student leave without starting the lesson or consuming credit')
future_again_status, future_again_error, _, _ = call('POST', f"/teacher/sessions/{future_session['id']}/attendance", {
    'records': [{'studentId': student['id'], 'status': 'ABSENT'}],
}, teacher_token)
check(future_again_status == 409 and future_again_error['code'] == 'FUTURE_LESSON',
      'future leave permission does not allow premature attendance or absence')

makeup_session, _ = ok('POST', '/admin/sessions', {
    'classId': klass['id'], 'startsAt': (now - timedelta(minutes=20)).isoformat(),
    'endsAt': (now - timedelta(minutes=10)).isoformat(), 'source': 'MAKEUP',
}, admin)
ok('POST', f"/teacher/sessions/{makeup_session['id']}/attendance", {
    'records': [{'studentId': student['id'], 'status': 'MAKEUP'}],
}, teacher_token)
makeup_close, _ = ok('POST', f"/teacher/sessions/{makeup_session['id']}/close", None, teacher_token)
makeup_result = next(item for item in makeup_close['creditResults'] if item['studentId'] == student['id'])
makeup_profile, _ = ok('GET', f"/admin/courses/students/{student['id']}", token=admin)
makeup_balance = next(item['balance'] for item in makeup_profile['packages'] if item['id'] == package['id'])
check(makeup_result['status'] == 'CONSUMED' and makeup_balance == 1,
      'makeup attendance consumes one valid credit and leaves the ordinary correction history intact')

missed_session, _ = ok('POST', '/admin/sessions', {
    'classId': klass['id'], 'startsAt': (now - timedelta(hours=3)).isoformat(),
    'endsAt': (now - timedelta(hours=2)).isoformat(), 'source': 'EXTRA',
}, admin)
ok('POST', f"/teacher/sessions/{missed_session['id']}/attendance", {
    'records': [{'studentId': student['id'], 'status': 'EXCUSED', 'note': '隔离测试请假'}],
}, teacher_token)
ok('POST', f"/teacher/sessions/{missed_session['id']}/close", None, teacher_token)
ok('PUT', '/admin/settings', {'chargeMakeupLessonCredits': False}, admin)
linked_makeup_body = {
    'studentId': student['id'], 'startsAt': (now + timedelta(days=1)).isoformat(),
    'endsAt': (now + timedelta(days=1, hours=1)).isoformat(), 'source': 'MAKEUP',
    'makeupForSessionId': missed_session['id'],
}
linked_makeup, _ = ok('POST', '/admin/sessions', linked_makeup_body, admin,
    extra={'idempotency-key': f'linked-makeup-{suffix}'})
duplicate_makeup_status, duplicate_makeup, _, _ = call('POST', '/admin/sessions', linked_makeup_body, admin,
    extra={'idempotency-key': f'linked-makeup-duplicate-{suffix}'})
planned_profile, _ = ok('GET', f"/admin/profiles/students/{student['id']}", token=admin)
planned_link = next(item for item in planned_profile['attendance'] if item['sessionId'] == missed_session['id'])
check(duplicate_makeup_status == 409 and duplicate_makeup['code'] == 'MAKEUP_ALREADY_SCHEDULED' and
      planned_link['makeupStatus'] == 'PLANNED' and planned_link['makeupStartsAt'] == linked_makeup_body['startsAt'],
      'a completed excused lesson links to one planned makeup and rejects a duplicate schedule')
ok('POST', f"/admin/sessions/{linked_makeup['id']}/cancel", {}, admin)
cancelled_profile, _ = ok('GET', f"/admin/profiles/students/{student['id']}", token=admin)
cancelled_link = next(item for item in cancelled_profile['attendance'] if item['sessionId'] == missed_session['id'])
check(cancelled_link['makeupStatus'] == 'CANCELLED', 'cancelling a planned makeup updates its source lesson history')
linked_makeup_body['startsAt'] = (now + timedelta(days=2)).isoformat()
linked_makeup_body['endsAt'] = (now + timedelta(days=2, hours=1)).isoformat()
completed_linked_makeup, _ = ok('POST', '/admin/sessions', linked_makeup_body, admin,
    extra={'idempotency-key': f'linked-makeup-rebook-{suffix}'})
d1("UPDATE lesson_sessions SET starts_at='{}',ends_at='{}' WHERE id='{}' AND store_id='main';".format(
    (now - timedelta(minutes=30)).isoformat(), (now - timedelta(minutes=10)).isoformat(), completed_linked_makeup['id']))
ok('POST', f"/teacher/sessions/{completed_linked_makeup['id']}/attendance", {
    'records': [{'studentId': student['id'], 'status': 'MAKEUP'}],
}, teacher_token)
ok('POST', f"/teacher/sessions/{completed_linked_makeup['id']}/close", None, teacher_token)
completed_profile, _ = ok('GET', f"/admin/profiles/students/{student['id']}", token=admin)
completed_link = next(item for item in completed_profile['attendance'] if item['sessionId'] == missed_session['id'])
check(completed_link['makeupStatus'] == 'COMPLETED', 'closing a linked makeup records completion on the source lesson profile')
ok('PUT', '/admin/settings', {'chargeMakeupLessonCredits': True}, admin)

insufficient_refund_status, insufficient_refund, _, _ = call('POST', f"/admin/courses/packages/{package['id']}/entries", {
    'kind': 'REFUND', 'creditsDelta': -2, 'amountCents': 6000, 'reason': '余额不足退款测试',
}, admin, {'idempotency-key': f'course-refund-{suffix}-too-many'})
check(insufficient_refund_status == 422 and insufficient_refund['code'] == 'INSUFFICIENT_COURSE_CREDITS',
      'refund cannot remove more course credits than the authoritative package balance')
refund_body = {'kind': 'REFUND', 'creditsDelta': -1, 'amountCents': 6000, 'reason': '剩余课时退款测试'}
refund_rollback_sql = (
    f"SELECT (SELECT status FROM course_packages WHERE id='{package['id']}' AND store_id='main') AS status, "
    f"(SELECT version FROM course_packages WHERE id='{package['id']}' AND store_id='main') AS version, "
    f"(SELECT COALESCE(SUM(credits_delta),0) FROM course_credit_ledger WHERE package_id='{package['id']}') AS balance, "
    f"(SELECT COUNT(*) FROM course_credit_ledger WHERE package_id='{package['id']}' AND kind='REFUND') AS refunds, "
    f"(SELECT COUNT(*) FROM audit_logs WHERE actor_id='{setup['id']}' AND entity_id='{package['id']}' AND action='course_credit.refund') AS audits, "
    f"(SELECT COUNT(*) FROM domain_events WHERE store_id='main' AND entity_id='{package['id']}' AND type='course.credit.refund') AS events;"
)
refund_rollback_baseline = d1_rows(refund_rollback_sql)
d1("CREATE TRIGGER fail_refund_event_for_test BEFORE INSERT ON domain_events "
   "WHEN NEW.type='course.credit.refund' "
   "BEGIN SELECT RAISE(ABORT,'injected course refund event failure'); END;")
refund_failure_status, _, _, _ = call('POST', f"/admin/courses/packages/{package['id']}/entries", refund_body, admin,
                                      {'idempotency-key': f'course-refund-{suffix}-rollback'})
d1('DROP TRIGGER fail_refund_event_for_test;')
refund_rollback_after = d1_rows(refund_rollback_sql)
check(refund_failure_status >= 500 and refund_rollback_after == refund_rollback_baseline,
      f"failed refund event write rolls back package, credit ledger, and audit "
      f"(status={refund_failure_status}, unchanged={refund_rollback_after == refund_rollback_baseline})")
refund_key = {'idempotency-key': f'course-refund-{suffix}-remaining'}
refund_status, refund, _, _ = call('POST', f"/admin/courses/packages/{package['id']}/entries", refund_body, admin, refund_key)
refund_retry_status, refund_retry, _, _ = call('POST', f"/admin/courses/packages/{package['id']}/entries", refund_body, admin, refund_key)
refunded_profile, _ = ok('GET', f"/admin/courses/students/{student['id']}", token=admin)
refunded_package = next(item for item in refunded_profile['packages'] if item['id'] == package['id'])
refund_rows = [item for item in refunded_profile['ledger'] if item['packageId'] == package['id'] and item['kind'] == 'REFUND']
check(refund_status == 201 and refund_retry_status == 201 and refund_retry['id'] == refund['id'] and
      len(refund_rows) == 1 and refund_rows[0]['creditsDelta'] == -1 and refund_rows[0]['amountCents'] == 6000 and
      refunded_package['balance'] == 0 and refunded_package['status'] == 'REFUNDED',
      'refund retry replays one ledger entry and reconciles the package to zero/refunded')

unfunded, _ = ok('POST', '/admin/accounts', {
    'login': f'unfunded-{suffix}', 'displayName': '无课时集成学生', 'role': 'STUDENT', 'classIds': [klass['id']],
}, admin)
unfunded_session, _ = ok('POST', '/admin/sessions', {
    'classId': klass['id'], 'startsAt': (now - timedelta(minutes=30)).isoformat(),
    'endsAt': (now - timedelta(minutes=5)).isoformat(), 'source': 'EXTRA',
}, admin)
ok('POST', f"/teacher/sessions/{unfunded_session['id']}/attendance", {
    'records': [
        {'studentId': student['id'], 'status': 'ABSENT'},
        {'studentId': unfunded['id'], 'status': 'PRESENT'},
    ],
}, teacher_token)
unfunded_close, _ = ok('POST', f"/teacher/sessions/{unfunded_session['id']}/close", None, teacher_token)
unfunded_result = next(item for item in unfunded_close['creditResults'] if item['studentId'] == unfunded['id'])
check(unfunded_result['status'] == 'NO_VALID_CREDITS', 'present student without an eligible package records no-credit outcome')
unfunded_enrollment, _ = ok('POST', '/admin/courses/enrollments', {
    'studentId': unfunded['id'], 'courseType': '补录课时测试', 'enrolledAt': (now - timedelta(days=1)).isoformat(),
}, admin)
unfunded_package, _ = ok('POST', '/admin/courses/packages', {
    'studentId': unfunded['id'], 'enrollmentId': unfunded_enrollment['id'], 'name': '结课后补录包',
    'purchasedCredits': 1, 'giftedCredits': 0, 'paidAmountCents': 10000,
    'purchasedAt': now.isoformat(), 'validFrom': (now - timedelta(days=1)).isoformat(), 'expiresAt': None,
}, admin, extra={'idempotency-key': f'unfunded-package-{suffix}'})
unfunded_retry, _ = ok('POST', f"/teacher/sessions/{unfunded_session['id']}/close", None, teacher_token)
unfunded_retry_result = next(item for item in unfunded_retry['creditResults'] if item['studentId'] == unfunded['id'])
unfunded_profile, _ = ok('GET', f"/admin/courses/students/{unfunded['id']}", token=admin)
balance_after_retry = next(item['balance'] for item in unfunded_profile['packages'] if item['id'] == unfunded_package['id'])
check(unfunded_retry_result['status'] == 'NO_VALID_CREDITS' and balance_after_retry == 1 and
      not any(item['kind'] == 'CONSUME' for item in unfunded_profile['ledger']),
      'later package does not retroactively debit a completed no-credit lesson')

followup_student, _ = ok('POST', '/admin/accounts', {
    'login': f'followup-{suffix}', 'displayName': '连续缺课测试学生', 'role': 'STUDENT', 'classIds': [klass['id']],
}, admin)
for days_ago in (45, 42):
    starts_at = now - timedelta(days=days_ago)
    absent_session, _ = ok('POST', '/admin/sessions', {
        'classId': klass['id'], 'startsAt': starts_at.isoformat(),
        'endsAt': (starts_at + timedelta(hours=1)).isoformat(), 'source': 'EXTRA',
    }, admin)
    ok('POST', f"/teacher/sessions/{absent_session['id']}/attendance", {
        'records': [
            {'studentId': student['id'], 'status': 'EXCUSED'},
            {'studentId': unfunded['id'], 'status': 'EXCUSED'},
            {'studentId': followup_student['id'], 'status': 'ABSENT'},
        ],
    }, teacher_token)
    ok('POST', f"/teacher/sessions/{absent_session['id']}/close", None, teacher_token)

insight_list, _ = ok('GET', '/admin/followups/insights', token=admin)
absence_insight = next(item for item in insight_list['items']
                       if item['studentId'] == followup_student['id'] and item['type'] == 'CONSECUTIVE_ABSENCE')
followup_rollback_sql = (
    f"SELECT (SELECT COUNT(*) FROM followup_records WHERE store_id='main' AND student_id='{followup_student['id']}') AS records, "
    f"(SELECT COUNT(*) FROM audit_logs WHERE actor_id='{setup['id']}' AND action='followup.created' "
    f"AND json_extract(detail_json,'$.studentId')='{followup_student['id']}') AS audits, "
    f"(SELECT COUNT(*) FROM domain_events WHERE store_id='main' AND student_id='{followup_student['id']}' AND type='followup.created') AS events;"
)
followup_rollback_baseline = d1_rows(followup_rollback_sql)
d1(f"CREATE TRIGGER fail_followup_event_for_test BEFORE INSERT ON domain_events "
   f"WHEN NEW.type='followup.created' AND NEW.actor_id='{setup['id']}' "
   "BEGIN SELECT RAISE(ABORT,'injected followup event failure'); END;")
followup_failure_status, _, _, _ = call('POST', '/admin/followups', {
    'insightId': absence_insight['id'], 'action': '跟进回滚故障注入', 'assigneeId': setup['id'],
}, admin)
d1('DROP TRIGGER fail_followup_event_for_test;')
followup_rollback_after = d1_rows(followup_rollback_sql)
check(followup_failure_status >= 500 and followup_rollback_after == followup_rollback_baseline,
      f"failed follow-up event write rolls back record and audit "
      f"(status={followup_failure_status}, unchanged={followup_rollback_after == followup_rollback_baseline})")
followup_status, followup, _, _ = call('POST', '/admin/followups', {
    'insightId': absence_insight['id'], 'action': '联系学生，了解近期上课困难并商量合适安排',
    'assigneeId': setup['id'], 'nextFollowupAt': (now + timedelta(days=2)).isoformat(),
}, admin)
duplicate_followup_status, duplicate_followup, _, _ = call('POST', '/admin/followups', {
    'insightId': absence_insight['id'], 'action': '重复创建的跟进', 'assigneeId': setup['id'],
}, admin)
open_followups, _ = ok('GET', '/admin/followups?status=OPEN', token=admin)
teacher_followup_status, _, _, _ = call('GET', '/admin/followups/insights', token=teacher_token)
waiting_followup, _ = ok('PATCH', f"/admin/followups/{followup['id']}", {'status': 'WAITING'}, admin)
missing_result_status, missing_result, _, _ = call('PATCH', f"/admin/followups/{followup['id']}", {'status': 'RESOLVED'}, admin)
resolved_followup, _ = ok('PATCH', f"/admin/followups/{followup['id']}", {
    'status': 'RESOLVED', 'result': '已联系并记录学生可接受的后续安排',
}, admin)
followup_metrics, _ = ok('GET', '/admin/followups/metrics', token=admin)
followup_audit, _ = ok('GET', '/admin/audit', token=admin)
followup_events = [item for item in followup_audit['items'] if item['entityType'] == 'followup' and item['entityId'] == followup['id']]
check(len(absence_insight['refs']) == 2 and followup_status == 201 and followup['status'] == 'OPEN' and
      duplicate_followup_status == 409 and duplicate_followup['code'] == 'FOLLOWUP_ALREADY_OPEN' and
      teacher_followup_status == 403 and
      any(item['id'] == followup['id'] and item['triggerRefs'] == absence_insight['refs'] for item in open_followups['items']),
      'two completed absences create one explainable follow-up, deny teacher access, and prevent duplicate open work')
check(waiting_followup['status'] == 'WAITING' and missing_result_status == 400 and missing_result['code'] == 'RESULT_REQUIRED' and
      resolved_followup['status'] == 'RESOLVED' and followup_metrics['total'] == 1 and followup_metrics['resolved'] == 1 and
      followup_metrics['absenceFollowupsWithFullWindow'] == 0 and '样本不足' in followup_metrics['evidence'] and
      len(followup_events) >= 3,
      'follow-up requires a result to resolve and reports insufficient outcome evidence before a full 30-day window')
resolved_timestamp = (now - timedelta(days=31)).strftime('%Y-%m-%d %H:%M:%S')
d1(f"UPDATE followup_records SET resolved_at='{resolved_timestamp}' WHERE id='{followup['id']}' AND store_id='main' AND status='RESOLVED';")
resumed_at = now - timedelta(days=20)
resumed_session, _ = ok('POST', '/admin/sessions', {
    'classId': klass['id'], 'startsAt': resumed_at.isoformat(),
    'endsAt': (resumed_at + timedelta(hours=1)).isoformat(), 'source': 'MAKEUP',
}, admin)
ok('POST', f"/teacher/sessions/{resumed_session['id']}/attendance", {
    'records': [
        {'studentId': student['id'], 'status': 'EXCUSED'},
        {'studentId': unfunded['id'], 'status': 'EXCUSED'},
        {'studentId': followup_student['id'], 'status': 'MAKEUP'},
    ],
}, teacher_token)
ok('POST', f"/teacher/sessions/{resumed_session['id']}/close", None, teacher_token)
observed_metrics, _ = ok('GET', '/admin/followups/metrics', token=admin)
check(observed_metrics['absenceFollowupsWithFullWindow'] == 1 and observed_metrics['resumedWithin30Days'] == 1 and
      '不证明因果' in observed_metrics['evidence'],
      'a completed makeup in the synthetic 30-day observation window is counted without causal claims')

csv_status, csv_body, _, csv_headers = call('GET', '/admin/analytics/export?type=classes&from=2000-01-01T00%3A00%3A00Z&to=2099-01-01T00%3A00%3A00Z', token=admin)
check(csv_status == 200 and csv_headers.get('content-type', '').startswith('text/csv') and csv_body.startswith('\ufeff学生,学号'),
      'admin analytics export returns store-scoped CSV')
ok('POST', '/points/grants', {
    'studentIds': [secondary_student['id']], 'direction': 'ADD', 'amount': 3, 'reason': '跨门店导出隔离测试',
}, secondary_admin, extra={'idempotency-key': f'foreign-export-points-{suffix}'}, base_url=secondary_base)
secondary_classes_csv, _ = ok('GET', '/admin/analytics/export?type=classes&from=2000-01-01T00%3A00%3A00Z&to=2099-01-01T00%3A00%3A00Z', token=secondary_admin, base_url=secondary_base)
check('隔离门店学生' not in csv_body and '隔离门店学生' in secondary_classes_csv,
      'class activity export excludes foreign-store students in both store runtimes')
secondary_events_csv, _ = ok('GET', '/admin/analytics/export?type=events', token=secondary_admin, base_url=secondary_base)
check(secondary_flow_id not in events_csv and secondary_flow_id in secondary_events_csv,
      'behavior event export is isolated to the current store')
main_redemptions_csv, _ = ok('GET', '/admin/analytics/export?type=redemptions', token=admin)
secondary_redemptions_csv, _ = ok('GET', '/admin/analytics/export?type=redemptions', token=secondary_admin, base_url=secondary_base)
check(foreign_task_no not in main_redemptions_csv and foreign_task_no in secondary_redemptions_csv,
      'redemption analytics export is isolated to the current store')
report_status, report_body, _, report_headers = call('GET', '/admin/reports/export', token=admin)
check(report_status == 200 and report_headers.get('content-type', '').startswith('text/csv') and report_body.startswith('\ufeff任务号,学生'),
      'admin print report export returns CSV')
secondary_report_csv, _ = ok('GET', '/admin/reports/export', token=secondary_admin, base_url=secondary_base)
check(foreign_task_no not in report_body and foreign_task_no in secondary_report_csv,
      'print report export is isolated to the current store')
invalid_status, invalid_data, _, _ = call('GET', '/admin/analytics/export?type=bad%0d%0aX-Test%3a+injected', token=admin)
check(invalid_status == 400 and invalid_data['code'] == 'INVALID_EXPORT_TYPE', 'analytics export rejects unrecognized filename type')
teacher_export_status, _, _, _ = call('GET', '/admin/analytics/export?type=classes', token=teacher_token)
check(teacher_export_status == 403, 'teacher cannot use administrator analytics export')
audit, _ = ok('GET', '/admin/audit', token=admin)
exports = [item for item in audit['items'] if item['action'] == 'data.export']
check(any(item['entityType'] == 'analytics' and 'rowCount' in json.loads(item['detail']) for item in exports) and
      any(item['entityType'] == 'print_tasks' and 'rowCount' in json.loads(item['detail']) for item in exports),
      'both successful export types leave minimal audit records')

next_class, _ = ok('POST', '/admin/classes', {'name': '换班后集成班'}, admin)
ok('PATCH', f"/admin/accounts/{student['id']}", {'classIds': [next_class['id']]}, admin)
ok('PATCH', f"/admin/accounts/{teacher['id']}", {'classIds': [next_class['id']]}, admin)
student_record, _ = ok('GET', f"/admin/profiles/students/{student['id']}", token=admin)
details_status, _, _, _ = call('PATCH', f"/admin/profiles/students/{student['id']}/details", {
    'grade': '小学三年级', 'guardianName': '集成监护人', 'guardianPhone': '13800000000', 'reason': '信息核对'
}, token=admin)
partial_details_status, _, _, _ = call('PATCH', f"/admin/profiles/students/{student['id']}/details", {
    'grade': '小学四年级', 'reason': '年级更新'
}, token=admin)
details_record, _ = ok('GET', f"/admin/profiles/students/{student['id']}", token=admin)
teacher_details_status, _, _, _ = call('PATCH', f"/admin/profiles/students/{student['id']}/details", {
    'grade': '越权更新', 'reason': '信息核对'
}, token=teacher_token)
check(details_status == 200 and partial_details_status == 200 and details_record['student']['grade'] == '小学四年级' and
      details_record['student']['guardianName'] == '集成监护人' and details_record['student']['guardianPhone'] == '13800000000' and
      details_record['student']['detailsUpdatedAt'] and teacher_details_status == 403,
      'administrator can partially update student details without overwriting other fields while teacher writes are denied')
details_audit, _ = ok('GET', '/admin/audit', token=admin)
detail_audits = [item for item in details_audit['items'] if item['action'] == 'student.profile_details.update' and item['entityId'] == student['id']]
check(bool(detail_audits) and '13800000000' not in json.dumps(detail_audits) and '集成监护人' not in json.dumps(detail_audits),
      'student detail audit records changed field names without personal values')
teacher_record, _ = ok('GET', f"/admin/profiles/teachers/{teacher['id']}", token=admin)
timeline_page_1, _ = ok('GET', f"/admin/profiles/students/{student['id']}/timeline?limit=5&offset=0", token=admin)
timeline_page_2, _ = ok('GET', f"/admin/profiles/students/{student['id']}/timeline?limit=5&offset=5", token=admin)
teacher_profile_status, _, _, _ = call('GET', f"/admin/profiles/students/{student['id']}", token=teacher_token)
teacher_timeline_status, _, _, _ = call('GET', f"/admin/profiles/students/{student['id']}/timeline", token=teacher_token)
check(any(item['id'] == next_class['id'] for item in student_record['classes']) and
      any(item['classId'] == klass['id'] and item['untilAt'] for item in student_record['memberships']) and
      any(item['classId'] == klass['id'] and item['className'] == '课时集成班' for item in student_record['attendance']),
      'class transfer preserves historic membership and lesson snapshot on the student profile')
check(any(item['id'] == next_class['id'] for item in teacher_record['classes']) and
      any(item['classId'] == klass['id'] and item['untilAt'] for item in teacher_record['history']) and
      teacher_profile_status == 403 and teacher_timeline_status == 403,
      'teacher profile retains historical class ownership while teachers remain denied from profiles and timelines')
ids_page_1 = {item['referenceId'] for item in timeline_page_1['items']}
ids_page_2 = {item['referenceId'] for item in timeline_page_2['items']}
check(timeline_page_1['total'] >= 10 and len(timeline_page_1['items']) == 5 and timeline_page_1['offset'] == 0 and
      timeline_page_2['hasPrevious'] and ids_page_1.isdisjoint(ids_page_2) and timeline_page_1['total'] == timeline_page_2['total'],
      'student profile timeline pages are store-scoped, stable, and do not repeat records')

import_class, _ = ok('POST', '/admin/classes', {'name': f'导入验证班-{suffix}'}, admin)
preview_csv = f'\ufeff学号,姓名,班级\r\nimport-{suffix},"林, 小悦",导入验证班-{suffix}\r\n{student["login"]},重复学号,\r\nmissing-{suffix},未知班学生,不存在的班'
preview_import, _ = ok('POST', '/admin/accounts/import', {'csv': preview_csv}, admin)
malformed_import_status, malformed_import, _, _ = call('POST', '/admin/accounts/import', {'csv': 'broken,"unterminated'}, admin)
too_many_rows_status, too_many_rows, _, _ = call('POST', '/admin/accounts/import', {
    'csv': 'login,name\n' + ''.join(f'import-limit-{i},姓名{i}\n' for i in range(101)),
}, admin)
oversized_csv_status, oversized_csv, _, _ = call('POST', '/admin/accounts/import', {'csv': 'x' * 1_000_001}, admin)
check(preview_import['ok'] is False and [item['line'] for item in preview_import['rows']] == [2, 3, 4] and
      preview_import['rows'][0]['name'] == '林, 小悦' and preview_import['rows'][0]['error'] is None and
      preview_import['rows'][1]['error'] == '学号重复' and '没有「不存在的班」' in preview_import['rows'][2]['error'] and
      malformed_import_status == 400 and malformed_import['code'] == 'IMPORT_CSV_INVALID' and
      too_many_rows_status == 413 and too_many_rows['code'] == 'IMPORT_ROW_LIMIT' and
      oversized_csv_status == 413 and oversized_csv['code'] == 'IMPORT_TOO_LARGE',
      'student import preview parses quoted CSV, preserves source lines, reports duplicate/class errors, and rejects malformed, oversized, and over-limit input')
imported_students, _ = ok('POST', '/admin/accounts/import', {
    'csv': f'学号,姓名,班级\nimport-{suffix},"林, 小悦",导入验证班-{suffix}', 'commit': True,
}, admin)
imported_account, _ = ok('GET', f"/admin/accounts?q=import-{suffix}", token=admin)
import_audit, _ = ok('GET', '/admin/audit', token=admin)
import_summary = [item for item in import_audit['items'] if item['action'] == 'account.import']
check(len(imported_students['created']) == 1 and 'tempPassword' not in imported_students['created'][0] and
      imported_account['items'][0]['classes'] == f'导入验证班-{suffix}' and
      any(item['entityType'] == 'users' and json.loads(item['detail']) == {'rowCount': 1} for item in import_summary),
      'student import commits rows atomically, assigns the selected class, omits passwords, and records a minimal batch audit')

# Exercise the export cap with a synthetic tenant-local dataset rather than a mocked query result.
admin_id = setup['id']
d1(f"""WITH RECURSIVE seq(x) AS (SELECT 0 UNION ALL SELECT x+1 FROM seq WHERE x<224)
INSERT INTO events (id,store_id,user_id,role,name,props_json,created_at,schema_version)
SELECT 'export-cap-'||printf('%08d',a.x*225+b.x),'main','{admin_id}','ADMIN','export_cap_fixture','{{}}','2026-11-25T12:00:00.000Z',2
FROM seq a CROSS JOIN seq b WHERE a.x*225+b.x<50001;""")
cap_status, cap_body, _, _ = call('GET', '/admin/analytics/export?type=events&from=2026-01-01T00:00:00Z&to=2027-01-01T00:00:00Z', token=admin)
cap_audit_check = d1("SELECT CASE WHEN COUNT(*)=0 THEN 'PASS' ELSE 'FAIL' END AS result FROM audit_logs WHERE action='data.export' AND entity_type='analytics' AND entity_id='events' AND detail_json LIKE '%2026-01-01%' AND detail_json LIKE '%2027-01-01%';")
check(cap_status == 413 and cap_body['code'] == 'EXPORT_TOO_LARGE' and 'PASS' in cap_audit_check,
      'analytics event export enforces its 50,000-row cap and does not audit a rejected export')

d1(f"""WITH RECURSIVE seq(x) AS (SELECT 0 UNION ALL SELECT x+1 FROM seq WHERE x<224)
INSERT INTO print_tasks (id,task_no,store_id,student_id,created_by,created_by_role,handle_model_id,handle_color,snapshot_json,quantity,handle_points,points_total,rule_version,status,status_changed_at,created_at,updated_at)
SELECT 'report-cap-'||printf('%08d',a.x*225+b.x),'REPORT-CAP-'||printf('%08d',a.x*225+b.x),'main','{student['id']}','{setup['id']}','ADMIN','mw-1218053','#D9342B','{{}}',1,0,0,1,'PENDING_REVIEW','2026-11-25T12:00:00.000Z','2026-11-25T12:00:00.000Z','2026-11-25T12:00:00.000Z'
FROM seq a CROSS JOIN seq b WHERE a.x*225+b.x<50001;""")
report_cap_status, report_cap_body, _, _ = call('GET', '/admin/reports/export?from=2026-01-01T00:00:00Z&to=2027-01-01T00:00:00Z', token=admin)
report_cap_audit_check = d1("SELECT CASE WHEN COUNT(*)=0 THEN 'PASS' ELSE 'FAIL' END AS result FROM audit_logs WHERE action='data.export' AND entity_type='print_tasks' AND detail_json LIKE '%2026-01-01%' AND detail_json LIKE '%2027-01-01%';")
check(report_cap_status == 413 and report_cap_body['code'] == 'EXPORT_TOO_LARGE' and 'PASS' in report_cap_audit_check,
      'print report export enforces its 50,000-row cap and does not audit a rejected export')

redemption_cap_status, redemption_cap_body, _, _ = call('GET', '/admin/analytics/export?type=redemptions&from=2026-01-01T00:00:00Z&to=2027-01-01T00:00:00Z', token=admin)
redemption_cap_audit_check = d1("SELECT CASE WHEN COUNT(*)=0 THEN 'PASS' ELSE 'FAIL' END AS result FROM audit_logs WHERE action='data.export' AND entity_type='analytics' AND entity_id='redemptions' AND detail_json LIKE '%2026-01-01%' AND detail_json LIKE '%2027-01-01%';")
check(redemption_cap_status == 413 and redemption_cap_body['code'] == 'EXPORT_TOO_LARGE' and 'PASS' in redemption_cap_audit_check,
      'redemption analytics export enforces its 50,000-row cap and does not audit a rejected export')

d1(f"""WITH RECURSIVE seq(x) AS (SELECT 0 UNION ALL SELECT x+1 FROM seq WHERE x<224)
INSERT INTO users (id,store_id,login,display_name,role,password_hash,password_salt,password_iter,must_change_password,created_at,updated_at)
SELECT 'class-cap-user-'||printf('%08d',a.x*225+b.x),'main','class-cap-login-'||printf('%08d',a.x*225+b.x),'导出上限学生','STUDENT','fixture','fixture',1,0,'2026-11-25T12:00:00.000Z','2026-11-25T12:00:00.000Z'
FROM seq a CROSS JOIN seq b WHERE a.x*225+b.x<50001;""")
d1(f"""WITH RECURSIVE seq(x) AS (SELECT 0 UNION ALL SELECT x+1 FROM seq WHERE x<224)
INSERT INTO point_ledger (id,user_id,kind,amount,balance_after,held_after,reason_text,actor_id,idempotency_key,created_at)
SELECT 'class-cap-'||printf('%08d',a.x*225+b.x),'class-cap-user-'||printf('%08d',a.x*225+b.x),'GRANT',1,1,0,'isolated export cap fixture','{setup['id']}','class-cap-key-'||printf('%08d',a.x*225+b.x),'2026-11-25T12:00:00.000Z'
FROM seq a CROSS JOIN seq b WHERE a.x*225+b.x<50001;""")
class_cap_status, class_cap_body, _, _ = call('GET', '/admin/analytics/export?type=classes&from=2026-01-01T00:00:00Z&to=2027-01-01T00:00:00Z', token=admin)
class_cap_audit_check = d1("SELECT CASE WHEN COUNT(*)=0 THEN 'PASS' ELSE 'FAIL' END AS result FROM audit_logs WHERE action='data.export' AND entity_type='analytics' AND entity_id='classes' AND detail_json LIKE '%2026-01-01%' AND detail_json LIKE '%2027-01-01%';")
check(class_cap_status == 413 and class_cap_body['code'] == 'EXPORT_TOO_LARGE' and 'PASS' in class_cap_audit_check,
      'class analytics export enforces its 50,000-row cap and does not audit a rejected export')

gateway_setup, _ = ok('POST', '/admin/gateways', {'name': f'文件权限测试网关-{suffix}'}, tech_session)
gateway_headers = {'authorization': 'Bearer ' + gateway_setup['token']}
other_store_command = secrets.token_hex(13).upper()
d1("INSERT OR IGNORE INTO stores(id,name,timezone) VALUES('other','隔离测试门店','UTC');")
d1("UPDATE models SET status='VALIDATING' WHERE id='mw-1218053';")
d1(f"INSERT INTO gateway_commands(id,store_id,model_id,type,payload_json,status,created_at) VALUES('{other_store_command}','other','mw-1218053','model.validate','{{}}','SENT','2026-11-25T12:00:00.000Z');")
model_handle_path = '/gateway/files/models/mw-1218053/handle.stl'
foreign_model_write, _, _, _ = call('PUT', model_handle_path, {'synthetic': 'cross-store'}, extra=gateway_headers)
d1(f"UPDATE gateway_commands SET store_id='main' WHERE id='{other_store_command}';")
authorized_model_write, authorized_model_body, _, _ = call('PUT', model_handle_path, {'synthetic': 'same-store'}, extra=gateway_headers)
d1(f"UPDATE gateway_commands SET status='DONE' WHERE id='{other_store_command}';")
completed_model_write, _, _, _ = call('PUT', model_handle_path, {'synthetic': 'completed-command'}, extra=gateway_headers)
check(foreign_model_write == 403 and authorized_model_write == 200 and bool(authorized_model_body.get('sha256')) and completed_model_write == 403,
      f'gateway model writes require a same-store active validation command (statuses {foreign_model_write}/{authorized_model_write}/{completed_model_write}, body {authorized_model_body})')

file_printer, _ = ok('POST', '/admin/printers', {
    'name': f'ACL-{suffix}', 'serial': f'ACL{suffix}', 'lanIp': '10.0.0.99', 'gatewayId': gateway_setup['id'], 'driver': 'SIMULATED',
}, tech_session)
tech_printers, _ = ok('GET', '/admin/printers', token=tech_session)
check(tech_printers.get('timezone') == 'Asia/Shanghai',
      'TECH printer status includes the store timezone for mobile telemetry labels')
file_task_id = order['id']
prepare_command = secrets.token_hex(13).upper()
d1(f"UPDATE print_tasks SET status='PREPARING',printer_id=NULL,artifact_key=NULL WHERE id='{file_task_id}' AND store_id='main';")
d1(f"INSERT INTO gateway_commands(id,store_id,gateway_id,task_id,type,payload_json,status,created_at) VALUES('{prepare_command}','main','{gateway_setup['id']}','{file_task_id}','task.prepare','{{}}','SENT','2026-11-25T12:00:00.000Z');")
cache_probe_key = f"tasks/{file_task_id}/print.3mf"
cache_probe_write, _, _, _ = call('PUT', '/gateway/files/' + cache_probe_key, {'synthetic': 'cache-control-probe'}, extra=gateway_headers)
unsupported_task_write, _, _, _ = call('PUT', '/gateway/files/' + f"tasks/{file_task_id}/cache-probe.bin", {'synthetic': 'unsupported'}, extra=gateway_headers)
d1(f"UPDATE print_tasks SET status='STARTING',printer_id='{file_printer['id']}',artifact_key='{cache_probe_key}' WHERE id='{file_task_id}' AND store_id='main';")
gateway_file_status, _, _, gateway_file_headers = call('GET', '/gateway/files/' + cache_probe_key, extra=gateway_headers)
other_gateway_setup, _ = ok('POST', '/admin/gateways', {'name': f'ACL-other-{suffix}'}, tech_session)
wrong_gateway_status, _, _, _ = call('GET', '/gateway/files/' + cache_probe_key,
    extra={'authorization': 'Bearer ' + other_gateway_setup['token']})
browser_file_status, _, _, browser_file_headers = call('GET', '/files/' + cache_probe_key, token=admin)
anonymous_gateway_status, _, _, anonymous_gateway_headers = call('GET', '/gateway/files/' + cache_probe_key)
check(cache_probe_write == 200 and unsupported_task_write == 403 and gateway_file_status == 200 and
      wrong_gateway_status == 403 and gateway_file_headers.get('cache-control') == 'no-store' and
      browser_file_status == 200 and browser_file_headers.get('cache-control') == 'no-store' and
      anonymous_gateway_status == 401 and anonymous_gateway_headers.get('cache-control') == 'no-store',
      'task artifacts require exact preparation/start state, filename, assigned Gateway, and no-store reads')
print('PASS isolated D1 migration chain and Worker API flow through course consumption')
