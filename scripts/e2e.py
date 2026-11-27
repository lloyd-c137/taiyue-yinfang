#!/usr/bin/env python3
"""端到端验收脚本（docs/06 场景 A–Q 的自动化部分）。

前置：本地 `pnpm dev:api`（全新数据库）+ 本脚本会自己启动门店网关（模拟打印机）。
用法：python3 scripts/e2e.py [--api http://localhost:8787] [--font /path/to/cjk.ttc]
"""
import argparse, io, json, os, subprocess, sys, time
from pathlib import Path
import httpx

ROOT = Path(__file__).resolve().parents[1]
ap = argparse.ArgumentParser()
ap.add_argument('--api', default='http://localhost:8787')
ap.add_argument('--font', default=os.environ.get('TAIYUE_TEST_FONT', ''))
ap.add_argument('--setup-token', default='dev-setup-token')
ap.add_argument('--keep-gateway', action='store_true')
args = ap.parse_args()

def find_font():
    if args.font: return args.font
    for p in sorted(Path('/usr/share/fonts').rglob('*')):
        if p.suffix.lower() in ('.ttc', '.ttf', '.otf') and 'cjk' in p.name.lower(): return str(p)
    sys.exit('需要中文字体：--font')

OK = 0
def check(cond, msg):
    global OK
    if not cond: print('  ✗', msg); raise SystemExit(1)
    OK += 1; print('  ✓', msg)

class U:
    def __init__(s, name): s.name = name; s.c = httpx.Client(base_url=args.api, timeout=60); s.ck = None
    def r(s, m, p, j=None, files=None, data=None, key=None):
        h = {'x-requested-with': 'taiyue'}
        if s.ck: h['cookie'] = s.ck
        if key: h['idempotency-key'] = key
        res = s.c.request(m, '/api/v1' + p, json=j, files=files, data=data, headers=h)
        sc = res.headers.get('set-cookie')
        if sc and '__Host-ty_sid=' in sc: s.ck = sc.split(';')[0]
        return res
    def ok(s, m, p, j=None, **kw):
        res = s.r(m, p, j, **kw)
        if res.status_code >= 300: print(f'    {s.name} {m} {p} → {res.status_code} {res.text[:300]}'); raise SystemExit(1)
        return res.json()

def wait(fn, msg, timeout=90):
    t0 = time.time()
    while time.time() - t0 < timeout:
        v = fn()
        if v: return v
        time.sleep(1)
    print('  ✗ 超时：', msg); raise SystemExit(1)

def png(color=(242, 154, 31)):
    from PIL import Image
    b = io.BytesIO(); Image.new('RGB', (64, 64), color).save(b, format='PNG'); return b.getvalue()

def login(u, login_, pwd, new=None):
    r = u.ok('POST', '/auth/login', {'login': login_, 'password': pwd})
    if r['mustChangePassword'] and new:
        u.ok('POST', '/auth/password', {'oldPassword': pwd, 'newPassword': new})
    return r

print('A 管理员初始化与登录')
adm = U('admin')
r = adm.r('POST', '/auth/setup', {'token': args.setup_token, 'login': 'admin', 'displayName': '张敏', 'password': 'admin-pass-123'})
check(r.status_code in (200, 409), '首个管理员创建（或已存在）')
r = login(adm, 'admin', 'admin-pass-123')
check(not r.get('mfa'), '管理员只用账号密码登录（没有手机验证器）')

print('K 技术员（平台开发者）身份')
r = U('x').r('POST', '/auth/setup-tech', {'token': 'wrong', 'login': 'dev1', 'displayName': '开发者', 'password': 'tech-pass-1234'})
check(r.status_code == 403, '没有部署口令不能建技术员')
r = U('x').r('POST', '/auth/setup-tech', {'token': args.setup_token, 'login': 'dev1', 'displayName': '小周', 'password': 'tech-pass-1234'})
check(r.status_code in (200, 409), '用部署口令建第一个技术员')
tk = U('tech'); lr = login(tk, 'dev1', 'tech-pass-1234')
check(lr['role'] == 'TECH' and not lr.get('mfa'), '技术员只用账号密码登录')
check(tk.r('GET', '/admin/accounts').status_code == 200, '技术员是平台 root：门店账号也能管')
check(adm.r('GET', '/admin/printers').status_code == 403, '门店管理员调不到打印机接口')
check(adm.r('GET', '/admin/gateways').status_code == 403, '门店管理员调不到网关接口')
check('printMode' not in adm.ok('GET', '/admin/settings'), '门店管理员的设置里没有打印设置')
_td = adm.ok('GET', '/admin/today')
check('printMode' not in _td and 'printersTotal' not in _td['stats'] and isinstance(_td.get('lessons'), list), '管理员「今天」：有今天的课，没有任何打印信息')
check(tk.r('GET', '/admin/printers').status_code == 200 and 'printMode' in tk.ok('GET', '/admin/settings'), '技术员能看打印机和打印设置')
check(tk.r('GET', '/admin/printers').status_code == 200, '技术员能管打印机')
check(adm.r('GET', '/admin/printers').status_code == 403, '门店管理员调不到打印机接口')
check(adm.r('GET', '/tech/orders?tab=new').status_code == 403, '门店管理员进不了技术后台')
_today = adm.ok('GET', '/admin/today')
check('printMode' not in _today and 'gatewayOnline' not in _today and 'printersTotal' not in _today['stats'], '门店管理员的「今天」里没有任何打印/设备信息')
check('printMode' not in adm.ok('GET', '/admin/settings'), '门店管理员的设置里没有打印方式')
check(tk.ok('GET', '/admin/settings').get('printMode') in ('MANUAL', 'AUTO'), '技术员能看到打印方式')
check(not any(x['role'] == 'TECH' for x in adm.ok('GET', '/admin/accounts')['items']), '门店管理员的账号列表里看不到技术员')
check(adm.r('GET', '/tech/orders').status_code == 403 and adm.r('GET', '/tech/accounts').status_code == 403, '门店管理员进不了技术员后台')
dev2 = f'dev{int(time.time()) % 100000}'
nt = tk.ok('POST', '/tech/accounts', {'login': dev2, 'displayName': '小吴'})
check(nt['tempPassword'] and any(x['login'] == dev2 for x in tk.ok('GET', '/tech/accounts')['items']), '技术员在自己的后台添加别的技术员')
tk.ok('PUT', '/admin/settings', {'printMode': 'AUTO'})   # 先测自动连打印机的整条链路，最后再切回人工
check('todo' in adm.ok('GET', '/admin/today'), '管理员进入「今天」')

print('N 账号与班级')
cls = adm.ok('POST', '/admin/classes', {'name': f'周六篆刻班{int(time.time()) % 1000}'})['id']
suffix = str(int(time.time()))[-5:]
t = adm.ok('POST', '/admin/accounts', {'login': f'T{suffix}', 'displayName': '王丽', 'role': 'TEACHER', 'classIds': [cls]})
imp = adm.ok('POST', '/admin/accounts/import', {'csv': f'学号,姓名,班级\nS{suffix}1,林小悦,\nS{suffix}2,李想,\nS{suffix}2,重复,'})
check(not imp['ok'] and imp['rows'][2]['error'] == '学号重复', 'CSV 导入先预览并指出错误行')
imp = adm.ok('POST', '/admin/accounts/import', {'csv': f'学号,姓名\nS{suffix}1,林小悦\nS{suffix}2,李想', 'commit': True})
check(len(imp['created']) == 2, 'CSV 批量导入学生')
check(all('tempPassword' not in c for c in imp['created']), '学生账号没有密码（学生不用登录）')
accs = adm.ok('GET', f'/admin/accounts?q=S{suffix}')['items']
s1 = next(a for a in accs if a['login'] == f'S{suffix}1'); s2 = next(a for a in accs if a['login'] == f'S{suffix}2')
for s in (s1, s2): adm.ok('PATCH', f"/admin/accounts/{s['id']}", {'classIds': [cls]})

print('打印机、网关、字体、把手')
gw = tk.ok('POST', '/admin/gateways', {'name': 'e2e 网关'})
p1 = tk.ok('POST', '/admin/printers', {'name': f'P2S-A{suffix}', 'serial': f'SIMA{suffix}', 'lanIp': '10.0.0.11', 'driver': 'SIMULATED', 'gatewayId': gw['id']})['id']
p2 = tk.ok('POST', '/admin/printers', {'name': f'P2S-B{suffix}', 'serial': f'SIMB{suffix}', 'lanIp': '10.0.0.12', 'driver': 'SIMULATED', 'gatewayId': gw['id']})['id']
font = find_font()
fid = adm.ok('POST', '/admin/fonts', files={'file': (Path(font).name, open(font, 'rb').read())}, data={'name': '测试宋体', 'styleTag': '宋', 'licenseNote': 'SIL OFL'})['id']
env = dict(os.environ, TAIYUE_API=args.api, TAIYUE_GATEWAY_TOKEN=gw['token'], TAIYUE_DATA_DIR=str(ROOT / 'gateway/var/e2e'), TAIYUE_SIM_SPEED='400', TAIYUE_SIM_JOB_SECONDS='1200', PYTHONPATH=str(ROOT / 'gateway'))
gwp = subprocess.Popen([sys.executable, '-m', 'taiyue_gateway', 'run'], env=env, cwd=str(ROOT / 'gateway'), stdout=open('/tmp/taiyue-gateway.log', 'w'), stderr=subprocess.STDOUT)
try:
    check(wait(lambda: tk.ok('GET', '/admin/today')['gatewayOnline'], '网关上线'), '门店网关连上云端')
    wait(lambda: all(p['status'] == 'IDLE' for p in tk.ok('GET', '/admin/printers')['items'] if p['id'] in (p1, p2)), '模拟打印机空闲')
    check(True, '两台模拟 P2S 上报遥测、状态为空着')

    print('M 上传把手（自动装卡扣）')
    sys.path.insert(0, str(ROOT / 'gateway'))
    from taiyue_gateway.build import preset_body
    import trimesh
    b = io.BytesIO(); preset_body('round').export(b, file_type='stl')
    allm = adm.ok('GET', '/models?all=1')['items']
    mw = [x for x in allm if x['sourceUrl'] and 'makerworld.com' in x['sourceUrl']]
    check(len(mw) >= 491 and all(x['status'] in ('NEEDS_FILE', 'VALIDATING', 'READY', 'LISTED', 'INVALID', 'UNLISTED') for x in mw), f'MakerWorld 清单已导入 {len(mw)} 个模型')
    need = [x for x in mw if x['status'] == 'NEEDS_FILE']
    mid = need[0]['id']
    check(adm.r('POST', f'/admin/models/{mid}/list').status_code == 422, '缺文件的模型不能上架')
    check(all(x['status'] == 'LISTED' for x in adm.ok('GET', '/models')['items']), '老师只看到已上架的把手')
    low = adm.ok('GET', '/models?all=1&grade=LOW')['items']
    check(low and all(x['gradeBand'] in ('LOW', 'BOTH') for x in low), '按年级档筛选（1-2 年级含「两档都适合」）')
    adm.ok('POST', f'/admin/models/{mid}/file', files={'file': ('round.stl', b.getvalue()), 'cover': ('c.png', png())}, data={'autoList': '1'})
    m = wait(lambda: next((x for x in adm.ok('GET', '/models?all=1')['items'] if x['id'] == mid and x['status'] in ('READY', 'LISTED', 'INVALID')), None), '模型校验')
    check(m['status'] == 'LISTED' and m['sz'] > 40, f"补上文件后网关加装卡扣、检查通过并自动上架（约 {m['estGrams']} 克）")
    cone = trimesh.creation.cone(radius=5, height=30); b2 = io.BytesIO(); cone.export(b2, file_type='stl')
    bad = adm.ok('POST', '/admin/models', files={'file': ('cone.stl', b2.getvalue())}, data={'title': '尖尖', 'category': '摆件', 'licenseNote': '测试'})['id']
    m2 = wait(lambda: next((x for x in adm.ok('GET', '/models?all=1')['items'] if x['id'] == bad and x['status'] in ('READY', 'INVALID')), None), '坏模型校验')
    check(m2['status'] == 'INVALID' and '底部' in m2['invalidReason'], f"底部太小的造型被拒绝：{m2['invalidReason']}")
    check(adm.r('POST', f'/admin/models/{bad}/list').status_code == 422, '没通过检查的模型不能上架')

    print('B 老师登分')
    tea = U('teacher'); login(tea, t['login'], t['tempPassword'], 'teacher-pass-1')
    check(len(tea.ok('GET', '/students?q=lxy')['items']) == 1, '按拼音首字母找到学生')
    g = tea.ok('POST', '/points/grants', {'studentIds': [s1['id'], s2['id']], 'direction': 'ADD', 'amount': 100, 'reason': '书写进步'}, key='g1')
    tea.ok('POST', '/points/grants', {'studentIds': [s1['id'], s2['id']], 'direction': 'ADD', 'amount': 100, 'reason': '书写进步'}, key='g1')
    check(adm.ok('GET', f"/wallet?studentId={s1['id']}")['balance'] == 100, '登分到账，重复提交不重复入账')
    check(tea.r('POST', '/points/grants', {'studentIds': [s2['id']], 'direction': 'DEDUCT', 'amount': 200, 'reason': '纪律'}).status_code == 422, '扣成负数被拒绝')

    print('C/D 老师帮学生刻印章底座并兑换（学生不登录）')
    st = U('student')
    sl = st.r('POST', '/auth/login', {'login': f'S{suffix}1', 'password': 'whatever-123'})
    check(sl.status_code == 403 and sl.json()['code'] == 'STUDENT_NO_LOGIN', '学生不能登录，提示找老师')
    check(any(x['id'] == mid for x in tea.ok('GET', '/models')['items']), '老师在「帮兑换」看到刚上架的把手')
    sys.path.insert(0, str(ROOT))
    layers = [{'text': c, 'x': x, 'y': y, 'size': .36, 'angle': 0, 'font_id': fid} for c, x, y in [('小', .5, .28), ('悦', .5, .72)]]
    design = {'version': 1, 'shape': '方形', 'width': 32, 'height': 32, 'base': 5, 'relief': 1.5, 'border': 1, 'engraving': 'yang', 'connector': 'qd18-v1', 'fit_clearance': .3, 'square_glyphs': True, 'style': 'sq-zhu', 'layers': layers}
    small = dict(design, width=20, height=20)
    check(tea.r('POST', '/designs', {'name': '小悦', 'design': small, 'studentId': s1['id']}).status_code == 400, '太小装不下卡槽的底座被拒绝')
    did = tea.ok('POST', '/designs', {'name': '小悦', 'design': design, 'studentId': s1['id']})['id']
    q = tea.ok('POST', '/quotes', {'studentId': s1['id'], 'handleModelId': mid, 'baseDesignId': did, 'quantity': 1})
    check(q['total'] == q['handlePoints'] + q['basePoints'] and q['enough'], f"报价：把手 {q['handlePoints']} + 底座 {q['basePoints']} = {q['total']} 分")
    bad_price = tea.r('POST', '/tasks', {'studentId': s1['id'], 'handleModelId': mid, 'handleColor': 'orange', 'baseDesignId': did, 'baseColor': 'red', 'quantity': 1, 'expectedTotal': q['total'] + 1})
    check(bad_price.status_code == 409, '前端价格和服务器不一致时拒绝（不会扣错分）')
    task = tea.ok('POST', '/tasks', {'studentId': s1['id'], 'handleModelId': mid, 'handleColor': 'orange', 'baseDesignId': did, 'baseColor': 'red', 'quantity': 1, 'expectedTotal': q['total']})
    check(task['status'] == 'QUEUED', '老师兑换后直接排队')
    w = tea.ok('GET', f"/wallet?studentId={s1['id']}")
    check(w['held'] == 0 and w['balance'] == 100 - q['total'], '提交订单就马上扣分')

    print('准备：网关生成 STL、校样、打印文件')
    td = wait(lambda: (lambda d: d if d['task']['status'] in ('READY', 'EXCEPTION') else None)(adm.ok('GET', f"/tasks/{task['id']}")), '准备完成', 120)
    check(td['task']['status'] == 'READY' and td['task']['proofKey'], '网关准备好打印文件并生成校样')
    proof = tea.r('GET', '/files/' + td['task']['proofKey'])
    check(proof.status_code == 200 and proof.content[:4] == b'\x89PNG', '老师能看到最终校样')

    print('F 调度：一键开始 + 平台确认')
    tk.ok('PUT', '/admin/settings', {'printStartFrom': '00:00', 'printStartTo': '00:00'})
    chk = tk.ok('POST', '/admin/dispatch/check', {'taskId': task['id'], 'printerId': p1})
    check(any(c['id'] == 'window' and not c['ok'] for c in chk['checks']), '不在允许打印的时间段，不能开始')
    tk.ok('PUT', '/admin/settings', {'printStartFrom': '00:00', 'printStartTo': '23:59'})   # 测试随时可跑
    d = tk.ok('GET', '/admin/dispatch?tab=ready')
    item = next(x for x in d['items'] if x['id'] == task['id'])
    sug = item['suggestion']
    check(sug and sug['ok'] and sug['printerId'] == p1, f"系统自动选了颜色对得上的打印机：{sug['printerName']} {sug.get('problem')}")
    chk = tk.ok('POST', '/admin/dispatch/check', {'taskId': task['id'], 'printerId': p2})
    check(any(c['id'] == 'colors' and not c['ok'] for c in chk['checks']), '另一台没有橙色料 → 料对不上')
    check(tk.r('POST', '/admin/dispatch/start', {'taskId': task['id'], 'printerId': p2, 'bedClearConfirmed': True}).status_code == 422, '检查不通过就不能开始')
    check(tk.r('POST', '/admin/dispatch/start', {'taskId': task['id'], 'printerId': p1}).status_code == 400, '没有确认平台清空不能开始')
    tk.ok('POST', '/admin/dispatch/start', {'taskId': task['id'], 'printerId': p1, 'bedClearConfirmed': True})
    check(tk.r('POST', '/admin/dispatch/start', {'taskId': task['id'], 'printerId': p1, 'bedClearConfirmed': True}).status_code in (409, 422), '同一单不能开两次')
    td = wait(lambda: (lambda d: d if d['task']['status'] in ('PRINTING', 'COMPLETED') else None)(tea.ok('GET', f"/tasks/{task['id']}")), '开始打印', 60)
    check(td['task']['captured'] and tea.ok('GET', f"/wallet?studentId={s1['id']}")['balance'] == 100 - q['total'], '开始打印不会重复扣分')

    print('G/K 完成与取件')
    td = wait(lambda: (lambda d: d if d['task']['status'] == 'COMPLETED' else None)(tea.ok('GET', f"/tasks/{task['id']}")), '打印完成', 120)
    check(td['pickup'] and 'code' not in td['pickup'], '完成后等着交给学生（不再有取件码）')
    check(any(x['id'] == task['id'] for x in adm.ok('GET', '/tasks?status=COMPLETED')['items']), '出现在「发成品」名单里')
    pr = next(p for p in tk.ok('GET', '/admin/printers')['items'] if p['id'] == p1)
    check(pr['needsBedClear'], '打印机进入「等着清理」，清理前不能接新单')
    w = tea.ok('GET', f"/wallet?studentId={s1['id']}"); check(w['balance'] == 100 - q['total'] and w['held'] == 0, '扣分正确，预留清零')
    adm.ok('POST', '/pickups/confirm', {'taskIds': [task['id']]})
    check(tea.ok('GET', f"/tasks/{task['id']}")['task']['status'] == 'PICKED_UP', '交给学生后状态「已交给学生」')
    tk.ok('POST', f'/admin/printers/{p1}/bed-clear')

    print('H 取消')
    q2 = tea.ok('POST', '/quotes', {'studentId': s2['id'], 'handleModelId': mid, 'quantity': 1})
    t2 = tea.ok('POST', '/tasks', {'studentId': s2['id'], 'handleModelId': mid, 'handleColor': 'orange', 'quantity': 1, 'expectedTotal': q2['total']})
    tea.ok('POST', f"/tasks/{t2['id']}/cancel", {})
    w2 = tea.ok('GET', f"/wallet?studentId={s2['id']}"); check(w2['held'] == 0 and w2['balance'] == 100, '开始做之前取消，扣的分马上退回')

    print('I 失败与退分（模拟喷头堵）')
    t3 = tea.ok('POST', '/tasks', {'studentId': s2['id'], 'handleModelId': mid, 'handleColor': 'orange', 'quantity': 1, 'expectedTotal': q2['total']})
    check(t3['status'] == 'QUEUED', '只打把手（不要底座）也能兑换')
    wait(lambda: adm.ok('GET', f"/tasks/{t3['id']}")['task']['status'] == 'READY', '准备', 120)
    gwp.terminate(); gwp.wait(10)
    env['TAIYUE_SIM_FAIL_AT'] = '30'
    gwp = subprocess.Popen([sys.executable, '-m', 'taiyue_gateway', 'run'], env=env, cwd=str(ROOT / 'gateway'), stdout=open('/tmp/taiyue-gateway.log', 'a'), stderr=subprocess.STDOUT)
    wait(lambda: next(p for p in tk.ok('GET', '/admin/printers')['items'] if p['id'] == p1)['status'] == 'IDLE', '网关重连', 60)
    time.sleep(2)
    tk.ok('POST', '/admin/dispatch/start', {'taskId': t3['id'], 'printerId': p1, 'bedClearConfirmed': True})
    td = wait(lambda: (lambda d: d if d['task']['status'] == 'EXCEPTION' else None)(adm.ok('GET', f"/tasks/{t3['id']}")), '失败', 120)
    check(td['task']['failureCode'] == 'NOZZLE_CLOG', '打印失败上报为「喷头堵了」')
    tea.ok('POST', f"/tasks/{t3['id']}/issues", {'type': 'BAD_PRINT', 'description': '打到一半停了'})
    prob = tk.ok('GET', '/admin/dispatch?tab=problem')
    check(any(x['id'] == t3['id'] for x in prob['items']), '出现在「有问题」')
    adm.ok('POST', f"/tasks/{t3['id']}/resolve".replace('/tasks', '/admin/tasks'), {'action': 'refund'})
    w2 = tea.ok('GET', f"/wallet?studentId={s2['id']}"); check(w2['balance'] == 100 and w2['held'] == 0, '退分到账')
    check(adm.r('POST', f"/admin/tasks/{t3['id']}/resolve", {'action': 'refund'}).status_code == 409, '不能重复退分')

    print('Q 越权')
    check(tea.r('GET', '/admin/today').status_code == 403, '老师不能进后台')
    check(adm.r('POST', f"/admin/accounts/{s1['id']}/reset-password").status_code == 422, '学生没有密码可重置')
    check(U('anon').r('GET', '/tasks').status_code == 401, '未登录不能看')
    other = adm.ok('POST', '/admin/accounts', {'login': f'X{suffix}', 'displayName': '外班', 'role': 'STUDENT', 'classIds': []})
    check(tea.r('POST', '/points/grants', {'studentIds': [other['id']], 'direction': 'ADD', 'amount': 5, 'reason': 'x'}).status_code == 403, '老师不能给外班学生登分')

    print('L/P 价格与数据')
    rule = adm.ok('GET', '/pricing')['rule']
    rule['materialPointsPerGram']['PLA'] = 3
    adm.ok('PUT', '/admin/pricing', rule)
    check(tea.ok('GET', f"/tasks/{task['id']}")['task']['pointsTotal'] == q['total'], '调价不影响已提交的打印')
    rep = adm.ok('GET', '/admin/reports/summary')
    check(rep['kpi']['tasks'] >= 3 and rep['kpi']['granted'] >= 200, '数据看板来自真实数据')
    csv = adm.r('GET', '/admin/reports/export'); check(csv.status_code == 200 and '任务号' in csv.text, '导出表格')
    tk.ok('POST', f'/admin/printers/{p1}/bed-clear')

    print('R 数据与埋点')
    fl = 'e2e-flow-1'
    tea.ok('POST', '/events', {'events': [{'name': 'shop_open', 'sessionId': fl, 'studentId': s2['id']}, {'name': 'shop_search', 'sessionId': fl, 'props': {'q': '独角兽', 'results': 0}},
        {'name': 'model_pick', 'sessionId': fl, 'modelId': mid, 'props': {'position': 1, 'tag': 'classmates'}}, {'name': 'confirm_view', 'sessionId': fl, 'modelId': mid}]})
    check(tea.r('POST', '/events', {'events': [{'name': 'hack'}]}).status_code == 400, '埋点只收约定好的事件名')
    mates = next(x for x in tea.ok('GET', f"/models?forStudent={s2['id']}")['items'] if x['id'] == mid)
    check(mates['classmates'] >= 1 and mates['popular30'] >= 1, f"商城显示真实热度：同班 {mates['classmates']} 人换过、本月换了 {mates['popular30']} 次")
    check(tea.r('GET', f"/models?forStudent={other['id']}").status_code == 403, '老师不能看外班学生的商城数据')
    an = adm.ok('GET', '/admin/analytics/students')
    me1 = next(x for x in an['items'] if x['id'] == s1['id'])
    check(me1['lastDay'] and me1['sessions'] >= 1 and me1['daysSince'] == 0, f"登分记为上课：{me1['name']} 今天上课，共 {me1['sessions']} 次")
    check(me1['redemptions'] >= 1 and me1['lastRedeemAt'], '每个学生的兑换次数和上次兑换时间')
    tl = adm.ok('GET', f"/admin/analytics/students/{s1['id']}")
    check(tl['classes'] and tl['redemptions'] and tl['redemptions'][-1]['gapDays'] is None and tl['redemptions'][-1]['classesSincePrev'] >= 1, '学生时间线：每次上课、每次兑换、攒了几节课')
    rd = adm.ok('GET', '/admin/analytics/redemptions')
    check(rd['summary']['count'] >= 2 and any(x['first'] for x in rd['items']), f"兑换记录：{rd['summary']['count']} 次，含第一次兑换标记")
    shop = adm.ok('GET', '/admin/analytics/shop')
    check(shop['funnel'][0]['n'] >= 1 and any(x['q'] == '独角兽' and x['minResults'] == 0 for x in shop['searches']), '商城漏斗与「没找到」的搜索词')
    check(tea.r('GET', '/admin/analytics/students').status_code == 403, '老师看不到后台数据')
    ex = adm.r('GET', '/admin/analytics/export?type=classes'); check(ex.status_code == 200 and '上课日期' in ex.text and '林小悦' in ex.text, '导出上课记录')
    print('U 技术员手动打印（不连打印机）')
    tk.ok('PUT', '/admin/settings', {'printMode': 'MANUAL'})
    st = adm.ok('GET', '/admin/setup')
    check(not any(x['id'] in ('gateway', 'printers') for x in st['steps']), '人工打印的开店清单里没有网关和打印机')
    check('counts' in tk.ok('GET', '/tech/orders?tab=new'), '技术员后台「订单」能打开')
    mid2 = next(x for x in adm.ok('GET', '/models?all=1')['items'] if x['status'] == 'NEEDS_FILE')['id']
    b3 = io.BytesIO(); preset_body('round').export(b3, file_type='stl')
    up = adm.ok('POST', f'/admin/models/{mid2}/file', files={'file': ('round.stl', b3.getvalue()), 'cover': ('c.png', png())}, data={'autoList': '1'})
    check(up['status'] == 'LISTED', '人工打印：上传把手文件后直接上架，不用等网关检查')
    adm.ok('PATCH', f'/admin/models/{mid2}', {'points': 12})
    tea.ok('POST', '/points/grants', {'studentIds': [s2['id']], 'direction': 'ADD', 'amount': 50, 'reason': '书写进步'}, key='manual-g')
    b0 = tea.ok('GET', f"/wallet?studentId={s2['id']}")['balance']
    d2 = tea.ok('POST', '/designs', {'name': '小悦', 'design': design, 'studentId': s2['id']})['id']
    q3 = tea.ok('POST', '/quotes', {'studentId': s2['id'], 'handleModelId': mid2, 'baseDesignId': d2, 'quantity': 2})
    o1 = tea.ok('POST', '/tasks', {'studentId': s2['id'], 'handleModelId': mid2, 'handleColor': 'blue', 'baseDesignId': d2, 'baseColor': 'black', 'quantity': 2, 'expectedTotal': q3['total']})
    check(tea.ok('GET', f"/wallet?studentId={s2['id']}")['balance'] == b0 - q3['total'], f"人工打印也是下单马上扣分（{q3['total']} 分）")
    time.sleep(3)
    check(adm.ok('GET', f"/tasks/{o1['id']}")['task']['status'] == 'QUEUED', '订单留在「新订单」，不会交给网关')
    ol = tk.ok('GET', '/tech/orders?tab=new')
    o = next(x for x in ol['items'] if x['id'] == o1['id'])
    check(ol['counts']['new'] >= 1 and o['studentName'] == '李想' and o['creatorName'] and o['studentClasses'], '技术员后台「订单」：学生、班级、经手老师')
    check(o['model']['fileKey'] and o['model']['colorName'] == '蓝色' and o['quantity'] == 2 and o['seal']['text'] and o['seal']['colorName'] == '黑色' and o['seal']['widthMm'] > 0,
          f"订单详情：模型文件、颜色、2 套、印章「{o['seal']['text']}」{o['seal']['widthMm']}×{o['seal']['heightMm']} 毫米")
    f = tk.r('GET', f"/files/{o['model']['fileKey']}?name=" + '把手.stl')
    check(f.status_code == 200 and 'attachment' in f.headers.get('content-disposition', '') and len(f.content) > 100, '技术员能下载模型文件（带好认的文件名）')
    check(not any('新订单' in n['title'] for n in adm.ok('GET', '/auth/notifications')['items']), '新订单不提醒门店管理员')
    au = json.dumps(adm.ok('GET', '/admin/audit')['items'], ensure_ascii=False)
    check('order.' not in au and 'printer' not in au and '"tech.' not in au, '门店管理员的操作记录里没有打印、订单处理的内容')
    check(tea.r('GET', '/tech/orders').status_code == 403 and tea.r('GET', f"/files/{o['model']['fileKey']}").status_code == 403, '老师看不到订单后台和模型文件')
    check(any('新订单' in n['title'] for n in tk.ok('GET', '/auth/notifications')['items']), '新订单会提醒技术员')
    od = tk.ok('GET', f"/tech/orders/{o1['id']}")
    check(od['order']['id'] == o1['id'] and od['events'], '订单详情页有处理记录')
    tk.ok('POST', f"/tech/orders/{o1['id']}/start")
    check(tea.ok('GET', f"/wallet?studentId={s2['id']}")['balance'] == b0 - q3['total'], '技术员点「开始打印」不会再扣一次')
    check(tea.ok('GET', f"/tasks/{o1['id']}")['task']['friendly'] == 'print', '老师看到「正在做」')
    tk.ok('POST', f"/tech/orders/{o1['id']}/finish")
    check(any(x['id'] == o1['id'] for x in tea.ok('GET', '/tasks?status=COMPLETED')['items']), '打好了 → 出现在老师的「发成品」')
    tv = tea.ok('GET', f"/tasks/{o1['id']}")
    txt = json.dumps(tv, ensure_ascii=False)
    check('打印' not in txt and '打印机' not in txt and 'printer' not in txt.lower(), '老师看到的进展里没有任何打印机信息')
    tea.ok('POST', '/pickups/confirm', {'taskIds': [o1['id']]})
    check(tk.ok('GET', f"/tech/orders/{o1['id']}")['order']['status'] == 'PICKED_UP', '老师交给学生，订单结束')
    q4 = tea.ok('POST', '/quotes', {'studentId': s2['id'], 'handleModelId': mid2, 'quantity': 1})
    o2 = tea.ok('POST', '/tasks', {'studentId': s2['id'], 'handleModelId': mid2, 'handleColor': 'red', 'quantity': 1, 'expectedTotal': q4['total']})
    b1 = tea.ok('GET', f"/wallet?studentId={s2['id']}")['balance']
    tea.ok('POST', f"/tasks/{o2['id']}/cancel", {})
    check(tea.ok('GET', f"/wallet?studentId={s2['id']}")['balance'] == b1 + q4['total'], '还没开始做就取消，扣的分退回')
    o3 = tea.ok('POST', '/tasks', {'studentId': s2['id'], 'handleModelId': mid2, 'handleColor': 'red', 'quantity': 1, 'expectedTotal': q4['total']})
    b2_ = tea.ok('GET', f"/wallet?studentId={s2['id']}")['balance']
    tk.ok('POST', f"/tech/orders/{o3['id']}/start"); tk.ok('POST', f"/tech/orders/{o3['id']}/fail", {'note': '翘边了'})
    check(any(x['id'] == o3['id'] for x in tk.ok('GET', '/tech/orders?tab=problem')['items']), '没打好 → 进「有问题」')
    tk.ok('POST', f"/admin/tasks/{o3['id']}/resolve", {'action': 'reprint'})
    again = [x for x in tk.ok('GET', '/tech/orders?tab=new')['items'] if x['taskNo'].startswith(tk.ok('GET', f"/tech/orders/{o3['id']}")['order']['taskNo'] + '-R')]
    check(again and tea.ok('GET', f"/wallet?studentId={s2['id']}")['balance'] == b2_, '重打：新订单回到「新订单」，不再扣分')
    o4 = tea.ok('POST', '/tasks', {'studentId': s2['id'], 'handleModelId': mid2, 'handleColor': 'red', 'quantity': 1, 'expectedTotal': q4['total']})
    tk.ok('POST', f"/tech/orders/{o4['id']}/start")
    tea.ok('POST', f"/tasks/{o4['id']}/cancel", {})
    tk.ok('POST', f"/admin/tasks/{o4['id']}/cancel-request", {'decision': 'stop'})
    tk.ok('POST', f"/admin/tasks/{o4['id']}/resolve", {'action': 'refund'})
    check(tea.ok('GET', f"/wallet?studentId={s2['id']}")['balance'] == b2_, '正在做时老师申请取消 → 技术员停下 → 退分')

    print('S 撤回登分与学生档案')
    q0 = tea.ok('GET', '/points/quota')['granted']
    w0 = tea.ok('GET', f"/students/{s1['id']}")['student']['available']
    g = tea.ok('POST', '/points/grants', {'studentIds': [s1['id'], s2['id']], 'direction': 'ADD', 'amount': 9, 'reason': '书写进步'}, key=f'e2e-undo-1-{suffix}')
    check(tea.ok('GET', '/points/quota')['granted'] == q0 + 18, '登分占用老师当天额度')
    u = tea.ok('POST', f"/points/grants/{g['batchId']}/undo")
    check(u['students'] == 2 and tea.ok('GET', f"/students/{s1['id']}")['student']['available'] == w0, '老师点错了能整次撤回，积分回到原样')
    check(tea.ok('GET', '/points/quota')['granted'] == q0, '撤回后当天额度还给老师')
    check(tea.r('POST', f"/points/grants/{g['batchId']}/undo").status_code == 409, '同一次不能撤回两遍')
    ag = adm.ok('POST', '/points/grants', {'studentIds': [s1['id']], 'direction': 'ADD', 'amount': 3, 'reason': '作品获奖'}, key=f'e2e-undo-2-{suffix}')
    pf = tea.ok('GET', f"/students/{s1['id']}")
    row = next(l for l in pf['ledger'] if l['batchId'] == ag['batchId'])
    check(not row['canUndo'] and tea.r('POST', '/points/reversals', {'ledgerId': row['id']}).status_code == 403, '老师不能撤回别人登的分')
    check(adm.ok('POST', '/points/reversals', {'ledgerId': row['id']})['ok'], '管理员可以撤回任何一条')
    check(pf['student']['name'] == '林小悦' and pf['stats']['redemptions'] >= 1 and pf['tasks'] and pf['stats']['lastClassAt'], '学生档案：余额、上课、兑换都有')
    check(tea.r('GET', f"/students/{other['id']}").status_code == 403, '老师看不到外班学生的档案')
    check(len(adm.ok('GET', '/points/ledger?q=林小&kind=grant')['items']) >= 1, '积分流水能按学生名字和类型筛选')

    print('T 把手积分：单个改与批量改')
    listed = [x for x in adm.ok('GET', '/models?all=1')['items'] if x['status'] == 'LISTED']
    one = listed[0]
    adm.ok('PATCH', f"/admin/models/{one['id']}", {'points': 33})
    check(next(x for x in tea.ok('GET', '/models')['items'] if x['id'] == one['id'])['price'] == 33, '管理员改一个把手的积分，老师那边立刻看到')
    allids = [x['id'] for x in adm.ok('GET', '/models?all=1')['items']]
    pv = adm.ok('POST', '/admin/models/bulk-price', {'ids': allids, 'mode': 'percent', 'value': 10})
    check(len(pv['rows']) == len(allids) and any(r['to'] != r['from'] for r in pv['rows']), f'批量调价预览（{len(allids)} 个，超过 D1 参数上限也能算）')
    check(next(x for x in adm.ok('GET', '/models?all=1')['items'] if x['id'] == one['id'])['price'] == 33, '预览不会改价格')
    check(adm.r('POST', '/admin/models/bulk-price', {'ids': [one['id']], 'mode': 'set', 'value': 0}).json()['message'] == '积分要是 1 到 5000 的整数', '批量调价不接受 0 分（提示看得懂）')
    adm.ok('POST', '/admin/models/bulk-price', {'ids': [one['id']], 'mode': 'set', 'value': 41, 'commit': True})
    check(next(x for x in adm.ok('GET', '/models?all=1')['items'] if x['id'] == one['id'])['price'] == 41, '批量设价生效')
    adm.ok('POST', '/admin/models/bulk-price', {'ids': [one['id']], 'mode': 'rule', 'commit': True})
    back = next(x for x in adm.ok('GET', '/models?all=1')['items'] if x['id'] == one['id'])
    check(not back['customPrice'], f"恢复按规则自动算（现在 {back['price']} 分）")
    check(tea.r('POST', '/admin/models/bulk-price', {'ids': [one['id']], 'mode': 'set', 'value': 5}).status_code == 403, '老师不能改价格')
    (ROOT / '.e2e-accounts.json').write_text(json.dumps({'teacher': t['login'], 'teacherPwd': 'teacher-pass-1', 'student': f'S{suffix}1', 'studentName': '林小悦', 'tech': 'dev1', 'techPwd': 'tech-pass-1234',
        'student2': f'S{suffix}2', 'handle': mid, 'handleTitle': m['title'], 'p1': p1, 'p2': p2}, ensure_ascii=False))
    print(f'\n全部通过：{OK} 项')
finally:
    gwp.terminate(); gwp.wait(10)
    if args.keep_gateway:   # 给浏览器测试留一个正常的网关（不注入故障）
        env.pop('TAIYUE_SIM_FAIL_AT', None)
        subprocess.Popen([sys.executable, '-m', 'taiyue_gateway', 'run'], env=env, cwd=str(ROOT / 'gateway'), stdout=open('/tmp/taiyue-gateway.log', 'a'), stderr=subprocess.STDOUT, start_new_session=True)
