#!/usr/bin/env python3
"""Upgrade a V1.2 D1 fixture to the current schema without using shared data."""
import json
import shutil
import subprocess
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
API = ROOT / 'apps' / 'api'
MIGRATIONS = ROOT / 'db' / 'migrations'
OLD_TAGS = {'0001_init.sql', '0012_teacher_only_makerworld.sql', '0013_analytics.sql'}


def run(args, *, cwd=API):
    result = subprocess.run(args, cwd=cwd, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if result.returncode:
        raise RuntimeError(f"command failed ({result.returncode}): {' '.join(args)}\n{result.stdout}")
    return result.stdout


def d1(temp, *args):
    return run([
        'pnpm', 'exec', 'wrangler', 'd1', *args, 'DB', '--local',
        '--persist-to', str(temp / 'state'), '--config', str(temp / 'wrangler.jsonc'),
    ])


def result_json(output):
    start = output.find('[\n')
    if start < 0:
        raise AssertionError(f'Wrangler did not return a JSON result: {output}')
    return json.loads(output[start:])


temp = Path(tempfile.mkdtemp(prefix='taiyue-v1-upgrade-'))
try:
    migration_dir = temp / 'migrations'
    migration_dir.mkdir()
    config = {
        'name': 'taiyue-v1-upgrade-test',
        'compatibility_date': '2026-11-01',
        'd1_databases': [{
            'binding': 'DB', 'database_name': 'taiyue-v1-upgrade-test',
            'database_id': '00000000-0000-0000-0000-000000000000',
            'migrations_dir': 'migrations',
        }],
    }
    (temp / 'wrangler.jsonc').write_text(json.dumps(config), encoding='utf-8')

    all_migrations = sorted(MIGRATIONS.glob('*.sql'))
    old_migrations = [path for path in all_migrations if path.name in OLD_TAGS]
    if {path.name for path in old_migrations} != OLD_TAGS:
        raise AssertionError('V1.2 fixture must contain precisely the deployed baseline migrations 0001, 0012, and 0013')
    for path in old_migrations:
        shutil.copyfile(path, migration_dir / path.name)

    d1(temp, 'migrations', 'apply')
    seed = """
INSERT INTO users(id,store_id,login,display_name,role,status,password_hash,password_salt,password_iter,must_change_password,created_at,updated_at) VALUES
 ('v1-admin','main','legacy-admin','旧版管理员','ADMIN','ACTIVE','fixture-hash','fixture-salt',210000,0,'2025-01-01T00:00:00Z','2025-01-01T00:00:00Z'),
 ('v1-teacher','main','legacy-teacher','旧版老师','TEACHER','ACTIVE','fixture-hash','fixture-salt',210000,0,'2025-01-02T00:00:00Z','2025-01-02T00:00:00Z'),
 ('v1-student','main','legacy-student','旧版学生','STUDENT','ACTIVE','fixture-hash','fixture-salt',210000,0,'2025-01-03T00:00:00Z','2025-01-03T00:00:00Z');
INSERT INTO classes(id,store_id,name) VALUES('v1-class','main','旧版历史班级');
INSERT INTO class_members(class_id,user_id,member_role) VALUES('v1-class','v1-student','STUDENT'),('v1-class','v1-teacher','TEACHER');
INSERT INTO wallets(user_id,balance,held,version,updated_at) VALUES('v1-student',17,2,4,'2025-01-04T00:00:00Z');
INSERT INTO point_ledger(id,user_id,kind,amount,balance_after,held_after,reason_text,actor_id,idempotency_key,created_at) VALUES
 ('v1-point','v1-student','GRANT',17,17,0,'旧版课堂奖励','v1-teacher','v1-point-key','2025-01-04T00:00:00Z');
INSERT INTO sessions(id,user_id,created_at,last_seen_at,expires_at,revoked_at) VALUES
 ('v1-student-session','v1-student','2025-01-03T00:00:00Z','2025-01-04T00:00:00Z','2030-01-01T00:00:00Z','2026-11-19T00:00:00Z'),
 ('v1-teacher-session','v1-teacher','2025-01-03T00:00:00Z','2025-01-04T00:00:00Z','2030-01-01T00:00:00Z',NULL);
INSERT INTO models(id,title,category,status,source_key,points,created_by,created_at,updated_at) VALUES
 ('v1-legacy-model','旧版交通模型','交通和太空','UNLISTED','models/legacy/source.stl',15,'v1-admin','2025-01-05T00:00:00Z','2025-01-05T00:00:00Z');
INSERT INTO print_tasks(id,task_no,store_id,student_id,created_by,created_by_role,handle_model_id,handle_color,snapshot_json,quantity,handle_points,points_total,rule_version,status,status_changed_at,created_at,updated_at) VALUES
 ('v1-task','V1-ORDER-001','main','v1-student','v1-teacher','TEACHER','v1-legacy-model','red','{"handle":{"title":"旧版交通模型"}}',1,15,15,1,'PICKED_UP','2025-01-06T00:00:00Z','2025-01-05T00:00:00Z','2025-01-06T00:00:00Z');
INSERT INTO events(id,store_id,user_id,role,session_id,name,student_id,model_id,props_json,client_ts,created_at) VALUES
 ('v1-event','main','v1-teacher','TEACHER','legacy-flow','shop_open','v1-student','v1-legacy-model','{"legacy":true}','2025-01-05T00:00:00Z','2025-01-05T00:00:01Z');
INSERT INTO audit_logs(id,actor_id,action,entity_type,entity_id,detail_json,created_at) VALUES
 ('v1-audit','v1-admin','legacy.test','user','v1-student','{"fixture":true}','2025-01-05T00:00:00Z');
"""
    d1(temp, 'execute', '--command', seed)

    for path in all_migrations:
        if path.name not in OLD_TAGS:
            shutil.copyfile(path, migration_dir / path.name)
    d1(temp, 'migrations', 'apply')

    proof_sql = """
SELECT json_object(
 'users', (SELECT COUNT(*) FROM users WHERE id IN ('v1-admin','v1-teacher','v1-student')),
 'class_members', (SELECT COUNT(*) FROM class_members WHERE class_id='v1-class'),
 'wallet', (SELECT balance || ':' || held || ':' || version FROM wallets WHERE user_id='v1-student'),
 'ledger', (SELECT kind || ':' || amount || ':' || reason_text FROM point_ledger WHERE id='v1-point'),
 'task', (SELECT task_no || ':' || status || ':' || json_extract(snapshot_json,'$.handle.title') FROM print_tasks WHERE id='v1-task'),
 'model', (SELECT category || ':' || status || ':' || source_key FROM models WHERE id='v1-legacy-model'),
 'event', (SELECT role || ':' || student_id || ':' || client_ts || ':' || schema_version FROM events WHERE id='v1-event'),
 'audit', (SELECT action || ':' || entity_id FROM audit_logs WHERE id='v1-audit'),
 'student_session_revoked', (SELECT revoked_at IS NOT NULL FROM sessions WHERE id='v1-student-session'),
 'teacher_session_active', (SELECT revoked_at IS NULL FROM sessions WHERE id='v1-teacher-session'),
 'fabricated_history', (SELECT COUNT(*) FROM class_membership_history),
 'fabricated_attendance', (SELECT COUNT(*) FROM lesson_sessions) + (SELECT COUNT(*) FROM lesson_roster) + (SELECT COUNT(*) FROM lesson_credit_outcomes),
 'fabricated_packages', (SELECT COUNT(*) FROM enrollments) + (SELECT COUNT(*) FROM course_packages) + (SELECT COUNT(*) FROM course_credit_ledger),
 'foreign_key_errors', (SELECT COUNT(*) FROM pragma_foreign_key_check)
) AS proof;
"""
    output = d1(temp, 'execute', '--command', proof_sql, '--json')
    rows = result_json(output)[0]['results']
    proof = json.loads(rows[0]['proof'])
    expected = {
        'users': 3,
        'class_members': 2,
        'wallet': '17:2:4',
        'ledger': 'GRANT:17:旧版课堂奖励',
        'task': 'V1-ORDER-001:PICKED_UP:旧版交通模型',
        'model': '交通和太空:UNLISTED:models/legacy/source.stl',
        'event': 'TEACHER:v1-student:2025-01-05T00:00:00Z:1',
        'audit': 'legacy.test:v1-student',
        'student_session_revoked': 1,
        'teacher_session_active': 1,
        'fabricated_history': 0,
        'fabricated_attendance': 0,
        'fabricated_packages': 0,
        'foreign_key_errors': 0,
    }
    if proof != expected:
        raise AssertionError(f'V1.2 fixture did not upgrade losslessly/safely. Expected {expected}; got {proof}. State retained at {temp}')

    print('PASS V1.2 baseline migrations applied to isolated D1 before V2 upgrade')
    print('PASS current migration chain preserves legacy users, class membership, points, orders, models, events, and audit')
    print('PASS student login revocation and teacher session continuity match the V1.2→V2 role transition')
    print('PASS migration does not fabricate dated memberships, attendance, enrollment, or course-credit history')
    print('PASS upgraded database has no foreign-key violations')
    shutil.rmtree(temp)
except Exception:
    print(f'V1.2 upgrade test state retained for debugging: {temp}')
    raise
