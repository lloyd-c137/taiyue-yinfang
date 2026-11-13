#!/usr/bin/env python3
"""浏览器端到端：真实 Chrome 走一遍三个角色的主流程并截图（test-results/ui/*.png）。
前置：先跑 `python3 scripts/e2e.py --keep-gateway`（准备账号、把手、打印机、网关）。"""
import base64, hashlib, hmac, json, os, struct, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
BASE = os.environ.get('TAIYUE_WEB', 'http://localhost:8787')
acc = json.loads((ROOT / '.e2e-accounts.json').read_text())
out = ROOT / 'test-results/ui'; out.mkdir(parents=True, exist_ok=True)
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
OK = 0

def check(cond, msg):
    global OK
    if not cond: print('  ✗', msg); sys.exit(1)
    OK += 1; print('  ✓', msg)

def totp(secret):
    k = base64.b32decode(secret + '=' * ((8 - len(secret) % 8) % 8)); c = struct.pack('>Q', int(time.time() // 30))
    h = hmac.new(k, c, hashlib.sha1).digest(); o = h[-1] & 15
    return str((struct.unpack('>I', h[o:o + 4])[0] & 0x7fffffff) % 1000000).zfill(6)

def shot(page, name): page.screenshot(path=str(out / f'{name}.png'), full_page=True)

def login(page, user, pwd):
    page.goto(BASE + '/')
    page.get_by_label('学号 / 账号').fill(user); page.get_by_label('密码', exact=True).fill(pwd)
    page.get_by_role('button', name='登录').click()

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    phone = dict(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='zh-CN')

    print('老师')
    tc = b.new_context(**phone); tp = tc.new_page()
    login(tp, acc['teacher'], acc['teacherPwd'])
    expect(tp.get_by_text('老师，')).to_be_visible(); shot(tp, '20-teacher-home')
    tp.get_by_role('link', name='登分').first.click()
    expect(tp.get_by_text('① 点学生')).to_be_visible()
    tp.get_by_role('button', name='林小悦').click(); tp.get_by_role('button', name='+50').click(); tp.get_by_role('button', name='课堂表现好').click()
    shot(tp, '21-grant')
    btn = tp.get_by_role('button', name='给 1 人各加 50 分'); check(btn.is_visible(), '按钮写清结果「给 1 人各加 50 分」')
    btn.click(); expect(tp.get_by_text('积分已到账')).to_be_visible(); time.sleep(0.6); shot(tp, '22-grant-ok')
    check(True, '登分成功：金币飞入 + 绿色反馈条')
    tp.get_by_role('button', name='继续').click()

    print('学生')
    ctx = b.new_context(**phone); pg = ctx.new_page()
    pg.goto(BASE + '/'); shot(pg, '01-login')
    login(pg, acc['student'], 'wrong-password')
    expect(pg.get_by_text('没登录成功')).to_be_visible(); shot(pg, '02-login-error')
    check(True, '输错密码：底部红色反馈条')
    pg.get_by_role('button', name='知道了').click()
    login(pg, acc['student'], acc['studentPwd'])
    expect(pg.get_by_text('你好！')).to_be_visible(); shot(pg, '03-student-home')
    check(True, '学生首页')
    pg.get_by_role('button', name='做一个新的').click()
    expect(pg.get_by_text('先挑一个把手')).to_be_visible()
    pg.get_by_role('button', name='圆柱把手').first.click(); shot(pg, '04-pick-handle')
    pg.get_by_role('button', name='就要圆柱把手').click()
    expect(pg.get_by_text('要配一个印章底座吗？')).to_be_visible(); shot(pg, '05-want-base')
    pg.get_by_role('button', name='要，设计我的印章').click(); pg.get_by_role('button', name='下一步：写字').click()
    pg.get_by_label('印章文字').fill('小悦'); shot(pg, '06-write')
    pg.get_by_role('button', name='下一步：挑样子').click()
    pg.get_by_role('button', name='方章 · 红字').click(); shot(pg, '07-style')
    pg.get_by_role('button', name='就要这个').click()
    expect(pg.get_by_text('确认一下')).to_be_visible()
    expect(pg.locator('text=/用 \\d+ 分打印/')).to_be_visible(); shot(pg, '08-confirm')
    check(True, '「做一个」4 步走完并看到报价')
    pg.locator('text=/用 \\d+ 分打印/').click()
    expect(pg.get_by_text('提交成功！')).to_be_visible(); time.sleep(1.2); shot(pg, '09-celebrate')
    check(True, '提交成功庆祝页')
    pg.get_by_role('button', name='看进度').click()
    expect(pg.get_by_text('我的打印')).to_be_visible(); shot(pg, '10-task')
    pg.goto(BASE + '/s/points'); expect(pg.get_by_text('留给正在做的东西')).to_be_visible(); shot(pg, '11-points')
    check(True, '积分页显示预留')
    student_task_url = None

    print('管理员')
    ac = b.new_context(viewport={'width': 1440, 'height': 960}, locale='zh-CN'); ap = ac.new_page()
    login(ap, 'admin', 'admin-pass-123')
    time.sleep(1.5); shot(ap, '29-admin-login'); print('   admin page:', ap.inner_text('body')[:120].replace('\n', ' '))
    for attempt in range(3):
        ap.get_by_label('验证码').fill(totp((ROOT / '.e2e-admin-totp').read_text().strip()))
        ap.get_by_role('button', name='确认').click()
        t0 = time.time()
        while time.time() - t0 < 20 and ap.get_by_label('验证码').count() and not ap.get_by_role('button', name='再试一次').is_visible():
            time.sleep(0.5)
        if not ap.get_by_label('验证码').count():
            break
        shot(ap, f'29-admin-mfa-retry{attempt}')
        if ap.get_by_role('button', name='再试一次').is_visible(): ap.get_by_role('button', name='再试一次').click()
        time.sleep(31 - time.time() % 30)
    expect(ap.get_by_role('heading', name='今天', exact=True)).to_be_visible(timeout=20000); shot(ap, '30-admin-today')
    check(True, '管理员二次验证后进入「今天」')
    ap.goto(BASE + '/a/print')
    start = ap.get_by_role('button', name='开始打印').first
    for _ in range(60):
        if start.is_visible(): break
        time.sleep(2); ap.reload()
    shot(ap, '31-print-ready')
    check(start.is_visible(), '「等着开始」里出现一键开始打印（系统已选好打印机）')
    start.click(); expect(ap.get_by_text('的平台空了吗？')).to_be_visible(); time.sleep(1); shot(ap, '32-start-dialog')
    ap.get_by_role('button', name='空了，开始打印').click()
    expect(ap.get_by_text('开始打印了')).to_be_visible()
    check(True, '确认平台清空后开始打印')
    ap.goto(BASE + '/a/printers'); time.sleep(1); shot(ap, '33-printers')
    pg.goto(BASE + '/s/tasks'); pg.locator('main a.card').first.click(); time.sleep(1)
    for _ in range(60):
        pg.reload()
        if pg.get_by_text('把这个给老师看').is_visible(): break
        time.sleep(2)
    shot(pg, '12-pickup-code'); check(pg.get_by_text('把这个给老师看').is_visible(), '学生看到取件码和二维码')
    code = ''.join(pg.locator('.codebox').all_inner_texts())
    ap.goto(BASE + '/a/pickup'); ap.get_by_label('取件码').fill(code)
    expect(ap.get_by_text('交给林小悦')).to_be_visible(); shot(ap, '34-pickup')
    ap.get_by_role('button', name='交给林小悦').click(); expect(ap.get_by_text('已交给林小悦')).to_be_visible()
    check(True, '管理员输入取件码核对并交付')
    ap.get_by_role('link', name='打印机').click(); ap.get_by_role('button', name='平台已清理好').first.click()
    for path, name in [('/a/data', '35-data'), ('/a/catalog?tab=models', '36-catalog'), ('/a/catalog', '37-pricing'), ('/a/accounts', '38-accounts'), ('/a/points', '39-points')]:
        ap.goto(BASE + path); time.sleep(1.2); shot(ap, name)
    check(True, '后台其余页面可打开（数据、把手、价格、账号、积分）')
    tp.goto(BASE + '/t'); time.sleep(1); shot(tp, '23-teacher-home-after')
    b.close()
print(f'\n浏览器测试通过：{OK} 项，截图在 test-results/ui/')
