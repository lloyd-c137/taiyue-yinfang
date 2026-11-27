#!/usr/bin/env python3
"""本地演示数据：在 scripts/e2e.py 跑完后执行，给截图和体验用。

补上：更多学生、课包、今天已上完的一节课（已点名、已奖励）、今天稍后和明天的课、心愿单。
只写本地 Worker（默认 http://localhost:8787），不碰任何线上数据。
"""
import argparse, json, subprocess, time, datetime as dt
from pathlib import Path
from zoneinfo import ZoneInfo
import httpx

ROOT = Path(__file__).resolve().parents[1]
ap = argparse.ArgumentParser(); ap.add_argument('--base', default='http://localhost:8787/api/v1'); args = ap.parse_args()


class U:
    def __init__(s):
        s.c = httpx.Client(base_url=args.base, timeout=60); s.ck = None

    def r(s, m, p, j=None):
        h = {'x-requested-with': 'taiyue', 'idempotency-key': f'seed-{time.time_ns()}'}
        if s.ck: h['cookie'] = s.ck
        res = s.c.request(m, p, json=j, headers=h)
        sc = res.headers.get('set-cookie')
        if sc and '__Host-ty_sid=' in sc: s.ck = sc.split(';')[0]
        return res

    def ok(s, m, p, j=None):
        res = s.r(m, p, j)
        if res.status_code >= 300: raise SystemExit(f'{m} {p} → {res.status_code} {res.text[:300]}')
        return res.json()


acc = json.loads((ROOT / '.e2e-accounts.json').read_text())
adm = U(); adm.ok('POST', '/auth/login', {'login': 'admin', 'password': 'admin-pass-123'})
tea = U(); tea.ok('POST', '/auth/login', {'login': acc['teacher'], 'password': acc['teacherPwd']})
tz = ZoneInfo('Asia/Shanghai'); now = dt.datetime.now(tz)

cls = next(c for c in tea.ok('GET', '/classes')['items'])
names = ['王一诺', '陈思远', '赵子涵', '刘可欣', '杨浩然', '黄雨桐', '周子墨', '吴悠然']
have = {s['name'] for s in adm.ok('GET', f"/students?classId={cls['id']}")['items']}
for i, n in enumerate(names):
    if n not in have:
        adm.ok('POST', '/admin/accounts', {'login': f'demo{i + 1}{int(time.time()) % 1000}', 'displayName': n, 'role': 'STUDENT', 'classIds': [cls['id']]})
students = adm.ok('GET', f"/students?classId={cls['id']}")['items']
print('班级', cls['name'], '学生', len(students))

iso = lambda d: d.isoformat()
for s in students:
    if adm.ok('GET', f"/admin/courses/students/{s['id']}").get('packages'):
        continue
    en = adm.ok('POST', '/admin/courses/enrollments', {'studentId': s['id'], 'courseType': '少儿书法', 'enrolledAt': iso(now - dt.timedelta(days=40))})
    adm.ok('POST', '/admin/courses/packages', {'studentId': s['id'], 'enrollmentId': en['id'], 'name': '春季 24 课时', 'purchasedCredits': 24, 'giftedCredits': 2,
                                              'paidAmountCents': 360000, 'purchasedAt': iso(now - dt.timedelta(days=40)), 'validFrom': iso(now - dt.timedelta(days=40))})

def session(day_offset, start, note):
    d = (now + dt.timedelta(days=day_offset)).date().isoformat()
    r = adm.r('POST', '/admin/sessions', {'classId': cls['id'], 'source': 'EXTRA', 'localDate': d, 'startsLocal': start, 'durationMinutes': 60, 'note': note})
    return r.json() if r.status_code < 300 else None

# 接口只允许排未来的课：先排在 3 小时后，再在本地库里挪到 2 小时前，才能演示点名
past = session(0, (now + dt.timedelta(hours=3)).strftime('%H:%M') if now.hour < 20 else '23:00', '演示：今天已上完的课')
if past:
    st = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=2)).isoformat().replace('+00:00', 'Z')
    en = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=1)).isoformat().replace('+00:00', 'Z')
    subprocess.run(['npx', 'wrangler', 'd1', 'execute', 'DB', '--local', '--command',
                    f"UPDATE lesson_sessions SET starts_at='{st}', ends_at='{en}' WHERE id='{past['id']}'"], cwd=ROOT / 'apps/api', check=True, capture_output=True)
session(0, (now + dt.timedelta(hours=1, minutes=10)).strftime('%H:%M') if now.hour < 22 else '23:30', '演示：今天稍后的课')
session(1, '15:00', '演示：明天的课')
if past:
    roster = [{'studentId': s['id'], 'status': 'ABSENT' if i == len(students) - 1 else 'PRESENT'} for i, s in enumerate(students)]
    r = tea.r('POST', f"/teacher/sessions/{past['id']}/attendance", {'records': roster})
    print('点名', r.status_code, r.text[:120])
    r = tea.r('POST', f"/teacher/sessions/{past['id']}/close", {})
    print('下课', r.status_code, r.text[:120])

models = [m for m in tea.ok('GET', '/models')['items']][:3]
for s, m in zip(students[:3], models):
    r = tea.r('POST', '/wishlist', {'studentId': s['id'], 'modelId': m['id']})
    if r.status_code < 300: tea.r('POST', f"/wishlist/{r.json().get('id')}/goal")
print('演示数据就绪')
