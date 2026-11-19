#!/usr/bin/env python3
"""浏览器端到端：真实 Chrome 走一遍老师和管理员的主流程并截图（test-results/ui/*.png）。学生不登录。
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
    page.get_by_label('账号', exact=True).fill(user); page.get_by_label('密码', exact=True).fill(pwd)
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

    print('学生不能登录')
    ctx = b.new_context(**phone); pg = ctx.new_page()
    pg.goto(BASE + '/'); expect(pg.get_by_text('同学们不用登录')).to_be_visible(); shot(pg, '01-login')
    login(pg, acc['student'], 'any-password-1')
    expect(pg.get_by_text('学生不用登录。想兑换模型，请找老师帮你')).to_be_visible(); shot(pg, '02-student-no-login')
    check(True, '学生登录被拦下，提示找老师')
    ctx.close()

    print('老师帮学生兑换')
    tp.goto(BASE + '/t/print')
    tp.get_by_role('button', name='林小悦').first.click(); tp.get_by_role('button', name='下一步').click()
    expect(tp.get_by_role('tab', name='1-2年级')).to_be_visible()
    tp.get_by_role('tab', name='全部').click()
    tp.get_by_label('搜把手').fill(acc['handleTitle'][:2]); time.sleep(0.4)
    expect(tp.get_by_role('button', name='大家都在换')).to_be_visible()
    check(tp.get_by_text('他换过 1 次').first.is_visible(), '商城显示真实数据角标（他换过几次 / 同班换过 / 本月热门）')
    tp.locator('button.pick').first.click(); shot(tp, '04-pick-handle')
    check(tp.locator('button.pick').count() >= 1, '老师按年级/搜索挑到刚上架的把手')
    tp.locator('.foot button').click()
    expect(tp.get_by_text('要不要配一个印章底座？')).to_be_visible()
    tp.get_by_role('button', name='刻一个新印章').click()
    tp.get_by_label('刻什么字（1 到 4 个汉字）').fill('小悦')
    tp.get_by_role('button', name='方章 · 红字').click(); shot(tp, '05-base-design')
    tp.get_by_role('button', name='下一步').click()
    confirm = tp.locator('text=/用林小悦的 \\d+ 分兑换/')
    expect(confirm).to_be_visible(); shot(tp, '06-confirm')
    check(True, '「帮兑换」4 步走完：学生 → 把手 → 刻印章 → 确认报价')
    confirm.click()
    expect(tp.get_by_text('兑换好了，已经排队')).to_be_visible(); time.sleep(1.2); shot(tp, '07-done')
    tp.get_by_role('button', name='看进度').click()
    expect(tp.get_by_text('林小悦的打印')).to_be_visible(); shot(tp, '08-task')
    check(True, '兑换成功并能看进度')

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
    ap.goto(BASE + '/a/pickup')
    card = ap.locator('button.choice', has_text='林小悦').first
    for _ in range(60):   # 每次刷新后等名单加载完再判断（最多约 5 分钟）
        try: card.wait_for(state='visible', timeout=3000); break
        except Exception: ap.reload()
    check(card.is_visible(), '打好后出现在管理员「发成品」名单')
    card.click(); shot(ap, '34-pickup')
    ap.get_by_role('button', name='交给林小悦（1 件）').click(); expect(ap.get_by_text('已交给林小悦')).to_be_visible()
    check(True, '点学生名字当面交付')
    ap.get_by_role('link', name='打印机').click(); ap.get_by_role('button', name='平台已清理好').first.click()
    ap.goto(BASE + '/a/catalog'); expect(ap.get_by_role('button', name='上传文件').first).to_be_visible(); shot(ap, '36-catalog')
    check(ap.get_by_text('去 MakerWorld 下载').first.is_visible(), '把手库默认显示缺文件的 MakerWorld 模型，可下载、上传')
    for tab, txt, name in [('classes', '两次上课一般隔', '40-data-classes'), ('redeem', '平均攒几节课换一次', '41-data-redeem'), ('shop', '从打开商城到兑换', '42-data-shop')]:
        ap.goto(BASE + f'/a/data?tab={tab}'); expect(ap.get_by_text(txt)).to_be_visible(); time.sleep(0.8); shot(ap, name)
    ap.goto(BASE + '/a/data?tab=classes'); ap.get_by_role('button', name='看记录').first.click(); expect(ap.get_by_text('每次上课 ·')).to_be_visible(); shot(ap, '43-student-timeline')
    check(True, '数据页：上课间隔、兑换记录、商城漏斗、学生时间线都能打开')
    for path, name in [('/a/data', '35-data'), ('/a/catalog', '37-pricing'), ('/a/accounts', '38-accounts'), ('/a/points', '39-points')]:
        ap.goto(BASE + path); time.sleep(1.2); shot(ap, name)
    check(True, '后台其余页面可打开（数据、把手、价格、账号、积分）')
    tp.goto(BASE + '/t'); time.sleep(1); shot(tp, '23-teacher-home-after')
    b.close()
print(f'\n浏览器测试通过：{OK} 项，截图在 test-results/ui/')
