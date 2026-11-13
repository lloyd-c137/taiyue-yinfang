"""太悦印坊 设计画布 V1.1 —— 零学习成本版。复用 gen.py 的组件与动效库。"""
import json, os, sys, datetime

SRC = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gen.py'), encoding='utf-8').read()
helpers = SRC[:SRC.index('# ================= Main: design language')]
motion = SRC[SRC.index('# ================= Motion prototypes'):SRC.index('# ---------- canvas.json ----------')]
ns = {'__name__': 'gen_helpers'}
sys.argv = [sys.argv[0], sys.argv[1]]
exec(helpers, ns)
g = ns
# --- V1.1 global tweaks: bigger secondary text, new icons ---
g['CSS'] = g['CSS'].replace('.lbl{font-size:13px;', '.lbl{font-size:14px;').replace(
    '.pill{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 11px;border-radius:999px;font-size:13px;',
    '.pill{display:inline-flex;align-items:center;gap:5px;height:30px;padding:0 12px;border-radius:999px;font-size:14px;') + '''
.big{font-size:17px;font-weight:800}
.note{font-size:15px;font-weight:700;color:#6E6E6E;line-height:1.5}
.link{background:none;border:0;font-family:inherit;font-size:16px;font-weight:800;color:#0B66A0;text-decoration:none;cursor:pointer;min-height:44px;display:inline-flex;align-items:center;gap:6px}
.step{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;font-size:14px;font-weight:800;color:#8C8C8C}
.step i{width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#EFEDE9;color:#8C8C8C;font-style:normal;font-size:16px;font-weight:900}
.step.done{color:#2B6E1C}.step.done i{background:#3E9F2B;color:#fff}
.step.now{color:#0B66A0}.step.now i{background:#1A8FD6;color:#fff;box-shadow:0 0 0 5px #CDE9FA}
.todo{display:flex;align-items:center;gap:16px;padding:16px 18px}
.todo .n{width:56px;height:56px;border-radius:16px;display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:900;flex:none}
.pick{position:relative;display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px 4px;border-radius:16px;border:2px solid transparent;background:none;font-family:inherit;font-size:15px;font-weight:800;color:#3C3C3C;cursor:pointer}
.pick.on{background:#E0F2FD;border-color:#7CC4EE;color:#0B66A0}
.pick .tick{position:absolute;top:4px;right:10px;width:24px;height:24px;border-radius:50%;background:#1A8FD6;color:#fff;display:flex;align-items:center;justify-content:center;border:2px solid #fff}
.swatch{display:flex;flex-direction:column;align-items:center;gap:6px;background:none;border:0;font-family:inherit;font-size:15px;font-weight:800;color:#3C3C3C;cursor:pointer}
.swatch span{width:52px;height:52px;border-radius:50%}
.swatch.on span{box-shadow:0 0 0 4px #fff,0 0 0 7px #1A8FD6}
.overlay{position:absolute;inset:0;background:rgba(40,36,30,.45);display:flex;align-items:center;justify-content:center;z-index:10}
'''
g['P']['eye'] = '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'
g['P']['sparkle'] = '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>'
g['P']['broken'] = '<path d="M4 4h7l-2 6 4 2-2 8H4z"/><path d="M14 4h6v16h-5l2-7-4-2z"/>'
g['P']['type'] = '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>'
g['P']['more'] = '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'
ic, coin, mascot, obj, qr, av, board, scroll, footer, sub_top = (g[k] for k in ('ic', 'coin', 'mascot', 'obj', 'qr', 'av', 'board', 'scroll', 'footer', 'sub_top'))
TICK = '<span class="tick">' + g['ic']('check', 14, sw=3.4) + '</span>'
PROJ = g['PROJ']

def seal(text='山高水长', size=72, mode='zhu', shape='rr', ff="STKaiti, KaiTi, 'Kaiti SC', serif"):
    chars = list(text); ink = '#D23B32'
    r = {'sq': 2, 'rr': 10, 'circle': 50}[shape]
    fill = ink if mode == 'bai' else '#FBF7EF'; fg = '#FBF7EF' if mode == 'bai' else ink
    if len(chars) == 4:
        pos, fs = ([(70, 32), (70, 70), (30, 32), (30, 70)], 32) if shape == 'circle' else ([(73, 30), (73, 72), (27, 30), (27, 72)], 36)
    elif len(chars) == 2:
        pos, fs = [(50, 30), (50, 72)], 38
    else:
        pos, fs = [(50, 52)], 58
    txt = ''.join(f'<text x="{x}" y="{y + 13}" text-anchor="middle" font-size="{fs}" font-family="{ff}" font-weight="700" fill="{fg}">{c}</text>' for c, (x, y) in zip(chars, pos))
    return (f'<svg style="width:{size}px;height:{size}px;flex:none" viewBox="0 0 100 100" role="img" aria-label="印章：{text}">'
            f'<rect x="3" y="3" width="94" height="94" rx="{r}" fill="{fill}" stroke="{ink}" stroke-width="5"/>{txt}</svg>')
g['seal'] = seal
TOYS = {
 'bear': ('小熊', '<circle cx="30" cy="22" r="10"/><circle cx="70" cy="22" r="10"/><circle cx="50" cy="42" r="26"/><ellipse cx="50" cy="84" rx="30" ry="22"/>',
          '<circle cx="30" cy="22" r="5" fill="#F6C6A8"/><circle cx="70" cy="22" r="5" fill="#F6C6A8"/><ellipse cx="50" cy="52" rx="11" ry="8" fill="#F6E3D0"/><circle cx="41" cy="38" r="3.4" fill="#2A1A18"/><circle cx="59" cy="38" r="3.4" fill="#2A1A18"/><ellipse cx="50" cy="49" rx="4" ry="3" fill="#2A1A18"/>'),
 'rabbit': ('兔子', '<rect x="33" y="0" width="12" height="36" rx="6"/><rect x="55" y="0" width="12" height="36" rx="6"/><circle cx="50" cy="44" r="24"/><ellipse cx="50" cy="86" rx="28" ry="20"/>',
          '<rect x="36" y="5" width="6" height="26" rx="3" fill="#F6C6C2"/><rect x="58" y="5" width="6" height="26" rx="3" fill="#F6C6C2"/><circle cx="42" cy="42" r="3.4" fill="#2A1A18"/><circle cx="58" cy="42" r="3.4" fill="#2A1A18"/><path d="M46 52 q4 4 8 0" stroke="#2A1A18" stroke-width="2.5" fill="none" stroke-linecap="round"/>'),
 'dino': ('小恐龙', '<path d="M20 100 Q14 60 40 50 Q38 22 60 18 Q82 16 84 36 Q86 50 70 52 Q80 70 76 100 Z"/>',
          '<path d="M40 50 l6 -10 l6 8 l6 -12 l6 10" fill="#fff" opacity=".55"/><circle cx="70" cy="32" r="4" fill="#2A1A18"/><path d="M74 44 q-6 4 -12 2" stroke="#2A1A18" stroke-width="2.5" fill="none" stroke-linecap="round"/>'),
 'cat': ('小猫', '<path d="M24 36 L28 8 L44 24 Z"/><path d="M76 36 L72 8 L56 24 Z"/><circle cx="50" cy="42" r="26"/><ellipse cx="50" cy="86" rx="28" ry="20"/>',
          '<path d="M30 30 L31 16 L39 24 Z" fill="#F6C6C2"/><path d="M70 30 L69 16 L61 24 Z" fill="#F6C6C2"/><ellipse cx="41" cy="40" rx="3.2" ry="4.4" fill="#2A1A18"/><ellipse cx="59" cy="40" rx="3.2" ry="4.4" fill="#2A1A18"/><path d="M50 48 l-3 3 h6 z" fill="#E88A8A"/><path d="M30 50 h-12 M30 54 h-12 M70 50 h12 M70 54 h12" stroke="#2A1A18" stroke-width="1.6"/>'),
 'rocket': ('小火箭', '<path d="M50 2 Q72 24 70 70 L30 70 Q28 24 50 2 Z"/><path d="M30 56 L16 84 L32 78 Z"/><path d="M70 56 L84 84 L68 78 Z"/><rect x="34" y="70" width="32" height="30" rx="6"/>',
          '<circle cx="50" cy="38" r="9" fill="#fff"/><circle cx="50" cy="38" r="5" fill="#7CC4EE"/><path d="M40 100 l4 8 l6 -8 l6 8 l4 -8" fill="#F5B90F"/>'),
 'classic': ('圆柱把手', '<ellipse cx="50" cy="14" rx="26" ry="10"/><rect x="36" y="14" width="28" height="86" rx="10"/>', '<ellipse cx="50" cy="12" rx="18" ry="5" fill="#fff" opacity=".35"/>'),
}
def toy(kind, size=100, color='#F29A1F', rail=True):
    name, shape, face = TOYS[kind]
    railsvg = '<path d="M38 104 h24 l4 12 h-32 z" fill="#9A948A"/>' if rail else ''
    return (f'<svg style="width:{size}px;height:{size * 1.2:.0f}px;flex:none" viewBox="0 0 100 120" role="img" aria-label="{name}把手">'
            f'<g fill="{color}">{shape}</g>{face}{railsvg}</svg>')
def kit(kind, text='小悦', size=120, tcolor='#F29A1F', bcolor='#D23B32'):
    name, shape, face = TOYS[kind]
    return (f'<svg style="width:{size}px;height:{size * 1.5:.0f}px;flex:none" viewBox="0 0 100 150" role="img" aria-label="{name}把手装在「{text}」印章底座上">'
            f'<g transform="translate(10 0) scale(.8)"><g fill="{tcolor}">{shape}</g>{face}</g>'
            f'<rect x="32" y="94" width="36" height="22" rx="4" fill="#9A948A"/><rect x="36" y="98" width="28" height="8" rx="2" fill="#7A746A"/>'
            f'<rect x="10" y="116" width="80" height="28" rx="6" fill="{bcolor}"/><rect x="10" y="138" width="80" height="6" rx="3" fill="#00000022"/></svg>')
KAI = "STKaiti, KaiTi, 'Kaiti SC', serif"; SONG = "STSong, SimSun, 'Songti SC', serif"; LI = "STLiti, LiSu, 'Baoli SC', serif"

boards = []
def add(f, label, w, h, row, page=False, inter=False):
    boards.append((f, label, w, h, row, page, inter))

# Student-facing status words (5 + problem)
SS = {'wait': ('p-amber', '等老师同意', 'hour'), 'queue': ('p-sky', '排队中', 'list'), 'print': ('p-skyx', '打印中', 'printer'),
      'ready': ('p-bam', '可以取了', 'gift'), 'gone': ('p-gray', '已取走', 'check'), 'oops': ('p-red', '出了点问题，老师在处理', 'alert')}
def ss(k):
    c, t, i = SS[k]; return f'<span class="pill {c}">{ic(i, 16, sw=2.8)}{t}</span>'

def s_tabs(active):
    items = [('home', '首页'), ('plus', '做一个'), ('printer', '我的打印'), ('coins', '积分')]
    return '<nav class="tabbar" aria-label="学生导航">' + ''.join(
        f'<a href="#" class="tab{" on" if i == active else ""}" style="min-width:76px;font-size:14px">{ic(n, 28)}{t}</a>' for i, (n, t) in enumerate(items)) + '</nav>'
def t_tabs(active):
    items = [('home', '工作台'), ('coins', '登分'), ('printer', '帮打印'), ('gift', '发成品')]
    return '<nav class="tabbar" aria-label="老师导航">' + ''.join(
        f'<a href="#" class="tab{" on" if i == active else ""}" style="min-width:76px;font-size:14px">{ic(n, 28)}{t}</a>' for i, (n, t) in enumerate(items)) + '</nav>'
def s_top(points='260'):
    return (f'<header class="topbar"><div style="display:flex;align-items:center;gap:10px">{mascot(34)}<span style="font-size:18px;font-weight:900;color:#D23B32">太悦印坊</span></div>'
            f'<a href="#" class="pill p-gold" style="height:40px;font-size:17px;text-decoration:none" aria-label="我的积分 {points} 分">{coin(22)}{points} 分</a></header>')
def steps(names, cur):
    out = '<div style="display:flex;gap:4px;align-items:flex-start">'
    for i, n in enumerate(names):
        cls = 'done' if i < cur else ('now' if i == cur else '')
        out += f'<div class="step {cls}"><i>{ic("check", 18, sw=3.2) if i < cur else i + 1}</i>{n}</div>'
    return out + '</div>'
def btn_footer(text, cls='btn-g', extra=''):
    return footer(f'{extra}<button class="btn {cls}" style="width:100%">{text}</button>')

# ================= Rules board =================
rules = [('一页一件事', '标题就是要做的事', '登分', 'home'), ('一个主按钮', '写清结果：「给 3 人各加 20 分」', '确认', 'check'),
         ('不用学的词', '「打印开始才扣分」', '冻结积分', 'type'), ('默认就对', '材料按物品自动选', '选 PLA / PETG', 'sparkle'),
         ('看图选择', '直接看成品图挑样子', '朱文 / 白文', 'eye'), ('最多 3 步', '每步都有进度', '5 步向导', 'list'),
         ('出错给出路', '「换好料了，再看一下」', 'HMS 0300-1A00', 'alert'), ('字大点得准', '正文 16+，按钮 48+', '12px 灰字', 'search'),
         ('少即是多', '细节点开才看', '温度、层数、版本号', 'minus'), ('同样的事同样做', '各角色同一操作长得一样', '每页一种样子', 'grid')]
cards = ''.join(f'''<div class="card" style="padding:18px;display:flex;flex-direction:column;gap:10px">
 <div style="display:flex;align-items:center;gap:10px"><span style="width:40px;height:40px;border-radius:12px;background:#E0F2FD;color:#0B66A0;display:flex;align-items:center;justify-content:center">{ic(i, 22)}</span><b style="font-size:18px">U{n + 1} {t}</b></div>
 <div style="display:flex;gap:8px;align-items:center;font-weight:800;font-size:15px;color:#2B6E1C">{ic('check', 18, sw=3)}{good}</div>
 <div style="display:flex;gap:8px;align-items:center;font-weight:800;font-size:15px;color:#B42A22;text-decoration:line-through">{ic('x', 18, sw=3)}{bad}</div></div>'''
                for n, (t, good, bad, i) in enumerate(rules))
body = f'''<div style="padding:48px 56px;display:flex;flex-direction:column;gap:26px;flex:1;background:#F8F6F2">
 <div style="display:flex;gap:24px;align-items:center">{mascot(96, 'open')}<div><h1 style="font-size:36px;font-weight:900">零学习成本原则</h1>
  <p class="note" style="font-size:18px;margin-top:6px">第一次打开就会用。每个页面上线前逐条检查（详见 docs/12-UX-AUDIT.md）</p></div></div>
 <div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:18px">{cards}</div>
 <div class="card" style="padding:18px 22px;display:flex;gap:14px;align-items:center;background:#E3F6DC;border-color:#BFE6B2;color:#2B6E1C">{ic('users', 28)}
  <b style="font-size:17px">上线验收：找 5 位没用过的学生和老师，不讲解，完成「登分」「提交印章打印」「发成品」，每项 30 秒内完成率 ≥ 80%</b></div></div>'''
board('Rules.dc.html', '零学习成本原则', 1440, 760, body); add('Rules.dc.html', '零学习成本原则', 1440, 760, 0)

# ================= Assembly explainer =================
body = f'''<div style="padding:48px 56px;display:flex;flex-direction:column;gap:28px;flex:1;background:#F8F6F2">
 <div><h1 style="font-size:36px;font-weight:900">一件作品 = 玩具把手 + 印章底座</h1><p class="note" style="font-size:18px;margin-top:6px">把手必选，底座可选；中间用统一的卡槽连接，把手可以随时换（详见 docs/13）</p></div>
 <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px">
  <div class="card" style="padding:24px;display:flex;flex-direction:column;align-items:center;gap:14px"><div style="display:flex;gap:10px;align-items:flex-end">{toy('bear', 90)}{toy('rabbit', 90, '#F4EEDF')}{toy('dino', 90, '#3E9F2B')}</div>
   <b style="font-size:22px">① 玩具把手 · 必选</b><p class="note" style="text-align:center">小熊、兔子、恐龙、火箭……<br>底部都有同样的灰色卡扣</p></div>
  <div class="card" style="padding:24px;display:flex;flex-direction:column;align-items:center;gap:14px"><div style="display:flex;gap:18px;align-items:center">{seal('小悦', 96)}
   <svg style="width:110px;height:70px" viewBox="0 0 110 70" aria-hidden="true"><rect x="5" y="40" width="100" height="26" rx="6" fill="#D23B32"/><rect x="33" y="14" width="44" height="26" rx="4" fill="#9A948A"/><rect x="40" y="20" width="30" height="10" rx="2" fill="#7A746A"/></svg></div>
   <b style="font-size:22px">② 印章底座 · 可选</b><p class="note" style="text-align:center">学生自己设计的印面<br>背面固定有卡槽</p></div>
  <div class="card" style="padding:24px;display:flex;flex-direction:column;align-items:center;gap:14px"><div style="display:flex;gap:16px;align-items:flex-end">{kit('bear', size=86)}<span style="font-size:28px;font-weight:900;color:#6E6E6E;align-self:center">⇄</span>{kit('rocket', size=86, tcolor='#1A8FD6')}</div>
   <b style="font-size:22px">③ 推进卡槽、插上销</b><p class="note" style="text-align:center">拔掉销就能换把手<br>销和卡簧由门店装好再交给学生</p></div></div>
 <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px">
  <div class="card" style="padding:18px 22px;display:flex;gap:12px;align-items:center"><span class="pill p-sky" style="height:36px;font-size:16px">只要把手</span><span class="big">已经有底座，换个新造型</span></div>
  <div class="card" style="padding:18px 22px;display:flex;gap:12px;align-items:center"><span class="pill p-bam" style="height:36px;font-size:16px">把手 + 底座</span><span class="big">第一次做，或想要新的印面</span></div>
  <div class="card" style="padding:18px 22px;display:flex;gap:12px;align-items:center"><span class="pill p-amber" style="height:36px;font-size:16px">积分</span><span class="big">把手的分 + 底座的分（如有）</span></div></div></div>'''
board('Assembly.dc.html', '一件作品怎么组成', 1440, 760, body); add('Assembly.dc.html', '产品结构：把手 + 底座', 1440, 760, 0)

# ================= Student =================
body = f'''
<main style="flex:1;display:flex;flex-direction:column;align-items:center;padding:56px 26px 26px;gap:22px;background:#fff">
 {mascot(132, 'open', 'wave')}
 <h1 style="font-size:28px;font-weight:900;text-align:center">欢迎回到太悦印坊</h1>
 <div style="display:flex;flex-direction:column;gap:16px;width:100%;margin-top:8px">
  <div class="field"><label for="acc" style="font-size:16px">学号</label><input id="acc" class="input" value="S2026001"></div>
  <div class="field"><label for="pwd" style="font-size:16px">密码</label><div style="position:relative"><input id="pwd" class="input" type="password" value="password1">
   <button type="button" class="link" style="position:absolute;right:10px;top:4px">{ic('eye', 22)}显示</button></div></div>
  <button type="button" class="btn btn-g" style="margin-top:10px">登录</button>
 </div>
 <p class="note" style="text-align:center;margin-top:auto">忘记密码？找你的老师重置就行</p>
</main>'''
board('S-Login.dc.html', '学生 · 登录', 390, 844, body); add('S-Login.dc.html', '学生 · 登录', 390, 844, 1)

body = s_top() + scroll(f'''
 <h1 style="font-size:26px;font-weight:900">林小悦，你好！</h1>
 <a href="#" class="card" style="padding:18px;display:flex;flex-direction:column;gap:14px;text-decoration:none;color:#3C3C3C;border-color:#B5DDF6">
  <div style="display:flex;gap:14px;align-items:center"><div class="paper" style="border-radius:14px;padding:6px 12px">{kit('bear', size=56)}</div>
   <div style="display:flex;flex-direction:column;gap:8px"><b style="font-size:19px">小熊 +「小悦」印章</b>{ss('print')}</div></div>
  <div class="bar sky"><i style="width:64%"></i></div>
  <span class="big" style="color:#0B66A0">还要 18 分钟，好了会通知你</span></a>
 <a href="#" class="card" style="padding:16px 18px;display:flex;align-items:center;gap:14px;text-decoration:none;color:#3C3C3C">
  <div class="paper" style="width:64px;border-radius:12px;display:flex;justify-content:center;padding:4px">{toy('dino', 46, '#3E9F2B')}</div><b style="flex:1;font-size:17px">小恐龙把手</b>{ss('queue')}</a>
 <div style="margin-top:auto"><a href="#" class="btn btn-p" style="width:100%;min-height:64px;font-size:20px">{ic('plus', 26, sw=3)}做一个新的</a></div>''') + s_tabs(0)
board('S-Home.dc.html', '学生 · 首页', 390, 844, body); add('S-Home.dc.html', '学生 · 首页', 390, 844, 1)

def studio_top(cur):
    return (f'<header class="topbar" style="height:auto;padding:12px 14px;flex-direction:column;align-items:stretch;gap:8px">'
            f'<div style="display:flex;align-items:center;justify-content:space-between"><button class="iconbtn" aria-label="关闭">{ic("x", 26)}</button>'
            f'<b style="font-size:17px">做一个</b><div style="width:44px"></div></div>{steps(["把手", "写字", "样子", "确认"], cur)}</header>')
hs = [('bear', '#F29A1F', 30, 0, True), ('rabbit', '#F4EEDF', 30, 0, False), ('dino', '#3E9F2B', 40, 0, False),
      ('cat', '#2A2A2A', 30, 0, False), ('rocket', '#1A8FD6', 50, 0, False), ('classic', '#B07A4C', 20, 0, False)]
mc = ''.join(f'''<button class="pick{" on" if on else ""}" style="border:2px solid {"#7CC4EE" if on else "#E6E3DE"};border-bottom-width:4px;background:{"#E0F2FD" if on else "#fff"};padding:12px 6px 10px">
 <div class="paper" style="width:100%;border-radius:12px;display:flex;justify-content:center;padding:6px 0">{toy(k, 78, c)}</div><b style="font-size:17px">{TOYS[k][0]}</b>
 <span class="coin" style="font-size:16px">{coin(18)}{p} 分</span>{TICK if on else ""}</button>''' for k, c, p, lack, on in hs)
body = studio_top(0) + scroll(f'''
 <h1 style="font-size:26px;font-weight:900">先挑一个把手</h1>
 <div style="display:flex;gap:8px"><span class="chip on">全部</span><span class="chip">动物</span><span class="chip">交通</span><span class="chip">经典</span></div>
 <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">{mc}</div>''', gap='14px') + btn_footer('就要小熊')
board('S-Models.dc.html', '学生 · 做一个 ① 挑把手', 390, 844, body); add('S-Models.dc.html', '做一个 ① 挑把手（必选）', 390, 844, 1)

boxes = ''.join(f'<span style="width:70px;height:78px;border-radius:14px;border:2px solid {"#7CC4EE" if i == 2 else "#E6E3DE"};border-bottom-width:4px;display:flex;align-items:center;justify-content:center;font-family:{KAI};font-size:42px;color:#3C3C3C;background:#fff">{c}</span>'
                for i, c in enumerate(['小', '悦', '', '']))
body = studio_top(1) + scroll(f'''
 <h1 style="font-size:26px;font-weight:900">印章上刻什么字？</h1>
 <p class="note">1 到 4 个字，比如你的名字</p>
 <div style="display:flex;gap:10px;justify-content:center" aria-label="已输入：小悦">{boxes}</div>
 <div style="display:flex;flex-direction:column;gap:10px"><span class="lbl">也可以点一个</span>
  <div style="display:flex;gap:8px;flex-wrap:wrap"><span class="chip">林小悦</span><span class="chip">山高水长</span><span class="chip">福</span><span class="chip">上善若水</span></div></div>
 <div class="paper" style="border-radius:16px;padding:16px;display:flex;align-items:center;gap:14px;margin-top:auto">{seal('小悦', 72)}<span class="note">刻出来大概是这样，下一步挑样子</span></div>''', gap='16px') + btn_footer('下一步：挑样子')
board('S-Write.dc.html', '学生 · 做一个 ③ 写字', 390, 844, body); add('S-Write.dc.html', '做一个 ③ 底座：写字', 390, 844, 1)

styles = [('方章 · 篆体', 'sq', 'zhu', KAI, True), ('方章 · 楷书', 'rr', 'zhu', SONG, False), ('圆章', 'circle', 'zhu', KAI, False),
          ('白字方章', 'sq', 'bai', KAI, False), ('白字圆章', 'circle', 'bai', LI, False), ('长章', 'rr', 'bai', SONG, False)]
sc = ''.join(f'''<button class="pick{" on" if on else ""}">{seal('小悦', 92, m, sh, ff)}{n}{TICK if on else ''}</button>''' for n, sh, m, ff, on in styles)
body = studio_top(2) + scroll(f'''
 <h1 style="font-size:26px;font-weight:900">挑一个你喜欢的样子</h1>
 <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px">{sc}</div>
 <p class="note">红字 = 盖出来字是红的；白字 = 盖出来底是红的</p>
 <button class="link" style="align-self:flex-start">{ic('more', 22)}更多调整：字的大小、位置、边框</button>''', gap='14px') + btn_footer('就要这个')
board('S-Studio.dc.html', '学生 · 做一个 ④ 挑样子', 390, 844, body); add('S-Studio.dc.html', '做一个 ④ 底座：挑样子', 390, 844, 1)

def big_opt(on, title, sub, art):
    return (f'<button class="pick{" on" if on else ""}" style="flex-direction:row;gap:14px;padding:14px;border:2px solid {"#7CC4EE" if on else "#E6E3DE"};border-bottom-width:4px;background:{"#E0F2FD" if on else "#fff"};justify-content:flex-start;text-align:left">'
            f'<div class="paper" style="width:96px;height:118px;border-radius:14px;display:flex;align-items:center;justify-content:center;flex:none">{art}</div>'
            f'<span style="display:flex;flex-direction:column;gap:4px"><b style="font-size:19px">{title}</b><span class="note" style="{"color:#0B66A0" if on else ""}">{sub}</span></span>'
            f'{TICK if on else ""}</button>')
body = studio_top(1).replace('<div class="step now"><i>2</i>写字', '<div class="step now"><i>2</i>底座') + scroll(f'''
 <h1 style="font-size:26px;font-weight:900">要配一个印章底座吗？</h1>
 <div class="card" style="padding:12px 14px;display:flex;gap:12px;align-items:center;background:#FFF6D6;border-color:#F3D98C">
  <div style="display:flex;align-items:center;gap:2px">{toy('bear', 40)}<span style="color:#8A5D00">{ic('chev', 18)}</span>{kit('bear', size=34)}</div>
  <span class="big" style="flex:1;font-size:15px;color:#8A5D00">把手可以从底座上推下来，换别的把手</span><button class="iconbtn" aria-label="知道了，关闭提示" style="color:#8A5D00">{ic('x', 20)}</button></div>
 {big_opt(True, '要，设计我的印章', '刻上你的名字 · +58 分', kit('bear', size=76))}
 {big_opt(False, '不用，只要把手', '装到我已经有的底座上', toy('bear', 74))}''', gap='14px') + btn_footer('下一步：写字')
board('S-Base.dc.html', '学生 · 做一个 ② 要底座吗', 390, 844, body); add('S-Base.dc.html', '做一个 ② 要底座吗（可选）', 390, 844, 1)

sw = ''.join(f'<button class="swatch{" on" if on else ""}"><span style="background:{c};{"border:2px solid #E6E3DE" if n == "白色" else ""}"></span>{n}</button>'
             for n, c, on in [('红色', '#D23B32', True), ('黑色', '#2A2A2A', False), ('白色', '#F4EEDF', False), ('绿色', '#4E8A5E', False)])
sw_h = ''.join(f'<button class="swatch{" on" if on else ""}"><span style="background:{c};{"border:2px solid #E6E3DE" if n == "白色" else ""}"></span>{n}</button>'
             for n, c, on in [('橙色', '#F29A1F', True), ('白色', '#F4EEDF', False), ('绿色', '#3E9F2B', False), ('蓝色', '#1A8FD6', False)])
body = studio_top(3) + scroll(f'''
 <h1 style="font-size:24px;font-weight:900">确认一下</h1>
 <div class="paper" style="border-radius:18px;padding:12px 18px;display:flex;align-items:center;gap:16px">{kit('bear', size=78)}
  <div style="display:flex;flex-direction:column;gap:8px">{seal('小悦', 54)}<b style="font-size:20px">小熊 +「小悦」</b></div></div>
 <div style="display:flex;flex-direction:column;gap:8px"><span class="lbl">把手颜色</span><div style="display:flex;justify-content:space-between;padding:0 6px">{sw_h}</div></div>
 <div style="display:flex;flex-direction:column;gap:8px"><span class="lbl">底座颜色</span><div style="display:flex;justify-content:space-between;padding:0 6px">{sw}</div></div>
 <div style="display:flex;justify-content:space-between;align-items:center"><span class="lbl">要几套</span>
  <div style="display:flex;align-items:center;gap:18px"><button class="iconbtn" aria-label="少一套" style="width:52px;height:52px;border:2px solid #E6E3DE;color:#8C8C8C">{ic('minus', 24)}</button><b style="font-size:24px">1</b><button class="iconbtn" aria-label="多一个" style="width:52px;height:52px;border:2px solid #E6E3DE;color:#0B66A0">{ic('plus', 24)}</button></div></div>
 <div style="display:flex;gap:10px;align-items:center" class="big">{ic('gift', 24, '#6E6E6E')}做好后到<b>前台取件柜</b>拿</div>''', gap='12px') + footer(f'''
 <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><span class="big">需要 <span style="color:#8A5D00">88 分</span>，你有 260 分</span><button class="link" style="font-size:15px">怎么算的</button></div>
 <button class="btn btn-g" style="width:100%">用 88 分打印</button><p class="note" style="text-align:center;margin-top:8px;font-size:14px">开始打印时才扣分，之前随时可以取消</p>''')
board('S-Checkout.dc.html', '学生 · 做一个 ⑤ 确认', 390, 844, body); add('S-Checkout.dc.html', '做一个 ⑤ 确认一下', 390, 844, 1)

body = sub_top('我的打印', 'back') + scroll(f'''
 {steps(['已提交', '排队', '打印', '可以取'], 2)}
 <div style="border-radius:20px;background:#1A8FD6;box-shadow:0 4px 0 #136FA8;padding:20px;color:#fff;display:flex;flex-direction:column;gap:14px">
  <div style="display:flex;align-items:center;gap:10px">{ic('printer', 32)}<b style="font-size:26px;font-weight:900">正在打印</b></div>
  <div class="bar" style="background:rgba(255,255,255,.3)"><i style="width:64%;background:#fff"></i></div>
  <span style="font-weight:800;font-size:18px">还要 18 分钟，好了会通知你</span></div>
 <div class="paper" style="border-radius:18px;padding:12px 18px;display:flex;align-items:center;gap:16px">{kit('bear', size=70)}<div style="display:flex;flex-direction:column;gap:4px"><b style="font-size:19px">小熊 +「小悦」印章</b><span class="note">橙色把手 · 红色底座</span></div></div>
 <button class="link" style="align-self:center;margin-top:auto;color:#6E6E6E">不想要了？告诉老师</button>''', gap='18px') + s_tabs(2)
board('S-Task.dc.html', '学生 · 打印进度', 390, 844, body); add('S-Task.dc.html', '学生 · 打印进度', 390, 844, 1)

code = ''.join(f'<span class="codebox">{c}</span>' for c in '483196')
body = sub_top('可以取了！', 'back') + scroll(f'''
 <p class="big" style="text-align:center;font-size:19px">把这个给老师看</p>
 <div class="card" style="padding:20px;display:flex;flex-direction:column;align-items:center;gap:16px">{qr(210)}
  <div style="display:flex;gap:8px" aria-label="取件码 483196">{code}</div></div>
 <div style="display:flex;flex-direction:column;gap:12px" class="big">
  <div style="display:flex;gap:12px;align-items:center">{ic('gift', 24, '#6E6E6E')}前台取件柜</div>
  <div style="display:flex;gap:12px;align-items:center">{ic('clock', 24, '#6E6E6E')}周二到周日 9:00–20:00</div></div>''', gap='16px') + s_tabs(2)
board('S-Pickup.dc.html', '学生 · 取件', 390, 844, body); add('S-Pickup.dc.html', '学生 · 取件', 390, 844, 1)

led = [('王老师：书写进步', '今天', '+20', 'g'), ('打印小熊 +「小悦」', '今天 · 开始打印时扣', '−88', 'a'), ('王老师：课堂表现好', '昨天', '+10', 'g'),
       ('王老师：作业没写完', '11月10日', '−5', 'r'), ('打印小恐龙把手', '11月8日', '−40', 'r'), ('张老师：作品获奖', '11月6日', '+50', 'g')]
col = {'g': '#2B6E1C', 'a': '#9A5200', 'r': '#B42A22'}
lh = ''.join(f'<div style="display:flex;align-items:center;gap:12px;min-height:66px;border-bottom:2px solid #F1EEE9"><div style="flex:1;display:flex;flex-direction:column;gap:2px"><b style="font-size:17px">{t}</b><span class="note" style="font-size:14px">{d}</span></div><b style="font-size:20px;color:{col[c]}">{a}</b></div>' for t, d, a, c in led)
body = sub_top('我的积分', 'back') + scroll(f'''
 <div style="display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px 0">{coin(64)}<b style="font-size:48px;font-weight:900;line-height:1">260 分</b>
  <span class="note">另外有 88 分留给正在打印的「小熊 + 小悦」</span></div>
 <div style="display:flex;flex-direction:column">{lh}</div>''', gap='12px') + s_tabs(3)
board('S-Points.dc.html', '学生 · 我的积分', 390, 844, body); add('S-Points.dc.html', '学生 · 积分', 390, 844, 1)

# ================= Teacher =================
def t_top():
    return (f'<header class="topbar"><div style="display:flex;align-items:center;gap:10px">{mascot(34)}<span style="font-size:18px;font-weight:900;color:#D23B32">太悦印坊</span></div>'
            f'<span class="pill p-sky" style="height:36px;font-size:15px">王老师</span></header>')
body = t_top() + scroll(f'''
 <h1 style="font-size:26px;font-weight:900">王老师，早上好</h1>
 <h2 class="sec">需要你做的</h2>
 <a href="#" class="card todo" style="text-decoration:none;color:#3C3C3C;border-color:#F6D49A"><span class="n" style="background:#FFF0D5;color:#9A5200">5</span>
  <div style="flex:1"><b style="font-size:18px">件成品等着发给学生</b></div><span class="btn btn-sm" style="background:#F29A1F;color:#3C2600;box-shadow:0 4px 0 #C77A0E">去发</span></a>
 <a href="#" class="card todo" style="text-decoration:none;color:#3C3C3C;border-color:#D9C4F7"><span class="n" style="background:#F1E8FD;color:#6B3FB0">2</span>
  <div style="flex:1"><b style="font-size:18px">个打印要你同意</b></div><span class="btn btn-p btn-sm">去看</span></a>
 <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:6px">
  <a href="#" class="btn btn-g" style="min-height:96px;flex-direction:column;gap:6px;font-size:19px">{ic('coins', 32)}登分</a>
  <a href="#" class="btn btn-b" style="min-height:96px;flex-direction:column;gap:6px;font-size:19px">{ic('printer', 32)}帮学生打印</a></div>
 <div class="card" style="padding:14px 16px;display:flex;gap:12px;align-items:center;background:#FDE3E1;border-color:#F4B9B4;color:#B42A22">{ic('alert', 26)}
  <b style="flex:1;font-size:16px">李想的兔子把手没打好，管理员在处理</b></div>''', gap='14px') + t_tabs(0)
board('T-Home.dc.html', '老师 · 工作台', 390, 844, body); add('T-Home.dc.html', '老师 · 工作台', 390, 844, 2)

kids = [('林小悦', 0, True), ('李想', 1, True), ('刘欣然', 2, True), ('卢晓', 3, False), ('黎安', 4, False), ('周子涵', 5, False), ('王一诺', 0, False), ('陈可', 1, False)]
kg = ''.join(f'<button class="pick{" on" if on else ""}">{av(n, i, 52)}{n}{TICK if on else ""}</button>' for n, i, on in kids)
amts = ''.join(f'<button class="btn {"btn-g" if a == 20 else "btn-w"}" style="min-height:56px;font-size:21px{";color:#2B6E1C" if a != 20 else ""}">+{a}</button>' for a in (5, 10, 20, 50))
body = sub_top('登分', 'back', f'<button class="iconbtn" aria-label="搜索学生">{ic("search", 24)}</button>') + scroll(f'''
 <div style="display:flex;justify-content:space-between;align-items:center"><b class="big">① 点学生</b><span class="chip on" style="height:36px">周六篆刻班 {ic('chev', 16)}</span></div>
 <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:2px">{kg}</div>
 <b class="big">② 加多少</b>
 <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px">{amts}</div>
 <b class="big">③ 为什么</b>
 <div style="display:flex;gap:8px;flex-wrap:wrap"><span class="chip">课堂表现好</span><span class="chip on">书写进步</span><span class="chip">作业完成</span><span class="chip">作品获奖</span></div>''', gap='12px') + footer(
    '<button class="btn btn-g" style="width:100%;min-height:58px;font-size:20px">给 3 人各加 20 分</button><div style="display:flex;justify-content:center;margin-top:6px"><button class="link" style="color:#6E6E6E;font-size:15px">需要扣分？</button></div>')
board('T-Points.dc.html', '老师 · 登分', 390, 844, body); add('T-Points.dc.html', '老师 · 登分（选人+加分一页完成）', 390, 844, 2)

body = sub_top('帮学生打印', 'back') + scroll(f'''
 {steps(['学生', '把手', '底座', '颜色'], 3)}
 <div class="card" style="padding:12px 14px;display:flex;gap:12px;align-items:center">{av('林', 0, 44)}<b style="flex:1;font-size:17px">林小悦</b><span class="note">有 260 分</span></div>
 <div class="card" style="padding:12px 14px;display:flex;gap:12px;align-items:center"><div class="paper" style="border-radius:12px;padding:4px 8px">{kit('bear', size=44)}</div>
  <div style="flex:1;display:flex;flex-direction:column;gap:2px"><b style="font-size:17px">小熊把手 +「小悦」底座</b><span class="note" style="font-size:14px">底座是她自己设计的</span></div></div>
 <div style="display:flex;flex-direction:column;gap:8px"><span class="lbl">把手颜色</span><div style="display:flex;justify-content:space-between;padding:0 6px">{sw_h}</div></div>
 <div style="display:flex;flex-direction:column;gap:8px"><span class="lbl">底座颜色</span><div style="display:flex;justify-content:space-between;padding:0 6px">{sw}</div></div>
 <div style="display:flex;justify-content:space-between;align-items:center"><span class="lbl">要几套</span>
  <div style="display:flex;align-items:center;gap:18px"><button class="iconbtn" aria-label="少一套" style="width:52px;height:52px;border:2px solid #E6E3DE;color:#0B66A0">{ic('minus', 24)}</button><b style="font-size:24px">2</b><button class="iconbtn" aria-label="多一套" style="width:52px;height:52px;border:2px solid #E6E3DE;color:#0B66A0">{ic('plus', 24)}</button></div></div>
 <p class="big">打印后林小悦剩 <span style="color:#8A5D00">84 分</span> · 不用等同意，直接排队</p>''', gap='12px') + btn_footer('用林小悦的 176 分打印')
board('T-NewTask.dc.html', '老师 · 帮学生打印', 390, 844, body); add('T-NewTask.dc.html', '老师 · 帮学生打印', 390, 844, 2)

pk = [('林小悦', '小熊 +「小悦」底座（已装好）', True, 0, 'kit'), ('刘欣然', '小恐龙把手', True, 2, 'dino'), ('卢晓', '小火箭把手', False, 3, 'rocket')]
ph = ''
for n, item, on, i, k in pk:
    th = f'<div class="paper" style="border-radius:12px;padding:4px 8px">{kit("bear", size=40) if k == "kit" else toy(k, 48, "#3E9F2B" if k == "dino" else "#1A8FD6")}</div>'
    ph += (f'<button class="choice{" on" if on else ""}" style="width:100%;min-height:84px">{av(n, i, 48)}<span style="flex:1;display:flex;flex-direction:column;gap:4px"><span style="font-size:18px">{n}</span>'
           f'<span class="note" style="font-size:15px;{"color:#0B66A0" if on else ""}">{item}</span></span>{th}<span class="check{" on" if on else ""}" style="width:30px;height:30px">{ic("check", 18, sw=3.2) if on else ""}</span></button>')
body = sub_top('发成品', 'back') + scroll(f'''
 <p class="big">学生在你面前？点一下他的名字</p>
 <div style="display:flex;flex-direction:column;gap:12px">{ph}</div>''', gap='14px') + btn_footer('已交给 2 位学生') + t_tabs(3)
board('T-Pickup.dc.html', '老师 · 发成品', 390, 844, body); add('T-Pickup.dc.html', '老师 · 发成品', 390, 844, 2)

iss = [('没打好', 'printer', True), ('断了 / 坏了', 'broken', False), ('字不对', 'type', False), ('其他', 'more', False)]
ih = ''.join(f'<button class="choice{" on" if on else ""}" style="flex-direction:column;justify-content:center;min-height:110px;gap:8px;font-size:18px">{ic(i, 34)}{t}</button>' for t, i, on in iss)
body = sub_top('有问题？', 'back') + scroll(f'''
 <div class="card" style="padding:14px;display:flex;gap:14px;align-items:center">{av('李', 1, 48)}<div class="paper" style="border-radius:12px;padding:5px">{seal('福', 50, 'bai', 'circle')}</div><b style="font-size:17px">李想 的「福」圆章</b></div>
 <b class="big">哪里不对？</b>
 <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">{ih}</div>
 <div class="field"><label for="d2" style="font-size:16px">想说点什么？（可以不填）</label><input id="d2" class="input" placeholder="比如：字太细，断开了"></div>
 <button class="link">{ic('plus', 22)}拍张照片（可以不拍）</button>''', gap='14px') + btn_footer('告诉管理员')
board('T-Issue.dc.html', '老师 · 反馈问题', 390, 844, body); add('T-Issue.dc.html', '老师 · 有问题', 390, 844, 2)

# ================= Admin =================
NAV = [('home', '今天', 0), ('printer', '打印', 2), ('gift', '取件', 4), ('coins', '积分', 0), ('cube', '模型和价格', 0), ('wrench', '打印机', 1), ('users', '账号和设置', 0)]
def side(active):
    items = ''.join(f'<a href="#" class="nav{" on" if t == active else ""}" style="font-size:17px;height:54px">{ic(n, 26)}{t}'
                    f'{f"<span class=\"pill p-red\" style=\"margin-left:auto\">{b}</span>" if b else ""}</a>' for n, t, b in NAV)
    return (f'<aside class="side" aria-label="管理后台导航"><div style="display:flex;align-items:center;gap:10px;padding:4px 8px 18px">{mascot(40)}'
            f'<b style="font-size:20px;font-weight:900;color:#D23B32">太悦印坊</b></div>{items}'
            f'<div style="margin-top:auto;display:flex;gap:10px;align-items:center;padding:12px 8px 0;border-top:2px solid #F1EEE9">{av("张", 1, 36)}<b style="font-size:15px">张敏</b></div></aside>')
def admin(f, title, label, active, inner, h=900, row=3, overlay=''):
    body = side(active) + f'<div style="flex:999 1 560px;min-width:0;padding:32px 36px;display:flex;flex-direction:column;gap:22px">{inner}</div>{overlay}'
    board(f, title, 1440, h, body, page=True)
    if overlay:  # overlay needs a positioned root
        p = os.path.join(PROJ, f); s = open(p, encoding='utf-8').read()
        open(p, 'w', encoding='utf-8').write(s.replace('display:flex;flex-wrap:wrap;align-items:stretch"', 'display:flex;flex-wrap:wrap;align-items:stretch;position:relative"', 1))
    add(f, label, 1440, h, row, page=True)
def head(t, sub='', actions=''):
    return (f'<div style="display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap"><div style="display:flex;flex-direction:column;gap:6px">'
            f'<h1 style="font-size:32px;font-weight:900">{t}</h1>{f"<span class=\"note\">{sub}</span>" if sub else ""}</div><div style="display:flex;gap:12px;flex-wrap:wrap">{actions}</div></div>')
def tabs(names, act):
    return '<div style="display:flex;gap:8px;flex-wrap:wrap">' + ''.join(f'<span class="chip{" on" if i == act else ""}" style="height:44px;font-size:16px">{n}</span>' for i, n in enumerate(names)) + '</div>'

todo = [('3', '个打印等着开始', '去开始', 'btn-g', '#E0F2FD', '#0B66A0'), ('2', '个打印出了问题', '去处理', 'btn-r', '#FDE3E1', '#B42A22'),
        ('1', '台打印机等着清理平台', '去清理', 'btn-b', '#FFF0D5', '#9A5200'), ('4', '件成品等学生来取（有底座的先装好销钉）', '去发放', 'btn-b', '#E3F6DC', '#2B6E1C')]
th = ''.join(f'<div class="card todo"><span class="n" style="background:{bg};color:{fg}">{n}</span><b style="flex:1;font-size:20px">{t}</b><button class="btn {c} btn-sm" style="min-width:120px">{b}</button></div>' for n, t, b, c, bg, fg in todo)
inner = head('今天', '11 月 13 日 星期五') + f'''
<h2 class="sec" style="font-size:22px">需要你处理</h2>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(520px,100%),1fr));gap:16px">{th}</div>
<h2 class="sec" style="font-size:22px;margin-top:10px">今天的情况</h2>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:16px">
 <div class="card kpi"><span class="lbl">打印了</span><b>12 件</b></div><div class="card kpi"><span class="lbl">已完成</span><b>9 件</b></div>
 <div class="card kpi"><span class="lbl">发出积分</span><b>380 分</b></div><div class="card kpi"><span class="lbl">打印机在用</span><b>2 / 3 台</b></div></div>
<a href="#" class="link" style="align-self:flex-start">看完整数据 {ic('chev', 18)}</a>'''
admin('A-Today.dc.html', '管理员 · 今天', '管理员 · 今天（首页）', '今天', inner, 820)

rows = [('林小悦', '小熊 +「小悦」底座', '橙色 + 红色', '#F29A1F', 'P2S-01', None, 'kit'),
        ('刘欣然', '小恐龙把手 ×2', '绿色', '#3E9F2B', None, '打印机里都没有绿色料', 'dino'),
        ('卢晓', '小火箭把手', '蓝色', '#1A8FD6', 'P2S-03', None, 'rocket')]
rh = ''
for n, item, cn, cc, pr, prob, k in rows:
    th = f'<div class="paper" style="border-radius:12px;padding:4px 10px">{kit("bear", size=48) if k == "kit" else toy(k, 56, cc)}</div>'
    right = (f'<span class="note" style="color:#2B6E1C;font-weight:800">用 {pr}</span><button class="btn btn-g">{ic("play", 20)}开始打印</button>' if pr else
             f'<span class="pill p-amber" style="height:36px;font-size:15px">{ic("alert", 16, sw=2.8)}{prob}</span><button class="btn btn-w">换好料了，再看一下</button>')
    rh += (f'<div class="card" style="padding:16px 18px;display:flex;align-items:center;gap:16px;flex-wrap:wrap">{th}<div style="flex:1;min-width:200px;display:flex;flex-direction:column;gap:4px">'
           f'<b style="font-size:19px">{n} · {item}</b><span class="note" style="display:flex;align-items:center;gap:8px"><span style="width:16px;height:16px;border-radius:50%;background:{cc}"></span>{cn}</span></div>{right}</div>')
dialog = f'''<div class="overlay" role="dialog" aria-label="开始打印前确认"><div class="card a-fade" style="width:520px;padding:28px;display:flex;flex-direction:column;gap:18px;border-bottom-width:6px">
 <h2 style="font-size:26px;font-weight:900">P2S-01 的平台空了吗？</h2>
 <div class="paper" style="border-radius:16px;height:150px;display:flex;align-items:center;justify-content:center">
  <svg style="width:260px;height:120px" viewBox="0 0 260 120" role="img" aria-label="示意：空的打印平台"><rect x="10" y="10" width="240" height="100" rx="10" fill="#fff" stroke="#CFCAC2" stroke-width="4"/>
  <rect x="30" y="70" width="200" height="22" rx="4" fill="#3C3C3C"/><path d="M60 30h140" stroke="#CFCAC2" stroke-width="6" stroke-linecap="round"/><rect x="118" y="24" width="24" height="26" rx="4" fill="#9A948A"/>
  <circle cx="226" cy="30" r="14" fill="#3E9F2B"/><path d="M219 30l5 5 9-10" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round"/></svg></div>
 <p class="big" style="line-height:1.5">走过去看一眼：上一件作品已经拿走，平台上没有残渣，再开始。</p>
 <div style="display:flex;gap:10px;align-items:center;color:#2B6E1C;font-weight:800">{ic('check', 20, sw=3)}打印机、料、文件都检查过了</div>
 <div style="display:flex;gap:12px"><button class="btn btn-g" style="flex:2">空了，开始打印</button><button class="btn btn-w" style="flex:1">还没有</button></div></div></div>'''
inner = head('打印') + tabs(['等着开始 3', '正在打印 2', '有问题 2', '全部'], 0) + f'<div style="display:flex;flex-direction:column;gap:14px">{rh}</div>'
admin('A-Dispatch.dc.html', '管理员 · 打印（一键开始）', '管理员 · 打印：一键开始 + 平台确认', '打印', inner, 820, overlay=dialog)

def pc(n, word, cls, line, prog, btn):
    return (f'<div class="card" style="padding:22px;display:flex;flex-direction:column;gap:14px"><div style="display:flex;justify-content:space-between;align-items:center">'
            f'<b style="font-size:21px">{n}</b><span class="pill {cls}" style="height:40px;font-size:18px">{word}</span></div>'
            f'<p class="big">{line}</p>{prog}<div style="display:flex;gap:10px">{btn}</div></div>')
cards = (pc('P2S-01', '空着', 'p-bam', '可以打印', '', '') +
         pc('P2S-02', '正在打印', 'p-skyx', '刘欣然的小恐龙把手 · 还要 18 分钟', '<div class="bar sky"><i style="width:64%"></i></div>', f'<button class="btn btn-w btn-sm">{ic("pause", 18)}暂停</button>') +
         pc('P2S-03', '等着清理', 'p-amber', '「小火箭把手」做好了。拿走成品、清理平台后点下面', '', '<button class="btn btn-g" style="flex:1">平台已清理好</button>') +
         pc('P2S-04', '在修', 'p-gray', '换喷头中（张敏）', '', '<button class="btn btn-b btn-sm">修好了</button>'))
inner = head('打印机', '', f'<button class="btn btn-w btn-sm">{ic("plus", 20, sw=3)}加一台</button>') + f'<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr));gap:18px">{cards}</div><a href="#" class="link">每台的温度、料盘、网络等详细信息，点打印机名字查看</a>'
admin('A-Printers.dc.html', '管理员 · 打印机', '管理员 · 打印机', '打印机', inner, 760)

opts = [('重新打印', '不再扣分，直接排队', True, 'printer'), ('退回积分', '70 分退给李想', False, 'coins'), ('就这样结束', '不退分，要写原因', False, 'x')]
oh = ''.join(f'<button class="choice{" on" if on else ""}" style="width:100%;padding:16px;font-size:18px">{ic(i, 26)}<span style="flex:1;display:flex;flex-direction:column;gap:2px"><span>{t}{" <span class=\"pill p-bam\">推荐</span>" if on else ""}</span><span class="note" style="font-size:15px">{d}</span></span></button>' for t, d, on, i in opts)
inner = head('打印') + tabs(['等着开始 3', '正在打印 2', '有问题 2', '全部'], 2) + f'''
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(440px,100%),1fr));gap:20px;align-items:start">
 <div style="display:flex;flex-direction:column;gap:12px">
  <div class="choice on" style="padding:16px;min-height:84px">{av('李', 1, 48)}<span style="flex:1;display:flex;flex-direction:column;gap:4px"><span style="font-size:18px">李想 · 「福」圆章</span><span class="note" style="font-size:15px;color:#0B66A0">王老师说：字太细，断开了</span></span></div>
  <div class="choice" style="padding:16px;min-height:84px">{av('黎', 4, 48)}<span style="flex:1;display:flex;flex-direction:column;gap:4px"><span style="font-size:18px">黎安 · 兔子把手</span><span class="note" style="font-size:15px">喷头堵了，打到一半停了</span></span></div></div>
 <div class="card" style="padding:24px;display:flex;flex-direction:column;gap:16px">
  <div style="display:flex;gap:16px;align-items:center"><div class="paper" style="border-radius:14px;padding:8px">{seal('福', 72, 'bai', 'circle')}</div><div><b style="font-size:21px">李想的「福」圆章</b><p class="note">王老师说：字太细，断开了</p></div></div>
  <b class="big">怎么处理？</b>{oh}
  <div class="field"><label for="rn2">给学生和老师留句话（可以不填）</label><input id="rn2" class="input" value="把字加粗了，重新给你打"></div>
  <button class="btn btn-g">重新打印</button></div></div>'''
admin('A-Exceptions.dc.html', '管理员 · 处理问题', '管理员 · 打印：有问题', '打印', inner, 860)

code6 = ''.join(f'<span class="codebox" style="width:60px;height:72px;font-size:36px">{c}</span>' for c in '483196')
inner = head('取件', '学生给你看取件码，输入或扫一下') + f'''
<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center"><div style="display:flex;gap:10px" aria-label="取件码 483196">{code6}</div><button class="btn btn-b">{ic('scan', 22)}扫一下</button></div>
<div class="card" style="padding:26px;display:flex;flex-direction:column;gap:20px;max-width:720px;border-color:#BFE6B2">
 <div style="display:flex;gap:24px;align-items:center;flex-wrap:wrap">{av('林', 0, 88)}<div><b style="font-size:30px">林小悦</b><p class="note" style="font-size:17px">周六篆刻班</p></div>
  <div class="paper" style="border-radius:16px;padding:8px 16px;margin-left:auto">{kit('bear', size=84)}</div></div>
 <p class="big" style="font-size:19px">小熊把手 +「小悦」底座 · 1 套</p>
 <div style="display:flex;gap:10px;align-items:center;padding:12px 14px;border-radius:14px;background:#FFF0D5;color:#9A5200;font-weight:800">{ic('wrench', 22)}交之前装好横销和卡簧（小零件别单独给孩子）</div>
 <div style="display:flex;gap:12px"><button class="btn btn-g" style="flex:2;min-height:60px;font-size:20px">交给林小悦</button><button class="btn btn-w" style="flex:1">不是这个人</button></div></div>'''
admin('A-Pickup.dc.html', '管理员 · 取件', '管理员 · 取件', '取件', inner, 760)

def prow(name, val, unit, ex):
    return (f'<div style="display:flex;align-items:center;gap:16px;min-height:64px;border-bottom:2px solid #F1EEE9;flex-wrap:wrap"><b style="font-size:18px;flex:1;min-width:160px">{name}</b>'
            f'<span class="input" style="width:110px;height:48px;display:flex;align-items:center;justify-content:flex-end;font-size:19px;background:#fff">{val}</span><span class="note" style="width:70px">{unit}</span>'
            f'<span class="pill p-gold" style="height:36px;font-size:15px;min-width:240px">{ex}</span></div>')
inner = head('模型和价格', '', '<button class="btn btn-g">保存</button>') + tabs(['价格', '模型'], 0) + f'''
<div class="card" style="padding:10px 24px">
 {prow('把手起步', '10', '分', '举例：小熊约 10 克 = 35 分')}
 {prow('印章底座起步', '20', '分', '举例：3 厘米方章底座 = 58 分')}
 {prow('普通料（PLA）', '2.5', '分 / 克', '举例：小恐龙约 12 克 = 40 分')}
 {prow('耐用料（PETG）', '3', '分 / 克', '举例：PETG 小熊 = 40 分')}
 {prow('大号底座（4.5 厘米以上）', '+20', '分', '举例：5 厘米底座 = 83 分')}</div>
<p class="note" style="font-size:16px">每个把手的单独价格在「模型」里改。改了以后，新的打印按新价格算；已经提交的不变。</p>'''
admin('A-Pricing.dc.html', '管理员 · 模型和价格', '管理员 · 价格（每项带举例）', '模型和价格', inner, 760, row=4)

inner = head('加一个把手', '', '<button class="btn btn-w btn-sm">先存着</button><button class="btn btn-g btn-sm">放到把手库</button>') + f'''
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(440px,100%),1fr));gap:20px;align-items:start">
 <div style="display:flex;flex-direction:column;gap:16px">
  <div class="card" style="padding:20px;display:flex;gap:16px;align-items:center;background:#F6FCF3;border-color:#BFE6B2"><span style="color:#2B6E1C">{ic('check', 30, sw=3)}</span>
   <div style="flex:1"><b style="font-size:18px">cat-handle.stl</b><p class="note">已装好卡扣，能装到所有印章底座上 · 大约 35 分钟</p></div><button class="btn btn-w btn-sm">换一个</button></div>
  <div class="card" style="padding:20px;display:flex;gap:24px;align-items:center;justify-content:center">
   <div style="display:flex;flex-direction:column;align-items:center;gap:6px">{toy('cat', 96, '#2A2A2A', rail=False)}<span class="lbl">你上传的造型</span></div>
   <span style="color:#6E6E6E">{ic('plus', 26)}</span>
   <div style="display:flex;flex-direction:column;align-items:center;gap:6px"><svg style="width:70px;height:40px" viewBox="0 0 70 40" aria-hidden="true"><path d="M23 6 h24 l6 26 h-36 z" fill="#9A948A"/></svg><span class="lbl">标准卡扣（自动加）</span></div>
   <span style="color:#6E6E6E;font-size:26px;font-weight:900">=</span>
   <div style="display:flex;flex-direction:column;align-items:center;gap:6px">{toy('cat', 96, '#2A2A2A')}<span class="lbl">可以互换的把手</span></div></div>
  <p class="note">造型底部要是平的，宽度至少 2 厘米。不合格会直接告诉你哪里要改。</p></div>
 <div class="card" style="padding:24px;display:flex;flex-direction:column;gap:18px">
  <div class="field"><label for="mn2" style="font-size:16px">叫什么</label><input id="mn2" class="input" value="小猫"></div>
  <div style="display:flex;flex-direction:column;gap:8px"><span class="lbl">放在哪一类</span><div style="display:flex;gap:8px"><span class="chip on">动物</span><span class="chip">交通</span><span class="chip">经典</span></div></div>
  <div style="display:flex;justify-content:space-between;align-items:center"><span class="big">要多少分</span><span class="coin" style="font-size:22px">{coin(24)}30 分</span></div>
  <p class="note">按价格规则自动算好了，想改可以点数字</p>
  <div class="field"><label for="ml2" style="font-size:16px">哪来的（必填，防止侵权）</label><input id="ml2" class="input" value="本店原创设计"></div></div></div>'''
admin('A-Models.dc.html', '管理员 · 加一个把手', '管理员 · 加一个把手（自动装卡扣）', '模型和价格', inner, 760, row=4)

acc = [('林小悦', 'S2026001', '学生', 'p-sky', '周六篆刻班'), ('李想', 'S2026004', '学生', 'p-sky', '周六篆刻班'), ('王丽', 'T001', '老师', 'p-wis', '周六篆刻班、少儿启蒙班'),
       ('陈默', 'T002', '老师', 'p-wis', '周日楷书班'), ('张敏', 'A001', '管理员', 'p-red', '—'), ('周子涵', 'S2026015', '已停用', 'p-gray', '周日楷书班')]
ah = ''.join(f'<tr><td style="display:flex;align-items:center;gap:12px;height:64px;font-size:17px">{av(n, i, 36)}{n}</td><td style="font-size:16px">{a}</td><td><span class="pill {c}">{r}</span></td><td style="font-size:16px">{cl}</td><td><button class="btn btn-w btn-sm">管理</button></td></tr>' for i, (n, a, r, c, cl) in enumerate(acc))
inner = head('账号和设置', '', f'<button class="btn btn-w btn-sm">{ic("upload", 18)}从表格导入学生</button><button class="btn btn-g btn-sm">{ic("plus", 20, sw=3)}加一个人</button>') + tabs(['账号', '班级', '设置'], 0) + f'''
<div style="position:relative;max-width:520px"><label for="aq2" style="position:absolute;left:-9999px">找人</label><input id="aq2" class="input" placeholder="输入名字或学号找人" style="padding-left:48px;background:#fff"><span style="position:absolute;left:14px;top:14px;color:#6E6E6E">{ic('search', 24)}</span></div>
<div class="card" style="overflow-x:auto"><table class="tbl"><thead><tr><th>名字</th><th>账号</th><th>身份</th><th>班级</th><th></th></tr></thead><tbody>{ah}</tbody></table></div>'''
admin('A-Accounts.dc.html', '管理员 · 账号和设置', '管理员 · 账号和设置', '账号和设置', inner, 760, row=4)

pts_rows = [('林小悦', '书写进步', '王老师', '+20', 'g'), ('李想', '书写进步', '王老师', '+20', 'g'), ('刘欣然', '书写进步', '王老师', '+20', 'g'), ('周子涵', '作业没写完', '陈老师', '−5', 'r'), ('黎安', '作品获奖', '张敏', '+50', 'g')]
pr_ = ''.join(f'<tr><td style="font-size:17px">{n}</td><td style="font-size:16px">{w}</td><td style="font-size:16px">{t}</td><td><b style="font-size:18px;color:{col[c]}">{a}</b></td><td class="muted">今天</td></tr>' for n, w, t, a, c in pts_rows)
inner = head('积分', '', f'<button class="btn btn-g">{ic("plus", 20, sw=3)}给学生加分</button>') + f'''
<div style="display:flex;gap:10px;flex-wrap:wrap">{tabs(['今天', '这周', '这个月'], 0)}<span class="chip" style="height:44px;font-size:16px">全部班级 {ic('chev', 16)}</span></div>
<div class="card" style="overflow-x:auto"><table class="tbl"><thead><tr><th>学生</th><th>为什么</th><th>谁给的</th><th>多少</th><th>时间</th></tr></thead><tbody>{pr_}</tbody></table></div>
<p class="note">发错了？点那一行，选「撤回」，系统会自动补一条反向记录</p>'''
admin('A-Points.dc.html', '管理员 · 积分', '管理员 · 积分', '积分', inner, 760, row=4)


vals = [4, 6, 5, 8, 7, 3, 9, 6, 7, 5, 8, 10, 6, 4, 7, 9, 8, 6, 5, 7, 11, 9, 6, 8, 7, 5, 9, 10, 8, 6]
bars = ''.join(f'<span style="flex:1;height:{v * 15}px;border-radius:6px 6px 0 0;background:#7CC4EE"></span>' for v in vals)
def fsel(label, val):
    return f'<span class="chip" style="height:44px;font-size:16px">{label}：{val} {ic("chev", 16)}</span>'
inner = head('数据', '', f'<button class="btn btn-w btn-sm">{ic("download", 20)}导出表格</button>') + f'''
<div style="display:flex;gap:10px;flex-wrap:wrap">{fsel('时间', '近 30 天')}{fsel('班级', '全部')}{fsel('学生', '全部')}{fsel('打印机', '全部')}</div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:16px">
 <div class="card kpi"><span class="lbl">打印了</span><b>186 件</b></div><div class="card kpi"><span class="lbl">完成</span><b>171 件</b></div>
 <div class="card kpi"><span class="lbl">出问题</span><b>6 件</b></div><div class="card kpi"><span class="lbl">用掉积分</span><b>7,215 分</b></div></div>
<div class="card" style="padding:22px;display:flex;flex-direction:column;gap:14px"><h2 class="sec">每天打印多少件</h2>
 <div style="display:flex;gap:5px;align-items:flex-end;height:170px;border-bottom:2px solid #E6E3DE">{bars}</div>
 <div style="display:flex;justify-content:space-between" class="lbl"><span>10 月 15 日</span><span>今天</span></div></div>
<p class="note">示例数据。积分发放、每台打印机、热门物品等更多图表在下方滚动查看</p>'''
admin('A-Data.dc.html', '管理员 · 数据', '管理员 · 数据（今天 → 看完整数据）', '今天', inner, 760, row=4)

# ================= Motion (reuse, with V1.1 wording) =================
mot = motion.replace("btnText: s.phase === 'sending' ? '正在提交…' : '确认登分'", "btnText: s.phase === 'sending' ? '正在提交…' : '给 3 人各' + (add ? '加 ' : '扣 ') + s.amt + ' 分'")
mot = mot.replace("提交打印 · 88</button>", "用 88 分打印</button>").replace('<h1 style="font-size:19px;font-weight:900">确认打印</h1>', '<h1 style="font-size:19px;font-weight:900">确认一下</h1>')
mot = mot.replace("88 积分已冻结，开始打印时才正式扣除", "开始打印时才扣 88 分").replace("'老师确认取件'", "'交给林小悦'").replace("@@SEAL@@", seal('小悦', 64)).replace("SEAL=seal('山高水长', 64), ", '')
mot = mot.replace("seal('山高水长', 64)", "seal('小悦', 64)").replace("SEAL=seal('小悦', 64)", "SEAL=seal('小悦', 64)")
mot = mot.replace('圆角方章 32 mm · PLA 朱红 · 圆柱把手', '橙色把手 + 红色底座').replace('<b style="font-size:17px">山高水长</b>', '<b style="font-size:17px">小熊 +「小悦」</b>')
exec(mot, g)
for f, label, w, h, row, page in g['boards']:
    if f.startswith('M') and f != 'Main.dc.html' or f == 'Motion.dc.html':
        add(f, label, w, h, 5, inter=True)

# Main (design language) regenerated from gen.py section
main_src = SRC[SRC.index('# ================= Main: design language'):SRC.index('# ================= Student')]
g['boards'] = []
exec(main_src, g)
add('Main.dc.html', '设计语言', 1440, 820, 0)

# ---------- canvas.json ----------
rowh = {0: 820, 1: 844, 2: 844, 3: 860, 4: 760, 5: 900}
ys, y = {}, 0
for r in range(6):
    ys[r] = y; y += rowh[r] + (200 if r == 3 else 420)
x = {r: 0 for r in ys}
entries, order = {}, []
ORDER = ['Main.dc.html', 'Assembly.dc.html', 'Rules.dc.html', 'S-Login.dc.html', 'S-Home.dc.html', 'S-Models.dc.html', 'S-Base.dc.html', 'S-Write.dc.html', 'S-Studio.dc.html', 'S-Checkout.dc.html']
rank = lambda f: ORDER.index(f) if f in ORDER else 99
for f, label, w, h, row, page, inter in sorted(boards, key=lambda b: (b[4], rank(b[0]))):
    if f in entries:
        continue
    e = {'x': x[row], 'y': ys[row], 'w': w, 'h': h, 'title': label}
    if page: e['expand'] = 'fill'
    if inter: e['is_interactive'] = True
    entries[f] = e; order.append(f); x[row] += w + 80
wid = lambda r: max(x[r] - 80, 1200)
canvas = {'v': 3, 'createdOnFiles': {'v': 1, 'at': '2026-11-13T02:08:52Z'}, 'title': '太悦印坊 · 页面设计稿 V1.0', 'launch': {'view': 'canvas'}, 'pages': [],
          'boards': entries, 'order': order,
          'notes': {'stu': {'x': 0, 'y': ys[1] - 300, 'text': '学生端 · 手机', 'kind': 'title1', 'maxW': wid(1)},
                    'tea': {'x': 0, 'y': ys[2] - 300, 'text': '老师端 · 手机', 'kind': 'title1', 'maxW': wid(2)},
                    'adm': {'x': 0, 'y': ys[3] - 300, 'text': '管理员后台 · 桌面', 'kind': 'title1', 'maxW': wid(3)},
                    'mot': {'x': 0, 'y': ys[5] - 300, 'text': '交互与动效 · 可点击播放', 'kind': 'title1', 'maxW': wid(5)}},
          'designSystems': []}
json.dump(canvas, open(os.path.join(PROJ, 'canvas.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('\n'.join(order))
