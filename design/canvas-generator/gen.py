"""Generate 太悦印坊 design canvas artboards (.dc.html) + canvas.json."""
import json, os, sys, datetime

OUT = sys.argv[1]
PROJ = os.path.join(OUT, 'project')
os.makedirs(PROJ, exist_ok=True)

FONT_LINK = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito:wght@600;700;800;900&amp;display=swap">'

CSS = """
body{margin:0}
.ty{font-family:'Nunito','PingFang SC','HarmonyOS Sans SC','MiSans','Microsoft YaHei',sans-serif;color:#3C3C3C;-webkit-font-smoothing:antialiased}
.ty *{box-sizing:border-box}
.ty h1,.ty h2,.ty h3,.ty p{margin:0}
.btn{display:flex;align-items:center;justify-content:center;gap:8px;min-height:52px;padding:0 22px;border-radius:16px;border:0;font-family:inherit;font-weight:800;font-size:18px;cursor:pointer;text-decoration:none;white-space:nowrap}
.btn-g{background:#3E9F2B;color:#fff;box-shadow:0 4px 0 #2F7A1F}
.btn-b{background:#1A8FD6;color:#fff;box-shadow:0 4px 0 #136FA8}
.btn-r{background:#D23B32;color:#fff;box-shadow:0 4px 0 #A52A23}
.btn-p{background:#8E5BD6;color:#fff;box-shadow:0 4px 0 #6E42AE}
.btn-w{background:#fff;color:#0B66A0;border:2px solid #E6E3DE;box-shadow:0 4px 0 #E6E3DE}
.btn-wr{background:#fff;color:#B42A22;border:2px solid #E6E3DE;box-shadow:0 4px 0 #E6E3DE}
.btn-d{background:#E6E3DE;color:#8C8C8C;box-shadow:0 4px 0 #CFCAC2}
.btn-sm{min-height:44px;font-size:16px;padding:0 16px;border-radius:14px}
.card{background:#fff;border:2px solid #E6E3DE;border-bottom-width:4px;border-radius:16px}
.choice{display:flex;align-items:center;gap:12px;background:#fff;border:2px solid #E6E3DE;border-bottom-width:4px;border-radius:16px;padding:12px 14px;min-height:56px;font-family:inherit;font-size:16px;font-weight:700;color:#3C3C3C;text-align:left}
.choice.on{background:#E0F2FD;border-color:#7CC4EE;color:#0B66A0}
.pill{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 11px;border-radius:999px;font-size:13px;font-weight:800;white-space:nowrap}
.p-amber{background:#FFF0D5;color:#9A5200}.p-sky{background:#E0F2FD;color:#0B66A0}.p-skyx{background:#1A8FD6;color:#fff}
.p-wis{background:#F1E8FD;color:#6B3FB0}.p-bam{background:#E3F6DC;color:#2B6E1C}.p-gray{background:#EFEDE9;color:#5A5A5A}
.p-red{background:#FDE3E1;color:#B42A22}.p-gold{background:#FFF6D6;color:#8A5D00}
.chip{display:inline-flex;align-items:center;height:40px;padding:0 16px;border-radius:999px;border:2px solid #E6E3DE;background:#fff;font-family:inherit;font-weight:800;font-size:15px;color:#3C3C3C;white-space:nowrap}
.chip.on{background:#E0F2FD;border-color:#7CC4EE;color:#0B66A0}
.bar{height:16px;border-radius:999px;background:#EDEAE4;overflow:hidden;position:relative}
.bar>i{display:block;height:100%;border-radius:999px;background:#3E9F2B;position:relative}
.bar>i::after{content:'';position:absolute;left:8px;right:8px;top:3px;height:4px;border-radius:4px;background:rgba(255,255,255,.35)}
.bar.sky>i{background:#1A8FD6}
.lbl{font-size:13px;font-weight:800;color:#6E6E6E}
.muted{color:#6E6E6E}
.field{display:flex;flex-direction:column;gap:6px}
.field label{font-size:14px;font-weight:800;color:#3C3C3C}
.input{height:52px;border-radius:14px;border:2px solid #E6E3DE;background:#F8F6F2;padding:0 16px;font-family:inherit;font-size:17px;font-weight:700;color:#3C3C3C;width:100%}
.input.focus{border-color:#7CC4EE;background:#fff}
.input.bad{border-color:#F4B9B4;background:#FFF5F4}
.ico{width:24px;height:24px;flex:none}
.tabbar{display:flex;justify-content:space-around;align-items:center;border-top:2px solid #E6E3DE;background:#fff;height:76px;padding:0 6px 8px;flex:none}
.tab{display:flex;flex-direction:column;align-items:center;gap:2px;min-width:60px;padding:6px 4px;border-radius:14px;border:2px solid transparent;color:#6E6E6E;font-size:12px;font-weight:800;text-decoration:none}
.tab.on{border-color:#7CC4EE;background:#E0F2FD;color:#0B66A0}
.topbar{display:flex;align-items:center;justify-content:space-between;height:60px;padding:0 18px;border-bottom:2px solid #E6E3DE;background:#fff;flex:none}
.iconbtn{display:flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:12px;border:0;background:transparent;color:#6E6E6E}
.coin{display:inline-flex;align-items:center;gap:6px;font-weight:900;color:#8A5D00}
.sec{font-size:19px;font-weight:900;color:#3C3C3C}
.avatar{width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;color:#fff;font-size:16px;flex:none}
.tl{display:flex;gap:12px}
.dot{width:20px;height:20px;border-radius:50%;flex:none;border:4px solid #fff;box-shadow:0 0 0 2px #3E9F2B;background:#3E9F2B}
.side{flex:0 0 240px;border-right:2px solid #E6E3DE;padding:20px 14px;display:flex;flex-direction:column;gap:4px;background:#fff}
.nav{display:flex;align-items:center;gap:12px;height:48px;padding:0 12px;border-radius:14px;border:2px solid transparent;color:#5A5A5A;font-weight:800;font-size:15px;text-decoration:none}
.nav.on{background:#E0F2FD;border-color:#7CC4EE;color:#0B66A0}
.tbl{width:100%;border-collapse:separate;border-spacing:0;font-size:15px}
.tbl th{text-align:left;font-size:13px;font-weight:800;color:#6E6E6E;padding:10px 14px;border-bottom:2px solid #E6E3DE;white-space:nowrap}
.tbl td{padding:0 14px;height:56px;border-bottom:2px solid #F1EEE9;font-weight:700;white-space:nowrap}
.check{width:26px;height:26px;border-radius:8px;border:2px solid #CFCAC2;background:#fff;display:flex;align-items:center;justify-content:center;flex:none}
.check.on{background:#1A8FD6;border-color:#136FA8;color:#fff}
.kpi{display:flex;flex-direction:column;gap:6px;padding:16px 18px}
.kpi b{font-size:30px;font-weight:900;color:#3C3C3C;font-variant-numeric:tabular-nums}
.up{color:#2B6E1C;font-size:13px;font-weight:800}.down{color:#B42A22;font-size:13px;font-weight:800}
.codebox{width:44px;height:56px;border-radius:12px;border:2px solid #E6E3DE;border-bottom-width:4px;display:flex;align-items:center;justify-content:center;font-size:28px;font-weight:900;color:#3C3C3C;background:#fff;font-variant-numeric:tabular-nums}
.paper{background:#F8F6F2}
/* ---------- interaction states ---------- */
.btn{position:relative;transition:transform .08s ease-out,box-shadow .08s ease-out,filter .12s}
.btn:hover{filter:brightness(1.06)}
.btn:active{transform:translateY(4px);box-shadow:0 0 0 rgba(0,0,0,0)}
.btn-d:hover{filter:none}.btn-d:active{transform:none;box-shadow:0 4px 0 #CFCAC2}
.choice{cursor:pointer;transition:background-color .12s,border-color .12s,color .12s,transform .08s}
.choice:hover{background:#FBFAF7}.choice.on:hover{background:#E0F2FD}
.choice:active{transform:translateY(2px)}
.choice.on{animation:pop .24s cubic-bezier(.3,1.6,.6,1)}
.chip{cursor:pointer;transition:background-color .12s,border-color .12s,transform .08s}
.chip:active{transform:scale(.94)}.chip.on{animation:pop .24s cubic-bezier(.3,1.6,.6,1)}
.tab{transition:background-color .12s,border-color .12s}
.tab.on svg{animation:pop .3s cubic-bezier(.3,1.6,.6,1)}
.iconbtn{cursor:pointer;transition:background-color .12s,transform .08s}
.iconbtn:hover{background:#F1EEE9}.iconbtn:active{transform:scale(.92)}
.nav{transition:background-color .12s,border-color .12s}.nav:hover{background:#F8F6F2}.nav.on:hover{background:#E0F2FD}
.ty a:focus-visible,.ty button:focus-visible,.ty input:focus-visible,.ty textarea:focus-visible{outline:3px solid #7CC4EE;outline-offset:2px}
.input{transition:border-color .12s,background-color .12s}.input:focus{border-color:#7CC4EE;background:#fff;outline:none}
.bar>i{transition:width .6s cubic-bezier(.25,1,.5,1)}
/* ---------- motion library ---------- */
@keyframes pop{0%{transform:scale(.94)}55%{transform:scale(1.05)}100%{transform:scale(1)}}
@keyframes shake{0%,100%{transform:translateX(0)}15%{transform:translateX(-10px)}30%{transform:translateX(10px)}45%{transform:translateX(-8px)}60%{transform:translateX(8px)}75%{transform:translateX(-4px)}90%{transform:translateX(4px)}}
@keyframes sheetUp{from{transform:translateY(105%)}to{transform:translateY(0)}}
@keyframes iconPop{0%{transform:scale(0) rotate(-20deg)}60%{transform:scale(1.25) rotate(6deg)}100%{transform:scale(1) rotate(0)}}
@keyframes hop{0%,100%{transform:translateY(0) scale(1,1)}12%{transform:translateY(0) scale(1.1,.88)}42%{transform:translateY(-30px) scale(.94,1.08)}72%{transform:translateY(0) scale(1.08,.92)}86%{transform:translateY(0) scale(.98,1.02)}}
@keyframes fall{0%{transform:translate(0,-60px) rotate(0);opacity:1}85%{opacity:1}100%{transform:translate(var(--dx),920px) rotate(var(--r));opacity:0}}
@keyframes coinFly{0%{transform:translate(0,0) scale(.6);opacity:0}12%{transform:translate(calc(var(--tx) * .05),-40px) scale(1.15);opacity:1}100%{transform:translate(var(--tx),var(--ty)) scale(.55);opacity:.2}}
@keyframes bump{0%{transform:scale(1)}40%{transform:scale(1.25)}70%{transform:scale(.95)}100%{transform:scale(1)}}
@keyframes stampSlam{0%{transform:scale(2.6) rotate(-22deg);opacity:0}55%{transform:scale(.9) rotate(-9deg);opacity:1}75%{transform:scale(1.04) rotate(-10deg)}100%{transform:scale(1) rotate(-10deg);opacity:1}}
@keyframes thud{0%,100%{transform:translateY(0)}35%{transform:translateY(4px)}65%{transform:translateY(-2px)}}
@keyframes barPop{0%,100%{transform:scaleY(1)}45%{transform:scaleY(1.35)}}
@keyframes fadeUp{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
@keyframes shine{0%{transform:translateX(-120%)}100%{transform:translateX(320%)}}
@keyframes ring{0%{box-shadow:0 0 0 0 rgba(26,143,214,.55)}100%{box-shadow:0 0 0 14px rgba(26,143,214,0)}}
.a-shake{animation:shake .42s ease-in-out}
.a-sheet{animation:sheetUp .28s cubic-bezier(.2,1.25,.4,1) both}
.a-icon{animation:iconPop .4s cubic-bezier(.3,1.6,.6,1) .12s both}
.a-hop{animation:hop .62s ease-in-out 2}
.a-hopl{animation:hop .9s ease-in-out infinite}
.a-bump{animation:bump .36s cubic-bezier(.3,1.6,.6,1)}
.a-stamp{animation:stampSlam .42s cubic-bezier(.2,1.1,.4,1) both}
.a-thud{animation:thud .2s ease-out .3s}
.a-barpop{animation:barPop .32s ease-out;transform-origin:center}
.a-fade{animation:fadeUp .4s cubic-bezier(.2,1,.4,1) both}
.a-ring{animation:ring 1.2s ease-out infinite}
.cf{position:absolute;top:0;border-radius:3px;animation:fall 1.9s cubic-bezier(.3,.6,.5,1) both;pointer-events:none}
.flycoin{position:absolute;animation:coinFly .75s cubic-bezier(.5,0,.3,1) both;pointer-events:none}
.shinebar{position:absolute;top:0;bottom:0;width:30%;background:linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,.55),rgba(255,255,255,0));animation:shine 1.1s ease-out}
.fb{position:absolute;left:0;right:0;bottom:0;padding:18px 18px 22px;display:flex;flex-direction:column;gap:14px;z-index:5}
.fb-ok{background:#E3F6DC;color:#2B6E1C}.fb-bad{background:#FDE3E1;color:#B42A22}
.fb-ic{width:44px;height:44px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;flex:none}
@media (prefers-reduced-motion:reduce){.ty *,.ty *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition:none!important}}
"""

# ---------- icons (stroke, 24) ----------
P = {
 'home': '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
 'grid': '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
 'seal': '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M9 10V6a3 3 0 0 1 6 0v4"/><path d="M9 15h6"/>',
 'printer': '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
 'user': '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
 'users': '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.5c2.5 0 4.5 1.5 5.5 4.5"/>',
 'bell': '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
 'search': '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
 'check': '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
 'x': '<path d="M6 6l12 12M18 6L6 18"/>',
 'plus': '<path d="M12 5v14M5 12h14"/>',
 'minus': '<path d="M5 12h14"/>',
 'chev': '<path d="M9 6l6 6-6 6"/>',
 'back': '<path d="M15 6l-6 6 6 6"/>',
 'clock': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 'gift': '<rect x="3" y="9" width="18" height="12" rx="2"/><path d="M3 13h18M12 9v12"/><path d="M12 9c-2-4-6-4-6-1.5S9 9 12 9c3 0 6-.5 6-1.5S14 5 12 9z"/>',
 'alert': '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
 'scan': '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M4 12h16"/>',
 'chart': '<path d="M4 20V4"/><path d="M4 20h16"/><rect x="7" y="11" width="3" height="6"/><rect x="12" y="7" width="3" height="10"/><rect x="17" y="13" width="3" height="4"/>',
 'tag': '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
 'cube': '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
 'coins': '<ellipse cx="12" cy="7" rx="7" ry="3"/><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7"/><path d="M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/>',
 'gear': '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
 'play': '<path d="M7 4l13 8-13 8z"/>',
 'pause': '<path d="M8 5v14M16 5v14"/>',
 'stop': '<rect x="6" y="6" width="12" height="12" rx="2"/>',
 'upload': '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
 'wrench': '<path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3l7.5-7.5a4 4 0 0 1-2-2z"/>',
 'list': '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
 'pencil': '<path d="M4 20l1-5L16 4l4 4L9 19z"/>',
 'wifi': '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1"/>',
 'download': '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 18v1a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-1"/>',
 'hour': '<path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9"/>',
 'thermo': '<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z"/>',
 'lock': '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
 'msg': '<path d="M4 5h16v11H9l-5 4z"/>',
}

def ic(name, size=24, color='currentColor', sw=2.4):
    return (f'<svg class="ico" style="width:{size}px;height:{size}px" viewBox="0 0 24 24" fill="none" '
            f'stroke="{color}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{P[name]}</svg>')

def coin(size=22):
    return (f'<svg style="width:{size}px;height:{size}px;flex:none" viewBox="0 0 24 24" aria-hidden="true">'
            '<circle cx="12" cy="12" r="10" fill="#F5B90F"/><circle cx="12" cy="12" r="10" fill="none" stroke="#C99400" stroke-width="2"/>'
            '<rect x="8" y="8" width="8" height="8" rx="1.5" fill="none" stroke="#8A5D00" stroke-width="1.8"/>'
            '<path d="M12 10v4M10 12h4" stroke="#8A5D00" stroke-width="1.6" stroke-linecap="round"/></svg>')

def mascot(size=120, mood='smile', prop=''):
    """小印: an original cinnabar seal character with a wooden knob."""
    mouth = {'smile': '<path d="M48 82 q12 10 24 0" stroke="#5A1612" stroke-width="4" fill="none" stroke-linecap="round"/>',
             'open': '<path d="M47 80 q13 16 26 0 z" fill="#5A1612"/><path d="M53 86 q7 4 14 0" stroke="#F28B82" stroke-width="3" fill="none"/>'}[mood]
    extra = ''
    if prop == 'wave':
        extra = '<path d="M104 58 q14 -14 8 -30" stroke="#A52A23" stroke-width="9" fill="none" stroke-linecap="round"/><circle cx="111" cy="27" r="7" fill="#D23B32"/>'
    if prop == 'box':
        extra = ('<rect x="30" y="92" width="60" height="36" rx="6" fill="#F5B90F" stroke="#C99400" stroke-width="3"/>'
                 '<rect x="55" y="92" width="10" height="36" fill="#D23B32"/><path d="M60 92 q-14 -14 -20 -4 q4 6 20 4 q16 2 20 -4 q-6 -10 -20 4z" fill="#D23B32"/>')
    h = 140 if prop == 'box' else 124
    return (f'<svg style="width:{size}px;height:{size * h / 120:.0f}px;flex:none" viewBox="0 0 120 {h}" role="img" aria-label="吉祥物小印">'
            '<rect x="44" y="4" width="32" height="24" rx="10" fill="#B07A4C"/><rect x="44" y="4" width="32" height="10" rx="5" fill="#C9935F"/>'
            '<rect x="12" y="26" width="96" height="92" rx="26" fill="#A52A23"/>'
            '<rect x="12" y="22" width="96" height="90" rx="26" fill="#D23B32"/>'
            '<rect x="22" y="32" width="76" height="70" rx="18" fill="none" stroke="#F6C6C2" stroke-width="3" stroke-dasharray="2 6" opacity=".7"/>'
            '<ellipse cx="44" cy="62" rx="9" ry="11" fill="#fff"/><ellipse cx="76" cy="62" rx="9" ry="11" fill="#fff"/>'
            '<circle cx="46" cy="64" r="5" fill="#2A1A18"/><circle cx="78" cy="64" r="5" fill="#2A1A18"/>'
            '<circle cx="48" cy="61" r="1.8" fill="#fff"/><circle cx="80" cy="61" r="1.8" fill="#fff"/>'
            '<ellipse cx="32" cy="80" rx="7" ry="4" fill="#F28B82" opacity=".8"/><ellipse cx="88" cy="80" rx="7" ry="4" fill="#F28B82" opacity=".8"/>'
            f'{mouth}{extra}</svg>')

def seal(text='山高水长', size=72, mode='zhu', shape='rr', handle=False):
    """Stamp impression: text laid out right-to-left columns. zhu=朱文 red text on paper; bai=白文 white text on red."""
    chars = list(text)
    ink = '#D23B32'
    r = {'sq': 2, 'rr': 10, 'circle': 50}[shape]
    fill = ink if mode == 'bai' else '#FBF7EF'
    fg = '#FBF7EF' if mode == 'bai' else ink
    if len(chars) == 4:
        pos = [(73, 30), (73, 72), (27, 30), (27, 72)]; fs = 36
    elif len(chars) == 2:
        pos = [(50, 30), (50, 72)]; fs = 38
    else:
        pos = [(50, 52)]; fs = 58
    txt = ''.join(f'<text x="{x}" y="{y + 14}" text-anchor="middle" font-size="{fs}" font-family="STKaiti, KaiTi, \'Kaiti SC\', serif" font-weight="700" fill="{fg}">{c}</text>' for c, (x, y) in zip(chars, pos))
    return (f'<svg style="width:{size}px;height:{size}px;flex:none" viewBox="0 0 100 100" role="img" aria-label="印章预览：{text}">'
            f'<rect x="3" y="3" width="94" height="94" rx="{r}" fill="{fill}" stroke="{ink}" stroke-width="5"/>{txt}</svg>')

def obj(kind, size=120, bg='#F1E8FD', fg='#8E5BD6'):
    """Simple geometric placeholder illustrations for catalog models."""
    shapes = {
     'mountain': f'<path d="M14 78 L34 46 L46 60 L60 32 L74 58 L86 44 L106 78 Z" fill="{fg}"/><rect x="10" y="78" width="100" height="8" rx="4" fill="{fg}" opacity=".6"/>',
     'bamboo': f'<rect x="20" y="50" width="80" height="22" rx="8" fill="{fg}"/><path d="M44 50v22M70 50v22" stroke="#fff" stroke-width="3" opacity=".6"/>',
     'handle': f'<rect x="48" y="22" width="24" height="52" rx="10" fill="{fg}"/><ellipse cx="60" cy="24" rx="20" ry="9" fill="{fg}"/><rect x="40" y="74" width="40" height="12" rx="4" fill="{fg}" opacity=".6"/>',
     'lotus': f'<path d="M60 36 q14 18 0 40 q-14 -22 0 -40z" fill="{fg}"/><path d="M60 76 q-30 0 -36 -24 q22 2 36 24z" fill="{fg}" opacity=".8"/><path d="M60 76 q30 0 36 -24 q-22 2 -36 24z" fill="{fg}" opacity=".8"/>',
     'cloud': f'<path d="M30 70 q-12 0 -12 -12 q0 -12 14 -12 q2 -14 18 -14 q12 0 16 10 q16 -4 22 10 q12 2 12 12 q0 8 -10 8 z" fill="{fg}"/>',
     'box': f'<rect x="24" y="40" width="72" height="44" rx="6" fill="{fg}"/><rect x="20" y="32" width="80" height="14" rx="5" fill="{fg}" opacity=".7"/>',
    }
    return (f'<svg style="width:100%;height:{size}px;display:block" viewBox="0 0 120 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true">'
            f'<rect x="0" y="0" width="120" height="100" fill="{bg}"/>{shapes[kind]}</svg>')

def qr(size=150):
    import random
    rnd = random.Random(7)
    n = 25; cell = 100 / n; rects = []
    def finder(cx, cy):
        return (f'<rect x="{cx*cell}" y="{cy*cell}" width="{7*cell}" height="{7*cell}" fill="#3C3C3C"/>'
                f'<rect x="{(cx+1)*cell}" y="{(cy+1)*cell}" width="{5*cell}" height="{5*cell}" fill="#fff"/>'
                f'<rect x="{(cx+2)*cell}" y="{(cy+2)*cell}" width="{3*cell}" height="{3*cell}" fill="#3C3C3C"/>')
    for y in range(n):
        for x in range(n):
            if (x < 8 and y < 8) or (x > n-9 and y < 8) or (x < 8 and y > n-9):
                continue
            if rnd.random() < .48:
                rects.append(f'<rect x="{x*cell:.2f}" y="{y*cell:.2f}" width="{cell:.2f}" height="{cell:.2f}"/>')
    return (f'<svg style="width:{size}px;height:{size}px" viewBox="0 0 100 100" role="img" aria-label="取件二维码（示意）">'
            f'<rect width="100" height="100" fill="#fff"/><g fill="#3C3C3C">{"".join(rects)}</g>{finder(0,0)}{finder(n-7,0)}{finder(0,n-7)}</svg>')

def pill(cls, text, icon=None):
    i = ic(icon, 15, sw=2.8) if icon else ''
    return f'<span class="pill {cls}">{i}{text}</span>'

STATUS = {
 'review': ('p-amber', '待审核', 'hour'), 'queued': ('p-sky', '排队中', 'list'), 'prep': ('p-wis', '准备中', 'cube'),
 'ready': ('p-sky', '待开始', 'play'), 'printing': ('p-skyx', '打印中', 'printer'), 'paused': ('p-amber', '已暂停', 'pause'),
 'done': ('p-bam', '待取件', 'gift'), 'picked': ('p-gray', '已取件', 'check'), 'exc': ('p-red', '异常', 'alert'),
 'cancel': ('p-gray', '已取消', 'x'),
}
def st(k):
    c, t, i = STATUS[k]; return pill(c, t, i)

DEFAULT_JS = '''class Component extends DCLogic {
  renderVals() {
    return {};
  }
}'''

def board(fname, title, w, h, body, page=False, lang='zh-CN', js=None):
    if page:
        root_style = f'width:100%;min-height:{h}px;background:#F8F6F2;display:flex;flex-wrap:wrap;align-items:stretch'
    else:
        root_style = f'width:{w}px;height:{h}px;overflow:hidden;position:relative;background:#fff;display:flex;flex-direction:column'
    props = json.dumps({"$preview": {"width": w, "height": h}})
    html = f'''<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<title>{title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
{FONT_LINK}
<style>{CSS}</style>
</helmet>
<div class="ty" style="{root_style}">
{body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{props}'>
{js or DEFAULT_JS}
</script>
</body>
</html>
'''
    with open(os.path.join(PROJ, fname), 'w', encoding='utf-8') as f:
        f.write(html)

# ---------- shared phone chrome ----------
def s_tabs(active):
    items = [('home', '首页'), ('grid', '模型库'), ('seal', '设计印章'), ('printer', '我的打印'), ('user', '我的')]
    return '<nav class="tabbar" aria-label="学生导航">' + ''.join(
        f'<a href="#" class="tab{" on" if i == active else ""}">{ic(n, 26)}{t}</a>' for i, (n, t) in enumerate(items)) + '</nav>'

def t_tabs(active):
    items = [('home', '工作台'), ('users', '学生'), ('coins', '登分'), ('list', '任务'), ('gift', '取件')]
    return '<nav class="tabbar" aria-label="老师导航">' + ''.join(
        f'<a href="#" class="tab{" on" if i == active else ""}">{ic(n, 26)}{t}</a>' for i, (n, t) in enumerate(items)) + '</nav>'

def s_top(points='260'):
    return (f'<header class="topbar"><div style="display:flex;align-items:center;gap:10px">{mascot(34)}'
            f'<span style="font-size:18px;font-weight:900;color:#D23B32">太悦印坊</span></div>'
            f'<div style="display:flex;align-items:center;gap:6px"><span class="coin" style="font-size:18px">{coin(24)}{points}</span>'
            f'<button class="iconbtn" aria-label="通知，2 条未读" style="position:relative">{ic("bell", 26)}'
            f'<span style="position:absolute;top:8px;right:8px;width:10px;height:10px;border-radius:50%;background:#D23B32;border:2px solid #fff"></span></button></div></header>')

def sub_top(title, left='back', right=''):
    return (f'<header class="topbar"><button class="iconbtn" aria-label="{"返回" if left == "back" else "关闭"}">{ic(left, 26)}</button>'
            f'<h1 style="font-size:19px;font-weight:900">{title}</h1><div style="width:44px">{right}</div></header>')

def scroll(inner, pad='18px', gap='18px', bg='#fff'):
    return f'<main style="flex:1;overflow:hidden;padding:{pad};display:flex;flex-direction:column;gap:{gap};background:{bg}">{inner}</main>'

def footer(btn):
    return f'<div style="padding:14px 18px 22px;border-top:2px solid #E6E3DE;background:#fff;flex:none">{btn}</div>'

AV = ['#D23B32', '#1A8FD6', '#8E5BD6', '#3E9F2B', '#F29A1F', '#6E6E6E']
def av(name, i=0, size=40):
    return f'<span class="avatar" style="background:{AV[i % len(AV)]};width:{size}px;height:{size}px;font-size:{size*0.42:.0f}px" aria-hidden="true">{name[0]}</span>'

boards = []  # (file, title, w, h, row, page)

# ================= Main: design language =================
sw = [('竹青 · 主色', '#3E9F2B', '#2F7A1F'), ('天青', '#1A8FD6', '#136FA8'), ('朱砂 · 品牌', '#D23B32', '#A52A23'),
      ('琥珀', '#F29A1F', '#C77A0E'), ('鎏金 · 积分', '#F5B90F', '#C99400'), ('紫藤 · 创作', '#8E5BD6', '#6E42AE'),
      ('墨', '#3C3C3C', '#1E1E1E'), ('宣纸', '#F8F6F2', '#E6E3DE')]
swatches = ''.join(
    f'<div style="display:flex;flex-direction:column;gap:8px"><div style="height:64px;border-radius:14px;background:{a};box-shadow:0 4px 0 {b};border:2px solid {b}"></div>'
    f'<div style="font-size:14px;font-weight:800">{n}</div><div class="muted" style="font-size:13px;font-weight:700">{a}</div></div>' for n, a, b in sw)
pills_all = ''.join(st(k) for k in ['review', 'queued', 'prep', 'ready', 'printing', 'paused', 'done', 'picked', 'exc', 'cancel'])
main = f'''
<div style="display:flex;gap:48px;padding:56px;flex:1">
 <div style="flex:0 0 300px;display:flex;flex-direction:column;gap:20px;align-items:flex-start">
  {mascot(150, 'open', 'wave')}
  <h1 style="font-size:40px;font-weight:900;color:#D23B32;line-height:1.1">太悦印坊</h1>
  <p class="muted" style="font-size:17px;font-weight:700;line-height:1.6">学习积分 × 书法印章 × 3D 打印。<br>游戏化的手感，书法的底色：宣纸暖白、竹青、朱砂、天青。</p>
  <div class="card" style="padding:16px;display:flex;gap:14px;align-items:center;width:100%">{seal('山高水长', 64)}{seal('福', 64, 'bai', 'circle')}{seal('太悦', 64, 'zhu', 'sq')}</div>
  <p class="lbl">吉祥物「小印」 · 原创形象</p>
 </div>
 <div style="flex:1;display:flex;flex-direction:column;gap:30px;min-width:0">
  <section style="display:flex;flex-direction:column;gap:14px"><h2 class="sec">色彩</h2>
   <div style="display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:16px">{swatches}</div></section>
  <section style="display:flex;flex-direction:column;gap:14px"><h2 class="sec">立体按钮（按下时下沉 4px）</h2>
   <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center">
    <button class="btn btn-g">开始打印</button><button class="btn btn-b">查看进度</button><button class="btn btn-p">设计我的印章</button>
    <button class="btn btn-r">确认停止</button><button class="btn btn-w">稍后再说</button><button class="btn btn-d" disabled>积分不足</button></div></section>
  <section style="display:flex;flex-direction:column;gap:14px"><h2 class="sec">状态标签：颜色 + 图标 + 文字</h2>
   <div style="display:flex;gap:10px;flex-wrap:wrap">{pills_all}</div></section>
  <section style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px">
   <div class="card" style="padding:18px;display:flex;flex-direction:column;gap:12px">
    <div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:17px">山高水长 · 圆角方章</b>{st('printing')}</div>
    <div class="bar sky"><i style="width:64%"></i></div><span class="muted" style="font-size:14px;font-weight:700">第 86 / 134 层 · 约 18 分钟</span></div>
   <div style="display:flex;flex-direction:column;gap:12px">
    <div style="display:flex;gap:10px"><button class="choice on" style="flex:1">{ic('check', 20)}PLA · 朱红</button><button class="choice" style="flex:1">PETG · 墨黑</button></div>
    <div style="display:flex;gap:10px"><span class="chip on">书写进步</span><span class="chip">课堂表现好</span><span class="chip">作业完成</span></div></div>
  </section>
  <section style="display:flex;gap:40px;align-items:baseline">
   <span style="font-size:32px;font-weight:900">页面标题 32</span><span style="font-size:19px;font-weight:900">卡片标题 19</span>
   <span style="font-size:17px;font-weight:700">正文 17</span><span class="lbl">标签 13</span><span class="coin" style="font-size:28px">{coin(28)}1,280</span></section>
 </div>
</div>'''
board('Main.dc.html', '太悦印坊 · 设计语言', 1440, 820, main)
boards.append(('Main.dc.html', '设计语言', 1440, 820, 0, False))

# ================= Student =================
# S-Login
body = f'''
<main style="flex:1;display:flex;flex-direction:column;align-items:center;padding:56px 26px 26px;gap:22px;background:#fff">
 {mascot(132, 'open', 'wave')}
 <h1 style="font-size:28px;font-weight:900;text-align:center">欢迎回到太悦印坊</h1>
 <p class="muted" style="font-size:16px;font-weight:700;margin-top:-10px">写好字，攒积分，印出你的第一方章</p>
 <form style="display:flex;flex-direction:column;gap:14px;width:100%;margin-top:8px">
  <div class="field"><label for="acc">账号（学号）</label><input id="acc" class="input focus" value="S2026001"></div>
  <div class="field"><label for="pwd">密码</label><div style="position:relative"><input id="pwd" class="input" type="password" value="password1">
   <button type="button" class="iconbtn" aria-label="显示密码" style="position:absolute;right:4px;top:4px">{ic('search', 22)}</button></div></div>
  <button type="button" class="btn btn-g" style="margin-top:10px">登录</button>
 </form>
 <p class="muted" style="font-size:14px;font-weight:700;text-align:center;margin-top:auto">忘记密码？请联系任课老师或前台重置</p>
</main>'''
board('S-Login.dc.html', '学生 · 登录', 390, 844, body); boards.append(('S-Login.dc.html', 'S-01 登录', 390, 844, 1, False))

# S-Home
body = s_top() + scroll(f'''
 <h1 style="font-size:24px;font-weight:900">林小悦，今天也写好字！</h1>
 <div class="card" style="padding:18px;display:flex;align-items:center;gap:16px;background:#FFF6D6;border-color:#F3D98C">
  {coin(56)}<div style="display:flex;flex-direction:column;gap:2px;flex:1"><span class="lbl" style="color:#8A5D00">可用积分</span>
  <b style="font-size:36px;font-weight:900;color:#3C3C3C;line-height:1">260</b><span style="font-size:14px;font-weight:700;color:#8A5D00">另有 88 冻结中 · 本周 +40</span></div>
  <a href="#" class="iconbtn" aria-label="查看积分明细" style="color:#8A5D00">{ic('chev', 26)}</a></div>
 <div style="display:flex;justify-content:space-between;align-items:center"><h2 class="sec">进行中</h2><a href="#" style="color:#0B66A0;font-weight:800;font-size:15px;text-decoration:none">全部</a></div>
 <div class="card" style="padding:14px;display:flex;gap:14px;align-items:center">
  <div style="background:#F8F6F2;border-radius:12px;padding:8px">{seal('山高水长', 56)}</div>
  <div style="flex:1;display:flex;flex-direction:column;gap:8px;min-width:0"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b style="font-size:16px">山高水长 · 方章</b>{st('printing')}</div>
   <div class="bar sky"><i style="width:64%"></i></div><span class="muted" style="font-size:13px;font-weight:700">约 18 分钟后完成</span></div></div>
 <div class="card" style="padding:14px;display:flex;gap:14px;align-items:center">
  <div style="width:72px;border-radius:12px;overflow:hidden">{obj('mountain', 72, '#E0F2FD', '#1A8FD6')}</div>
  <div style="flex:1;display:flex;flex-direction:column;gap:6px"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:16px">山形笔架</b>{st('queued')}</div>
   <span class="muted" style="font-size:13px;font-weight:700">排第 2 位 · 预计今天 16:40</span></div></div>
 <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px">
  <a href="#" class="card" style="padding:16px;display:flex;flex-direction:column;gap:10px;text-decoration:none;background:#F1E8FD;border-color:#D9C4F7;color:#6B3FB0">{ic('seal', 34)}<b style="font-size:17px">设计我的印章</b><span style="font-size:13px;font-weight:700">选模板，写上你的名字</span></a>
  <a href="#" class="card" style="padding:16px;display:flex;flex-direction:column;gap:10px;text-decoration:none;background:#E0F2FD;border-color:#B5DDF6;color:#0B66A0">{ic('grid', 34)}<b style="font-size:17px">逛模型库</b><span style="font-size:13px;font-weight:700">笔架、镇纸、把手…</span></a>
 </div>''') + s_tabs(0)
board('S-Home.dc.html', '学生 · 首页', 390, 844, body); boards.append(('S-Home.dc.html', 'S 首页', 390, 844, 1, False))

# S-Models
models = [('山形笔架', '86×42×18 mm', 80, 'mountain', '#E0F2FD', '#1A8FD6', False),
          ('竹节镇纸', '160×24×14 mm', 120, 'bamboo', '#E3F6DC', '#3E9F2B', False),
          ('圆柱印章把手', 'Ø14×45 mm', 30, 'handle', '#FDE3E1', '#D23B32', False),
          ('莲花笔舔', '70×70×12 mm', 60, 'lotus', '#F1E8FD', '#8E5BD6', False),
          ('祥云书签', '120×34×2 mm', 40, 'cloud', '#FFF0D5', '#F29A1F', False),
          ('文房收纳盒', '180×120×60 mm', 400, 'box', '#EFEDE9', '#9A948A', True)]
cards = ''
for n, s, p, k, bg, fg, locked in models:
    lock = (f'<span class="pill p-gray" style="position:absolute;top:8px;right:8px">{ic("lock", 14, sw=2.8)}差 140</span>' if locked else '')
    cards += (f'<a href="#" class="card" style="display:flex;flex-direction:column;overflow:hidden;text-decoration:none;color:#3C3C3C;position:relative">'
              f'{obj(k, 104, bg, fg)}{lock}<div style="padding:10px 12px 12px;display:flex;flex-direction:column;gap:4px">'
              f'<b style="font-size:16px">{n}</b><span class="muted" style="font-size:12px;font-weight:700">{s}</span>'
              f'<span class="coin" style="font-size:16px;{"color:#8C8C8C" if locked else ""}">{coin(18)}{p}</span></div></a>')
body = s_top() + scroll(f'''
 <div style="position:relative"><label for="q" style="position:absolute;left:-9999px">搜索模型</label><input id="q" class="input" placeholder="搜索模型，例如：笔架" style="padding-left:46px">
  <span style="position:absolute;left:14px;top:14px;color:#6E6E6E">{ic('search', 24)}</span></div>
 <div style="display:flex;gap:8px;overflow:hidden"><span class="chip on">全部</span><span class="chip">印章</span><span class="chip">把手</span><span class="chip">笔架</span><span class="chip">镇纸</span></div>
 <div style="display:flex;align-items:center;justify-content:space-between"><span style="font-weight:800;font-size:15px">只看我能兑换的</span>
  <span style="width:52px;height:30px;border-radius:999px;background:#E6E3DE;position:relative"><span style="position:absolute;left:3px;top:3px;width:24px;height:24px;border-radius:50%;background:#fff;box-shadow:0 2px 0 #CFCAC2"></span></span></div>
 <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">{cards}</div>''', gap='14px') + s_tabs(1)
board('S-Models.dc.html', '学生 · 模型库', 390, 844, body); boards.append(('S-Models.dc.html', 'S-03 模型库', 390, 844, 1, False))

# S-Studio
fonts = [('小篆 · 授权', True, 'STKaiti, KaiTi, serif'), ('汉隶 · 授权', False, "'STLiti', 'LiSu', serif"), ('楷书', False, "'Kaiti SC', KaiTi, serif")]
fl = ''.join(f'<button class="choice{" on" if on else ""}" style="justify-content:space-between"><span>{n}</span>'
             f'<span style="font-family:{ff};font-size:22px;color:#D23B32">山高水长</span></button>' for n, on, ff in fonts)
steps = ['模板', '文字', '字体', '外形', '把手']
stp = ''.join(f'<span class="pill {"p-skyx" if i == 2 else ("p-bam" if i < 2 else "p-gray")}">{ic("check", 14, sw=3) if i < 2 else ""}{s}</span>' for i, s in enumerate(steps))
body = (f'<header class="topbar" style="gap:12px"><button class="iconbtn" aria-label="关闭">{ic("x", 26)}</button>'
        f'<div class="bar" style="flex:1"><i style="width:56%"></i></div><span class="lbl">3/5</span></header>') + f'''
<div class="paper" style="flex:none;height:300px;display:flex;align-items:center;justify-content:center;position:relative;border-bottom:2px solid #E6E3DE">
 <div style="position:relative">{seal('山高水长', 200)}
  <span style="position:absolute;left:104px;top:8px;width:88px;height:88px;border:3px solid #1A8FD6;border-radius:6px"></span>
  <span style="position:absolute;right:-12px;top:2px;width:14px;height:14px;border-radius:50%;background:#1A8FD6;border:3px solid #fff"></span></div>
 <span class="lbl" style="position:absolute;bottom:14px;left:50%;transform:translateX(-50%)">32 × 32 mm · 朱文 · 盖印预览</span>
 <div style="position:absolute;top:12px;right:12px;display:flex;gap:8px"><button class="iconbtn" aria-label="撤销" style="background:#fff;border:2px solid #E6E3DE">{ic('back', 22)}</button></div>
</div>
<main style="flex:1;overflow:hidden;padding:16px 18px;display:flex;flex-direction:column;gap:12px">
 <div style="display:flex;gap:6px;flex-wrap:wrap">{stp}</div>
 <h2 class="sec">选一款字体</h2>
 {fl}
 <div style="display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:14px;background:#E3F6DC;color:#2B6E1C;font-weight:800;font-size:14px">{ic('check', 20, sw=3)}这款字体包含全部 4 个字</div>
</main>''' + footer('<button class="btn btn-g" style="width:100%">下一步：外形</button>')
board('S-Studio.dc.html', '学生 · 印章设计器', 390, 844, body); boards.append(('S-Studio.dc.html', 'S-08 印章设计器', 390, 844, 1, False))

# S-Checkout
rows = [('材料', 'PLA'), ('颜色', '<span style="display:inline-flex;align-items:center;gap:8px"><span style="width:18px;height:18px;border-radius:50%;background:#D23B32"></span>朱红</span>'),
        ('快接把手', '圆柱把手'), ('领取方式', '到店自取 · 前台取件柜')]
rr = ''.join(f'<div style="display:flex;justify-content:space-between;align-items:center;min-height:48px;border-bottom:2px solid #F1EEE9"><span class="muted" style="font-weight:700">{a}</span><b style="display:flex;align-items:center;gap:6px">{b}{ic("chev", 18)}</b></div>' for a, b in rows)
body = sub_top('确认打印', 'x') + scroll(f'''
 <div class="card" style="padding:14px;display:flex;gap:14px;align-items:center"><div class="paper" style="border-radius:12px;padding:8px">{seal('山高水长', 64)}</div>
  <div style="display:flex;flex-direction:column;gap:4px"><b style="font-size:17px">山高水长</b><span class="muted" style="font-size:14px;font-weight:700">圆角方章 32 mm · 朱文 · 小篆</span></div></div>
 <div style="display:flex;flex-direction:column">{rr}
  <div style="display:flex;justify-content:space-between;align-items:center;min-height:56px"><span class="muted" style="font-weight:700">数量</span>
   <div style="display:flex;align-items:center;gap:14px"><button class="iconbtn" aria-label="减少" style="border:2px solid #E6E3DE;color:#8C8C8C">{ic('minus', 20)}</button><b style="font-size:18px">1</b><button class="iconbtn" aria-label="增加" style="border:2px solid #E6E3DE;color:#0B66A0">{ic('plus', 20)}</button></div></div></div>
 <div class="card" style="padding:14px 16px;display:flex;flex-direction:column;gap:8px;font-size:15px;font-weight:700">
  <div style="display:flex;justify-content:space-between"><span class="muted">基础</span><span>20</span></div>
  <div style="display:flex;justify-content:space-between"><span class="muted">材料 约 9 克 × 2</span><span>18</span></div>
  <div style="display:flex;justify-content:space-between"><span class="muted">圆柱把手</span><span>30</span></div>
  <div style="display:flex;justify-content:space-between"><span class="muted">尺寸附加（31–45 mm）</span><span>20</span></div>
  <div style="display:flex;justify-content:space-between;border-top:2px solid #F1EEE9;padding-top:8px;font-size:17px"><b>合计</b><span class="coin">{coin(20)}88</span></div>
  <div class="muted" style="font-size:13px">可用 260 → 提交后 172</div></div>
 <div style="display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:14px;background:#E0F2FD;color:#0B66A0;font-weight:800;font-size:14px">{ic('clock', 20)}不超过 300 积分，提交后直接排队</div>''', gap='14px') + footer(f'<button class="btn btn-g" style="width:100%">提交打印 · {coin(22)}88</button>')
board('S-Checkout.dc.html', '学生 · 打印确认', 390, 844, body); boards.append(('S-Checkout.dc.html', 'S-04 打印确认', 390, 844, 1, False))

# S-Task
tl = [('已提交', '10:02 · 林小悦', 'done'), ('审核', '免审核，直接排队', 'done'), ('准备完成', '10:05 · 已生成模型并切片', 'done'),
      ('开始打印', '10:31 · 管理员 张敏 在 P2S-01 启动', 'done'), ('打印中', '已完成 64%', 'now'), ('可以取件', '预计 11:12', 'todo')]
tlh = ''
for i, (a, b, s) in enumerate(tl):
    dot = {'done': 'background:#3E9F2B;box-shadow:0 0 0 2px #3E9F2B', 'now': 'background:#1A8FD6;box-shadow:0 0 0 6px #B5DDF6', 'todo': 'background:#fff;box-shadow:0 0 0 2px #CFCAC2'}[s]
    line = '' if i == len(tl) - 1 else f'<span style="position:absolute;left:9px;top:22px;bottom:-6px;width:2px;background:{"#3E9F2B" if s == "done" else "#E6E3DE"}"></span>'
    tlh += (f'<div style="display:flex;gap:14px;position:relative;padding-bottom:14px"><span class="dot" style="{dot}"></span>{line}'
            f'<div style="display:flex;flex-direction:column;gap:2px"><b style="font-size:15px;{"color:#8C8C8C" if s == "todo" else ""}">{a}</b><span class="muted" style="font-size:13px;font-weight:700">{b}</span></div></div>')
body = sub_top('TY-261113-0012') + scroll(f'''
 <div style="border-radius:20px;background:#1A8FD6;box-shadow:0 4px 0 #136FA8;padding:18px;color:#fff;display:flex;flex-direction:column;gap:12px">
  <div style="display:flex;align-items:center;gap:10px">{ic('printer', 30)}<b style="font-size:24px;font-weight:900">打印中</b><span style="margin-left:auto;font-weight:800">64%</span></div>
  <div class="bar" style="background:rgba(255,255,255,.3)"><i style="width:64%;background:#fff"></i></div>
  <span style="font-weight:800;font-size:15px">第 86 / 134 层 · 约 18 分钟后完成 · P2S-01</span></div>
 <div style="display:flex;flex-direction:column">{tlh}</div>
 <div class="card" style="padding:12px 14px;display:flex;gap:12px;align-items:center"><div class="paper" style="border-radius:10px;padding:6px">{seal('山高水长', 48)}</div>
  <div style="flex:1;display:flex;flex-direction:column;gap:2px;font-size:14px;font-weight:700"><b>最终校样</b><span class="muted">镜像印面已生成 · 88 积分已扣除</span></div>{ic('chev', 22, '#6E6E6E')}</div>''', gap='16px') + footer(
    '<button class="btn btn-wr" style="width:100%">申请取消</button><p class="muted" style="font-size:13px;font-weight:700;text-align:center;margin-top:10px">已经开始打印，取消需要管理员处理</p>')
board('S-Task.dc.html', '学生 · 任务详情', 390, 844, body); boards.append(('S-Task.dc.html', 'S-05/06 进度与取消', 390, 844, 1, False))

# S-Pickup
code = ''.join(f'<span class="codebox">{c}</span>' for c in '483196')
body = sub_top('取件信息') + scroll(f'''
 <div style="display:flex;flex-direction:column;align-items:center;gap:6px">{mascot(108, 'open', 'box')}<h1 style="font-size:26px;font-weight:900">可以取件啦！</h1>
  <p class="muted" style="font-weight:700">把取件码出示给老师或前台</p></div>
 <div class="card" style="padding:18px;display:flex;flex-direction:column;align-items:center;gap:16px">
  <div style="display:flex;gap:8px" aria-label="取件码 483196">{code}</div>
  {qr(150)}
  <span class="lbl">打开屏幕亮度，方便扫码</span></div>
 <div style="display:flex;flex-direction:column;gap:10px;font-size:15px;font-weight:700">
  <div style="display:flex;gap:12px;align-items:center">{ic('gift', 22, '#6E6E6E')}<span>前台取件柜</span></div>
  <div style="display:flex;gap:12px;align-items:center">{ic('clock', 22, '#6E6E6E')}<span>周二至周日 09:00–20:00</span></div>
  <div style="display:flex;gap:12px;align-items:center">{ic('seal', 22, '#6E6E6E')}<span>山高水长 · 圆角方章 + 圆柱把手</span></div></div>''', gap='16px', bg='#fff') + s_tabs(3)
board('S-Pickup.dc.html', '学生 · 取件信息', 390, 844, body); boards.append(('S-Pickup.dc.html', 'S-07 取件信息', 390, 844, 1, False))

# S-Points
led = [('+20', '书写进步', '王老师 · 今天 09:40', 'bam', 'plus'), ('−88', '冻结：打印「山高水长」', '提交任务 · 今天 10:02', 'amber', 'lock'),
       ('+10', '课堂表现好', '王老师 · 昨天 16:10', 'bam', 'plus'), ('−5', '未完成作业', '王老师 · 11月10日', 'red', 'minus'),
       ('−40', '打印「祥云书签」', '已扣除 · 11月08日', 'red', 'printer'), ('+50', '作品获奖', '管理员 张敏 · 11月06日', 'bam', 'plus')]
colors = {'bam': ('#E3F6DC', '#2B6E1C'), 'amber': ('#FFF0D5', '#9A5200'), 'red': ('#FDE3E1', '#B42A22')}
lh = ''.join(f'<div style="display:flex;gap:12px;align-items:center;min-height:64px;border-bottom:2px solid #F1EEE9">'
             f'<span style="width:44px;height:44px;border-radius:14px;background:{colors[c][0]};color:{colors[c][1]};display:flex;align-items:center;justify-content:center;flex:none">{ic(i, 22, sw=2.8)}</span>'
             f'<div style="flex:1;display:flex;flex-direction:column;gap:2px;min-width:0"><b style="font-size:15px">{t}</b><span class="muted" style="font-size:13px;font-weight:700">{s}</span></div>'
             f'<b style="font-size:18px;color:{colors[c][1]}">{a}</b></div>' for a, t, s, c, i in led)
body = sub_top('我的积分') + scroll(f'''
 <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">
  <div class="card" style="padding:14px;background:#FFF6D6;border-color:#F3D98C;display:flex;flex-direction:column;gap:4px"><span class="lbl" style="color:#8A5D00">可用</span><span class="coin" style="font-size:30px;color:#3C3C3C">{coin(28)}260</span></div>
  <div class="card" style="padding:14px;display:flex;flex-direction:column;gap:4px"><span class="lbl">冻结中</span><b style="font-size:30px;font-weight:900">88</b></div></div>
 <div style="display:flex;padding:4px;border-radius:14px;background:#EFEDE9;gap:4px">
  <button class="btn btn-sm" style="flex:1;background:#fff;color:#0B66A0;box-shadow:0 2px 0 #E6E3DE;min-height:40px">全部</button>
  <button class="btn btn-sm" style="flex:1;background:transparent;color:#5A5A5A;min-height:40px">收入</button>
  <button class="btn btn-sm" style="flex:1;background:transparent;color:#5A5A5A;min-height:40px">支出</button></div>
 <div style="display:flex;flex-direction:column">{lh}</div>''', gap='14px') + s_tabs(4)
board('S-Points.dc.html', '学生 · 我的积分', 390, 844, body); boards.append(('S-Points.dc.html', 'S-02 我的积分', 390, 844, 1, False))

# ================= Teacher =================
def t_top():
    return (f'<header class="topbar"><div style="display:flex;align-items:center;gap:10px">{mascot(34)}'
            f'<span style="font-size:18px;font-weight:900;color:#D23B32">太悦印坊</span><span class="pill p-sky">老师</span></div>'
            f'<button class="iconbtn" aria-label="通知">{ic("bell", 26)}</button></header>')
tiles = [('coins', '登分', '为学生加减积分', '#E3F6DC', '#2B6E1C', '#BFE6B2'), ('printer', '创建打印', '替学生提交任务', '#E0F2FD', '#0B66A0', '#B5DDF6'),
         ('gift', '待取件 5', '核对后确认取件', '#FFF0D5', '#9A5200', '#F6D49A'), ('hour', '待审核 2', '学生提交的申请', '#F1E8FD', '#6B3FB0', '#D9C4F7')]
th = ''.join(f'<a href="#" class="card" style="padding:14px;display:flex;flex-direction:column;gap:8px;text-decoration:none;background:{bg};border-color:{bd};color:{fg}">{ic(i, 30)}<b style="font-size:17px">{t}</b><span style="font-size:13px;font-weight:700">{s}</span></a>' for i, t, s, bg, fg, bd in tiles)
body = t_top() + scroll(f'''
 <h1 style="font-size:24px;font-weight:900">王老师，早上好</h1>
 <div class="card" style="padding:14px 16px;display:flex;flex-direction:column;gap:10px"><div style="display:flex;justify-content:space-between"><b>今日已发积分</b><span class="coin">{coin(20)}380 / 2,000</span></div><div class="bar"><i style="width:19%"></i></div></div>
 <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">{th}</div>
 <div class="card" style="padding:14px;display:flex;gap:12px;align-items:center;background:#FDE3E1;border-color:#F4B9B4;color:#B42A22">{ic('alert', 28)}
  <div style="flex:1;display:flex;flex-direction:column;gap:2px"><b style="font-size:15px">李想的「祥云书签」打印失败</b><span style="font-size:13px;font-weight:700">管理员正在处理 · 你可补充问题说明</span></div>{ic('chev', 22)}</div>
 <h2 class="sec">本班打印进度</h2>
 <div style="display:flex;flex-direction:column;gap:0">
  <div style="display:flex;gap:12px;align-items:center;min-height:60px;border-bottom:2px solid #F1EEE9">{av('林', 0)}<div style="flex:1"><b>林小悦</b><div class="muted" style="font-size:13px;font-weight:700">山高水长 · 64%</div></div>{st('printing')}</div>
  <div style="display:flex;gap:12px;align-items:center;min-height:60px;border-bottom:2px solid #F1EEE9">{av('刘', 2)}<div style="flex:1"><b>刘欣然</b><div class="muted" style="font-size:13px;font-weight:700">竹节镇纸</div></div>{st('done')}</div></div>''', gap='14px') + t_tabs(0)
board('T-Home.dc.html', '老师 · 工作台', 390, 844, body); boards.append(('T-Home.dc.html', 'T 工作台', 390, 844, 2, False))

# T-PickStudent (sheet)
stu = [('林小悦', 'S2026001', 260, True, 0), ('李想', 'S2026004', 75, True, 1), ('刘欣然', 'S2026007', 410, True, 2), ('卢晓', 'S2026010', 120, False, 3), ('黎安', 'S2026012', 35, False, 4)]
sh = ''.join(f'<button class="choice{" on" if on else ""}" style="width:100%">{av(n, i)}<span style="flex:1;display:flex;flex-direction:column;gap:2px"><span>{n}</span>'
             f'<span class="muted" style="font-size:13px;font-weight:700">{sid} · 周六篆刻班</span></span><span class="coin" style="font-size:15px">{coin(16)}{p}</span>'
             f'<span class="check{" on" if on else ""}">{ic("check", 16, sw=3.2) if on else ""}</span></button>' for n, sid, p, on, i in stu)
body = f'''
<div style="position:absolute;inset:0;background:rgba(40,36,30,.45)"></div>
<section style="position:absolute;left:0;right:0;bottom:0;top:84px;background:#fff;border-radius:24px 24px 0 0;display:flex;flex-direction:column" aria-label="选择学生">
 <div style="display:flex;justify-content:center;padding-top:10px"><span style="width:48px;height:5px;border-radius:5px;background:#E6E3DE"></span></div>
 <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 18px 4px"><h1 style="font-size:21px;font-weight:900">选择学生</h1><button class="iconbtn" aria-label="关闭">{ic('x', 24)}</button></div>
 <div style="padding:8px 18px;display:flex;flex-direction:column;gap:12px">
  <div style="position:relative"><label for="sq" style="position:absolute;left:-9999px">搜索学生</label><input id="sq" class="input focus" value="l" style="padding-left:46px"><span style="position:absolute;left:14px;top:14px;color:#6E6E6E">{ic('search', 24)}</span></div>
  <span class="muted" style="font-size:13px;font-weight:700">按姓名、学号或拼音首字母搜索 · 找到 5 人</span>
  <div style="display:flex;gap:8px"><span class="chip">全部班级</span><span class="chip on">周六篆刻班</span><span class="chip">少儿启蒙班</span></div></div>
 <div style="flex:1;overflow:hidden;padding:4px 18px;display:flex;flex-direction:column;gap:10px">{sh}</div>
 {footer('<button class="btn btn-g" style="width:100%">选好了（3 人）</button>')}
</section>'''
board('T-PickStudent.dc.html', '老师 · 选择学生', 390, 844, body); boards.append(('T-PickStudent.dc.html', 'T-02 选择学生', 390, 844, 2, False))

# T-Points
body = sub_top('登分') + scroll(f'''
 <div class="card" style="padding:12px 14px;display:flex;align-items:center;gap:12px"><div style="display:flex">{av('林', 0, 36)}<span style="margin-left:-10px">{av('李', 1, 36)}</span><span style="margin-left:-10px">{av('刘', 2, 36)}</span></div>
  <b style="flex:1;font-size:15px">林小悦、李想、刘欣然</b><a href="#" style="color:#0B66A0;font-weight:800;text-decoration:none">更换</a></div>
 <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px"><button class="btn btn-g">{ic('plus', 22, sw=3)}加分</button><button class="btn btn-w" style="color:#B42A22">{ic('minus', 22, sw=3)}扣分</button></div>
 <div style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 0"><span class="lbl">每人</span><b style="font-size:56px;font-weight:900;color:#2B6E1C;line-height:1">+20</b></div>
 <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px"><span class="chip" style="justify-content:center">5</span><span class="chip" style="justify-content:center">10</span><span class="chip on" style="justify-content:center">20</span><span class="chip" style="justify-content:center">50</span></div>
 <div style="display:flex;flex-direction:column;gap:8px"><span class="lbl">原因</span><div style="display:flex;gap:8px;flex-wrap:wrap"><span class="chip">课堂表现好</span><span class="chip">作业完成</span><span class="chip on">书写进步</span><span class="chip">作品获奖</span></div>
  <label for="note" style="position:absolute;left:-9999px">补充说明</label><input id="note" class="input" value="楷书结构明显进步"></div>
 <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;border-radius:14px;background:#E3F6DC;color:#2B6E1C;font-weight:800">
  <span>3 位学生各 +20</span><span class="coin" style="color:#2B6E1C">{coin(20)}共 60</span></div>
 <div style="display:flex;flex-direction:column;gap:6px"><div style="display:flex;justify-content:space-between" class="lbl"><span>今日额度</span><span>提交后剩余 1,560</span></div><div class="bar"><i style="width:22%"></i></div></div>''', gap='14px') + footer('<button class="btn btn-g" style="width:100%">确认登分</button>')
board('T-Points.dc.html', '老师 · 登分', 390, 844, body); boards.append(('T-Points.dc.html', 'T-03 登分', 390, 844, 2, False))

# T-NewTask
stps = ['学生', '物品', '参数', '确认']
sp = '<div style="display:flex;align-items:center;gap:6px">' + ''.join(
    f'<span style="display:flex;align-items:center;gap:6px"><span style="width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:14px;'
    f'{"background:#3E9F2B;color:#fff" if i < 2 else ("background:#1A8FD6;color:#fff" if i == 2 else "background:#EFEDE9;color:#6E6E6E")}">{ic("check", 16, sw=3.2) if i < 2 else i + 1}</span>'
    f'<span style="font-weight:800;font-size:14px">{s}</span></span>{"<span style=width:14px;height:2px;background:#E6E3DE></span>" if i < 3 else ""}' for i, s in enumerate(stps)) + '</div>'
sp = sp.replace('<span style=width:14px;height:2px;background:#E6E3DE></span>', '<span style="width:14px;height:2px;background:#E6E3DE"></span>')
colors_sw = ''.join(f'<button class="iconbtn" aria-label="{n}" style="width:44px;height:44px;border-radius:50%;background:{c};{"box-shadow:0 0 0 3px #fff,0 0 0 6px #1A8FD6" if on else "border:2px solid #E6E3DE"}"></button>'
                    for n, c, on in [('朱红', '#D23B32', True), ('墨黑', '#2A2A2A', False), ('象牙白', '#F4EEDF', False), ('竹青', '#4E8A5E', False)])
body = sub_top('创建打印任务') + scroll(f'''
 {sp}
 <div class="card" style="padding:12px 14px;display:flex;gap:12px;align-items:center">{av('林', 0)}<div style="flex:1"><b>林小悦</b><div class="muted" style="font-size:13px;font-weight:700">S2026001 · 周六篆刻班</div></div><span class="coin">{coin(18)}260</span></div>
 <div class="card" style="padding:12px 14px;display:flex;gap:12px;align-items:center"><div class="paper" style="border-radius:10px;padding:6px">{seal('山高水长', 44)}</div><div style="flex:1"><b>林小悦的印章</b><div class="muted" style="font-size:13px;font-weight:700">山高水长 · 圆角方章 32 mm</div></div></div>
 <h2 class="sec">材料</h2>
 <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px"><button class="choice on">{ic('check', 20, sw=3)}PLA</button><button class="choice">PETG</button></div>
 <h2 class="sec">颜色</h2><div style="display:flex;gap:14px">{colors_sw}</div>
 <div style="display:flex;justify-content:space-between;align-items:center"><h2 class="sec">数量</h2>
  <div style="display:flex;align-items:center;gap:14px"><button class="iconbtn" aria-label="减少" style="border:2px solid #E6E3DE;color:#0B66A0">{ic('minus', 20)}</button><b style="font-size:20px">2</b><button class="iconbtn" aria-label="增加" style="border:2px solid #E6E3DE;color:#0B66A0">{ic('plus', 20)}</button></div></div>
 <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;border-radius:14px;background:#FFF6D6;font-weight:800;color:#8A5D00"><span>共需 176 积分</span><span>林小悦剩余 84</span></div>
 <span class="muted" style="font-size:13px;font-weight:700">老师创建的任务免审核，提交后直接排队</span>''', gap='12px') + footer('<button class="btn btn-g" style="width:100%">下一步：确认积分</button>')
board('T-NewTask.dc.html', '老师 · 创建打印任务', 390, 844, body); boards.append(('T-NewTask.dc.html', 'T-04 创建打印任务', 390, 844, 2, False))

# T-Pickup
pk = [('林小悦', '山高水长 · 方章 + 把手', '今天 11:12', True, 0, 'seal'), ('刘欣然', '竹节镇纸', '今天 09:30', True, 2, 'bamboo'), ('卢晓', '莲花笔舔', '昨天 17:45', False, 3, 'lotus')]
ph = ''
for n, item, t, on, i, k in pk:
    thumb = (f'<div class="paper" style="border-radius:10px;padding:5px">{seal("山高水长", 42)}</div>' if k == 'seal'
             else f'<div style="width:52px;border-radius:10px;overflow:hidden">{obj(k, 52, "#E3F6DC", "#3E9F2B")}</div>')
    ph += (f'<button class="choice{" on" if on else ""}" style="width:100%"><span class="check{" on" if on else ""}">{ic("check", 16, sw=3.2) if on else ""}</span>{thumb}'
           f'<span style="flex:1;display:flex;flex-direction:column;gap:2px"><span>{n}</span><span class="muted" style="font-size:13px;font-weight:700">{item} · 完成于 {t}</span></span></button>')
body = sub_top('待取件') + scroll(f'''
 <div style="display:flex;gap:8px"><span class="chip on">周六篆刻班 3</span><span class="chip">少儿启蒙班 2</span></div>
 <div style="display:flex;justify-content:space-between;align-items:center"><span class="lbl">勾选当面交给学生的成品</span><a href="#" style="color:#0B66A0;font-weight:800;text-decoration:none;font-size:15px">全选</a></div>
 <div style="display:flex;flex-direction:column;gap:10px">{ph}</div>
 <div style="display:flex;gap:10px;align-items:center;padding:12px 14px;border-radius:14px;background:#FFF0D5;color:#9A5200;font-weight:800;font-size:14px">{ic('alert', 20)}请核对学生本人和物品后再确认</div>''', gap='14px') + footer('<button class="btn btn-g" style="width:100%">确认取件（2 件）</button>') + t_tabs(4)
board('T-Pickup.dc.html', '老师 · 待取件', 390, 844, body); boards.append(('T-Pickup.dc.html', 'T-07 确认取件', 390, 844, 2, False))

# T-TaskIssue
types = ['打印失败', '成品破损', '字形错误', '尺寸不对', '颜色不对', '其他']
ty = ''.join(f'<span class="chip{" on" if t == "字形错误" else ""}">{t}</span>' for t in types)
body = sub_top('反馈问题') + scroll(f'''
 <div class="card" style="padding:12px 14px;display:flex;gap:12px;align-items:center"><div class="paper" style="border-radius:10px;padding:5px">{seal('福', 44, 'bai', 'circle')}</div>
  <div style="flex:1"><b>李想 · 单字圆章「福」</b><div class="muted" style="font-size:13px;font-weight:700">TY-261112-0007 · 待取件</div></div></div>
 <div style="display:flex;flex-direction:column;gap:8px"><span class="lbl">问题类型</span><div style="display:flex;gap:8px;flex-wrap:wrap">{ty}</div></div>
 <div class="field"><label for="desc">问题说明</label><textarea id="desc" class="input" style="height:120px;padding:14px;line-height:1.5;resize:none">白文笔画太细，盖出来“福”字右半边断开了，学生希望加粗后重打。</textarea></div>
 <div style="display:flex;flex-direction:column;gap:8px"><span class="lbl">照片（可选）</span>
  <div style="display:flex;gap:10px"><span style="width:84px;height:84px;border-radius:14px;background:#F8F6F2;border:2px solid #E6E3DE;display:flex;align-items:center;justify-content:center">{seal('福', 56, 'bai', 'circle')}</span>
   <button class="iconbtn" aria-label="添加照片" style="width:84px;height:84px;border-radius:14px;border:2px dashed #CFCAC2;color:#6E6E6E">{ic('plus', 28)}</button></div></div>
 <span class="muted" style="font-size:13px;font-weight:700">提交后会通知管理员，并在任务详情里显示处理进展</span>''', gap='16px') + footer('<button class="btn btn-g" style="width:100%">提交反馈</button>')
board('T-Issue.dc.html', '老师 · 反馈问题', 390, 844, body); boards.append(('T-Issue.dc.html', 'T-05/06 反馈问题', 390, 844, 2, False))

# ================= Admin =================
NAV = [('chart', '数据看板'), ('play', '任务调度'), ('list', '全部任务'), ('alert', '异常任务'), ('gift', '取件核销'), ('coins', '积分管理'),
       ('cube', '模型管理'), ('tag', '价格规则'), ('printer', '打印机'), ('users', '账号管理'), ('gear', '系统设置')]
def side(active):
    items = ''
    for i, (n, t) in enumerate(NAV):
        badge = '<span class="pill p-red" style="margin-left:auto;height:24px">2</span>' if t == '异常任务' else ''
        items += f'<a href="#" class="nav{" on" if t == active else ""}">{ic(n, 24)}{t}{badge}</a>'
    return (f'<aside class="side" aria-label="管理后台导航"><div style="display:flex;align-items:center;gap:10px;padding:4px 8px 18px">{mascot(40)}'
            f'<div style="display:flex;flex-direction:column"><b style="font-size:19px;font-weight:900;color:#D23B32">太悦印坊</b><span class="lbl">管理后台</span></div></div>{items}'
            f'<div style="margin-top:auto;display:flex;gap:10px;align-items:center;padding:12px 8px 0;border-top:2px solid #F1EEE9">{av("张", 1, 36)}<div><b style="font-size:14px">张敏</b><div class="lbl">管理员</div></div></div></aside>')
def admin(fname, title, label, active, inner, h=1000, row=3):
    body = side(active) + f'<div style="flex:999 1 560px;min-width:0;padding:28px 32px;display:flex;flex-direction:column;gap:22px">{inner}</div>'
    board(fname, title, 1440, h, body, page=True)
    boards.append((fname, label, 1440, h, row, True))
def head(t, sub, actions=''):
    return (f'<div style="display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap"><div style="display:flex;flex-direction:column;gap:4px">'
            f'<h1 style="font-size:30px;font-weight:900">{t}</h1><span class="muted" style="font-weight:700">{sub}</span></div><div style="display:flex;gap:12px;flex-wrap:wrap">{actions}</div></div>')
def sel(label, val):
    return (f'<label style="display:flex;flex-direction:column;gap:4px"><span class="lbl">{label}</span>'
            f'<span class="input" style="display:flex;align-items:center;justify-content:space-between;gap:16px;height:46px;min-width:150px;background:#fff">{val}{ic("chev", 18, "#6E6E6E")}</span></label>')

# A-Dashboard
kpis = [('任务数', '186', '较上期 +12%', 'up'), ('已完成', '171', '完成率 92%', 'up'), ('异常', '6', '较上期 −2', 'up'),
        ('积分发放', '9,840', '较上期 +8%', 'up'), ('积分消耗', '7,215', '较上期 +15%', 'up'), ('打印机利用率', '62%', '营业时段内', 'up')]
kh = ''.join(f'<div class="card kpi"><span class="lbl">{a}</span><b>{b}</b><span class="{d}">{c}</span></div>' for a, b, c, d in kpis)
vals = [4, 6, 5, 8, 7, 3, 9, 6, 7, 5, 8, 10, 6, 4, 7, 9, 8, 6, 5, 7, 11, 9, 6, 8, 7, 5, 9, 10, 8, 6]
bars = ''.join(f'<span style="flex:1;height:{v * 15}px;border-radius:6px 6px 0 0;background:{"#1A8FD6" if i == len(vals) - 1 else "#7CC4EE"}"></span>' for i, v in enumerate(vals))
hot = [('圆角方章（定制）', 58), ('山形笔架', 31), ('单字圆章（定制）', 24), ('竹节镇纸', 19), ('圆柱印章把手', 16)]
hh = ''.join(f'<div style="display:flex;flex-direction:column;gap:6px"><div style="display:flex;justify-content:space-between;font-weight:800;font-size:14px"><span>{i + 1}. {n}</span><span>{c}</span></div>'
             f'<div class="bar" style="height:12px"><i style="width:{c / 58 * 100:.0f}%;background:{"#D23B32" if i == 0 else "#F29A1F"}"></i></div></div>' for i, (n, c) in enumerate(hot))
pts = [(320, 210), (280, 260), (410, 240), (360, 300)]
ph2 = ''.join(f'<div style="display:flex;flex-direction:column;gap:6px;flex:1;align-items:center"><div style="display:flex;gap:6px;align-items:flex-end;height:170px">'
              f'<span style="width:28px;height:{a / 2.6:.0f}px;border-radius:6px 6px 0 0;background:#3E9F2B"></span><span style="width:28px;height:{b / 2.6:.0f}px;border-radius:6px 6px 0 0;background:#F5B90F"></span></div>'
              f'<span class="lbl">第 {i + 1} 周</span></div>' for i, (a, b) in enumerate(pts))
inner = head('数据看板', '近 30 天 · 全部班级 · 示例数据',
             f'<button class="btn btn-w btn-sm">{ic("download", 20)}导出 CSV</button>') + f'''
<div class="card" style="padding:14px 16px;display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end">{sel('时间', '近 30 天')}{sel('班级', '全部班级')}{sel('学生', '全部学生')}{sel('打印机', '全部打印机')}</div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(170px,100%),1fr));gap:14px">{kh}</div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr));gap:18px">
 <section class="card" style="padding:18px;display:flex;flex-direction:column;gap:14px"><h2 class="sec">每日任务量</h2>
  <div style="display:flex;gap:5px;align-items:flex-end;height:180px;border-bottom:2px solid #E6E3DE">{bars}</div><div style="display:flex;justify-content:space-between" class="lbl"><span>10月15日</span><span>11月13日</span></div></section>
 <section class="card" style="padding:18px;display:flex;flex-direction:column;gap:14px"><div style="display:flex;justify-content:space-between;align-items:center"><h2 class="sec">积分发放 vs 消耗</h2>
  <div style="display:flex;gap:14px" class="lbl"><span style="display:flex;align-items:center;gap:6px"><span style="width:12px;height:12px;border-radius:3px;background:#3E9F2B"></span>发放</span><span style="display:flex;align-items:center;gap:6px"><span style="width:12px;height:12px;border-radius:3px;background:#F5B90F"></span>消耗</span></div></div>
  <div style="display:flex;gap:10px;border-bottom:2px solid #E6E3DE;padding-bottom:4px">{ph2}</div></section>
</div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr));gap:18px">
 <section class="card" style="padding:18px;display:flex;flex-direction:column;gap:14px"><h2 class="sec">热门物品</h2>{hh}</section>
 <section class="card" style="padding:18px;display:flex;flex-direction:column;gap:14px"><h2 class="sec">打印机利用率</h2>
  <div style="display:flex;flex-direction:column;gap:14px">
   <div style="display:flex;flex-direction:column;gap:6px"><div style="display:flex;justify-content:space-between;font-weight:800;font-size:14px"><span>P2S-01</span><span>71%</span></div><div class="bar sky" style="height:12px"><i style="width:71%"></i></div></div>
   <div style="display:flex;flex-direction:column;gap:6px"><div style="display:flex;justify-content:space-between;font-weight:800;font-size:14px"><span>P2S-02</span><span>58%</span></div><div class="bar sky" style="height:12px"><i style="width:58%"></i></div></div>
   <div style="display:flex;flex-direction:column;gap:6px"><div style="display:flex;justify-content:space-between;font-weight:800;font-size:14px"><span>P2S-03</span><span>57%</span></div><div class="bar sky" style="height:12px"><i style="width:57%"></i></div></div></div></section>
</div>'''
admin('A-Dashboard.dc.html', '管理员 · 数据看板', 'A-10 数据看板', '数据看板', inner, 1060)

# A-Dispatch
qtasks = [('TY-261113-0013', '林小悦', '山高水长 · 圆角方章 + 圆柱把手', 'PLA · 朱红 · ×1', '42 分钟', True, 'seal'),
          ('TY-261113-0014', '刘欣然', '竹节镇纸', 'PLA · 竹青 · ×2', '1 小时 05 分', False, 'bamboo'),
          ('TY-261113-0016', '卢晓', '太悦 · 双字长章', 'PETG · 墨黑 · ×1', '38 分钟', False, 'seal2')]
qh = ''
for no, n, item, par, dur, on, k in qtasks:
    th = (f'<div class="paper" style="border-radius:10px;padding:5px">{seal("山高水长" if k == "seal" else "太悦", 46)}</div>' if k != 'bamboo'
          else f'<div style="width:56px;border-radius:10px;overflow:hidden">{obj("bamboo", 56, "#E3F6DC", "#3E9F2B")}</div>')
    qh += (f'<button class="choice{" on" if on else ""}" style="width:100%;align-items:flex-start;padding:14px">{th}<span style="flex:1;display:flex;flex-direction:column;gap:4px">'
           f'<span style="display:flex;justify-content:space-between;gap:8px"><span>{n} · {item}</span>{st("ready")}</span>'
           f'<span class="muted" style="font-size:13px;font-weight:700">{no} · {par} · 预计 {dur}</span></span></button>')
def ams(slots):
    return '<div style="display:flex;gap:8px">' + ''.join(
        f'<span style="display:flex;flex-direction:column;align-items:center;gap:3px;font-size:12px;font-weight:800"><span style="width:30px;height:30px;border-radius:50%;background:{c};border:2px solid {"#1A8FD6" if hl else "#E6E3DE"};{"box-shadow:0 0 0 3px #B5DDF6" if hl else ""}"></span>{m}</span>'
        for c, m, hl in slots) + '</div>'
pr = [('P2S-01', '空闲', 'p-bam', True, ams([('#D23B32', 'PLA', True), ('#2A2A2A', 'PLA', False), ('#F4EEDF', 'PLA', False), ('#4E8A5E', 'PETG', False)]), '喷嘴 26° · 热床 25°'),
      ('P2S-02', '打印中 64%', 'p-skyx', False, ams([('#D23B32', 'PLA', False), ('#2A2A2A', 'PLA', False), ('#F4EEDF', 'PLA', False), ('#4E8A5E', 'PLA', False)]), '剩余 18 分钟'),
      ('P2S-03', '待清台', 'p-amber', False, ams([('#2A2A2A', 'PETG', False), ('#E6E3DE', '空', False), ('#F4EEDF', 'PLA', False), ('#D23B32', 'PLA', False)]), '上一单已完成')]
prh = ''.join(f'<button class="choice{" on" if on else ""}" style="width:100%;flex-direction:column;align-items:stretch;gap:10px;padding:14px">'
              f'<span style="display:flex;justify-content:space-between;align-items:center"><span style="display:flex;align-items:center;gap:8px">{ic("printer", 22)}{n}</span><span class="pill {c}">{s}</span></span>'
              f'<span style="display:flex;justify-content:space-between;align-items:center">{a}<span class="muted" style="font-size:13px;font-weight:700">{t}</span></span></button>' for n, s, c, on, a, t in pr)
checks = [('门店网关在线', '延迟 42 ms'), ('打印机空闲', 'P2S-01'), ('遥测新鲜', '3 秒前'), ('无故障码', 'HMS 正常'),
          ('料盘匹配', '槽位 1 · PLA 朱红'), ('打印文件就绪', '已切片 · 校验通过'), ('机型匹配', 'Bambu Lab P2S')]
ch = ''.join(f'<div style="display:flex;align-items:center;gap:10px;min-height:38px"><span style="width:26px;height:26px;border-radius:50%;background:#3E9F2B;color:#fff;display:flex;align-items:center;justify-content:center;flex:none">{ic("check", 16, sw=3.2)}</span>'
             f'<b style="flex:1;font-size:15px">{a}</b><span class="muted" style="font-size:13px;font-weight:700">{b}</span></div>' for a, b in checks)
inner = head('任务调度', '选一个待开始任务和一台空闲打印机，检查通过后启动') + f'''
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(330px,100%),1fr));gap:20px;align-items:start">
 <section style="display:flex;flex-direction:column;gap:12px"><div style="display:flex;justify-content:space-between;align-items:center"><h2 class="sec">待开始 · 3</h2><span class="lbl">按优先级与提交时间</span></div>{qh}</section>
 <section style="display:flex;flex-direction:column;gap:12px"><div style="display:flex;justify-content:space-between;align-items:center"><h2 class="sec">打印机</h2><span class="pill p-bam">{ic('wifi', 14, sw=2.8)}网关在线</span></div>{prh}</section>
 <section class="card" style="padding:18px;display:flex;flex-direction:column;gap:10px"><h2 class="sec">启动前检查</h2>
  <span class="muted" style="font-size:14px;font-weight:700">林小悦 · 山高水长 → P2S-01</span>{ch}
  <label style="display:flex;gap:12px;align-items:flex-start;padding:12px;border-radius:14px;background:#FFF0D5;border:2px solid #F6D49A;margin-top:4px;cursor:pointer">
   <span class="check on" style="margin-top:2px">{ic('check', 16, sw=3.2)}</span>
   <span style="display:flex;flex-direction:column;gap:2px"><b style="color:#9A5200">我已亲自确认打印平台清空</b><span style="font-size:13px;font-weight:700;color:#9A5200">每一单都要重新确认，不会沿用上一单</span></span></label>
  <button class="btn btn-g" style="margin-top:8px">{ic('play', 20)}开始打印</button>
  <span class="muted" style="font-size:13px;font-weight:700;text-align:center">收到打印机「运行中」回报后才扣除积分</span></section>
</div>'''
admin('A-Dispatch.dc.html', '管理员 · 任务调度', 'A-06 任务调度与启动', '任务调度', inner, 1000)

# A-Printers
def pcard(n, s, c, task, prog, ams_html, temp, btns):
    p = f'<div style="display:flex;flex-direction:column;gap:6px"><span class="muted" style="font-size:14px;font-weight:700">{task}</span>{prog}</div>' if task else ''
    return (f'<section class="card" style="padding:18px;display:flex;flex-direction:column;gap:14px"><div style="display:flex;justify-content:space-between;align-items:center">'
            f'<div style="display:flex;align-items:center;gap:10px"><span style="width:48px;height:48px;border-radius:14px;background:#E0F2FD;color:#0B66A0;display:flex;align-items:center;justify-content:center">{ic("printer", 28)}</span>'
            f'<div><b style="font-size:18px">{n}</b><div class="lbl">Bambu Lab P2S · 192.168.1.{40 + int(n[-1])}</div></div></div><span class="pill {c}">{s}</span></div>'
            f'{p}<div style="display:flex;justify-content:space-between;align-items:center">{ams_html}<span style="display:flex;align-items:center;gap:4px" class="muted">{ic("thermo", 18)}<span style="font-size:13px;font-weight:700">{temp}</span></span></div>'
            f'<div style="display:flex;gap:10px;flex-wrap:wrap">{btns}</div></section>')
a1 = ams([('#D23B32', 'PLA', False), ('#2A2A2A', 'PLA', False), ('#F4EEDF', 'PLA', False), ('#4E8A5E', 'PETG', False)])
cards = (pcard('P2S-01', '空闲', 'p-bam', '', '', a1, '26° / 25°', f'<button class="btn btn-w btn-sm">{ic("pencil", 18)}编辑</button><button class="btn btn-w btn-sm">{ic("wrench", 18)}设为维护</button>') +
         pcard('P2S-02', '打印中', 'p-skyx', '刘欣然 · 竹节镇纸 · 第 86/134 层 · 剩余 18 分钟', '<div class="bar sky"><i style="width:64%"></i></div>', a1, '220° / 55°',
               f'<button class="btn btn-w btn-sm">{ic("pause", 18)}暂停</button><button class="btn btn-wr btn-sm">{ic("stop", 18)}停止</button>') +
         pcard('P2S-03', '待清台', 'p-amber', '上一单「莲花笔舔」已完成，取下成品并清理平台后才能分配', '', a1, '31° / 40°', f'<button class="btn btn-g btn-sm">{ic("check", 18, sw=3)}已清台</button>') +
         pcard('P2S-04', '维护中', 'p-gray', '更换喷嘴 · 张敏 设置于 11月12日', '', a1, '离线', f'<button class="btn btn-b btn-sm">恢复可用</button>'))
inner = head('打印机', '局域网直连 · LAN Only + 开发者模式',
             f'<button class="btn btn-g btn-sm">{ic("plus", 20, sw=3)}添加打印机</button>') + f'''
<div class="card" style="padding:14px 18px;display:flex;gap:18px;align-items:center;flex-wrap:wrap"><span class="pill p-bam">{ic('wifi', 14, sw=2.8)}门店网关在线</span>
 <span class="muted" style="font-weight:700;font-size:14px">网关 GW-前台 · v1.0.3 · 延迟 42 ms · 最近心跳 2 秒前</span><button class="btn btn-w btn-sm" style="margin-left:auto">测试全部连接</button></div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(460px,100%),1fr));gap:18px">{cards}</div>'''
admin('A-Printers.dc.html', '管理员 · 打印机管理', 'A-07 打印机管理', '打印机', inner, 960, row=3)

# A-Exceptions
ex = [('TY-261112-0007', '李想', '单字圆章「福」', '问题反馈：字形错误', True), ('TY-261111-0021', '黎安', '祥云书签', 'HMS 0300-1A00 · 第 40 层', False),
      ('TY-261111-0019', '卢晓', '山形笔架', '启动超时（120 秒无回报）', False)]
exh = ''.join(f'<tr style="{"background:#FDF1EF" if on else ""}"><td>{no}</td><td>{n}</td><td>{it}</td><td><span style="color:#B42A22">{r}</span></td><td>{st("exc")}</td></tr>' for no, n, it, r, on in ex)
opts = [('重新打印（免积分）', '生成关联的新任务，直接排队', True, 'printer'), ('退回积分', '已扣 70 积分将退回林小悦… 李想账户，只能退一次', False, 'coins'), ('关闭任务', '不退积分，必须填写理由', False, 'x')]
opts[1] = ('退回积分', '已扣的 70 积分退回李想账户，每单只能退一次', False, 'coins')
oh = ''.join(f'<button class="choice{" on" if on else ""}" style="width:100%;align-items:flex-start;padding:14px">{ic(i, 24)}<span style="display:flex;flex-direction:column;gap:2px"><span>{t}</span><span class="muted" style="font-size:13px;font-weight:700">{d}</span></span></button>' for t, d, on, i in opts)
inner = head('异常任务', '共 3 个待处理 · 处理结果会通知学生和提交老师') + f'''
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(460px,100%),1fr));gap:20px;align-items:start">
 <section class="card" style="overflow-x:auto"><table class="tbl"><thead><tr><th>任务号</th><th>学生</th><th>物品</th><th>原因</th><th>状态</th></tr></thead><tbody>{exh}</tbody></table></section>
 <section class="card" style="padding:20px;display:flex;flex-direction:column;gap:14px">
  <div style="display:flex;gap:14px;align-items:center"><div class="paper" style="border-radius:12px;padding:6px">{seal('福', 60, 'bai', 'circle')}</div>
   <div style="display:flex;flex-direction:column;gap:4px"><b style="font-size:18px">李想 · 单字圆章「福」</b><span class="muted" style="font-size:14px;font-weight:700">TY-261112-0007 · 已完成 · 70 积分已扣除</span></div></div>
  <div style="padding:12px 14px;border-radius:14px;background:#F8F6F2;display:flex;flex-direction:column;gap:4px"><b style="font-size:14px">王老师的反馈 · 字形错误</b>
   <span style="font-size:14px;font-weight:700;line-height:1.5">白文笔画太细，盖出来“福”字右半边断开了，学生希望加粗后重打。</span></div>
  {sel('失败原因', '设计问题：白文笔画过细')}
  <span class="lbl">处理方式</span>{oh}
  <div class="field"><label for="rn">备注</label><input id="rn" class="input" value="已把字号调大到 0.70 后重打"></div>
  <button class="btn btn-g">确认处理</button></section>
</div>'''
admin('A-Exceptions.dc.html', '管理员 · 异常任务', 'A-08 异常处理', '异常任务', inner, 1000, row=3)

# A-Pickup
code = ''.join(f'<span class="codebox" style="width:56px;height:68px;font-size:34px">{c}</span>' for c in '483196')
today = [('林小悦', '山高水长 · 方章 + 把手', '483196'), ('刘欣然', '竹节镇纸 ×2', '220518'), ('卢晓', '莲花笔舔', '907344'), ('黎安', '祥云书签', '615082')]
tdh = ''.join(f'<tr><td style="display:flex;align-items:center;gap:10px;height:56px">{av(n, i, 32)}{n}</td><td>{it}</td><td style="font-variant-numeric:tabular-nums">{c}</td></tr>' for i, (n, it, c) in enumerate(today))
inner = head('取件核销', '输入或扫描学生出示的取件码') + f'''
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(460px,100%),1fr));gap:20px;align-items:start">
 <section style="display:flex;flex-direction:column;gap:18px">
  <div class="card" style="padding:22px;display:flex;flex-direction:column;gap:16px;align-items:flex-start"><span class="lbl">取件码</span>
   <div style="display:flex;gap:10px;flex-wrap:wrap" aria-label="取件码 483196">{code}</div>
   <button class="btn btn-b btn-sm">{ic('scan', 20)}用摄像头扫码</button></div>
  <div class="card" style="padding:22px;display:flex;flex-direction:column;gap:16px;border-color:#BFE6B2;background:#F6FCF3">
   <div style="display:flex;align-items:center;gap:8px;color:#2B6E1C;font-weight:900">{ic('check', 22, sw=3)}找到 1 个待取件任务，请核对</div>
   <div style="display:flex;gap:16px;align-items:center">{av('林', 0, 64)}<div style="display:flex;flex-direction:column;gap:4px"><b style="font-size:22px">林小悦</b><span class="muted" style="font-weight:700">S2026001 · 周六篆刻班</span></div></div>
   <div style="display:flex;gap:16px;align-items:center;padding:14px;border-radius:14px;background:#fff;border:2px solid #E6E3DE">
    <div class="paper" style="border-radius:12px;padding:6px">{seal('山高水长', 72)}</div>
    <div style="display:flex;flex-direction:column;gap:4px;font-weight:700"><b style="font-size:17px">山高水长 · 圆角方章 32 mm</b><span class="muted">+ 圆柱把手 · PLA 朱红 · ×1</span><span class="muted">TY-261113-0012 · 完成于 11:12</span></div></div>
   <div style="display:flex;gap:12px;flex-wrap:wrap"><button class="btn btn-g" style="flex:1">确认交付</button><button class="btn btn-w" style="flex:1">不是这个</button></div></div></section>
 <section class="card" style="overflow-x:auto"><div style="padding:16px 16px 4px"><h2 class="sec">今日待取件 · 4</h2></div>
  <table class="tbl"><thead><tr><th>学生</th><th>物品</th><th>取件码</th></tr></thead><tbody>{tdh}</tbody></table></section>
</div>'''
admin('A-Pickup.dc.html', '管理员 · 取件核销', 'A-09 取件核销', '取件核销', inner, 900, row=4)

# A-Pricing
def rulecard(t, rows):
    rh = ''.join(f'<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;min-height:52px;border-bottom:2px solid #F1EEE9"><span style="font-weight:800">{a}</span>'
                 f'<span style="display:flex;align-items:center;gap:8px"><span class="input" style="width:96px;height:44px;display:flex;align-items:center;justify-content:flex-end;{"border-color:#7CC4EE;background:#fff" if hl else ""}">{b}</span><span class="muted" style="font-size:13px;font-weight:700;width:52px">{u}</span></span></div>' for a, b, u, hl in rows)
    return f'<section class="card" style="padding:18px;display:flex;flex-direction:column;gap:4px"><h2 class="sec" style="margin-bottom:6px">{t}</h2>{rh}</section>'
rc = (rulecard('基础与材料', [('基础积分', '20', '/ 单', False), ('PLA 单价', '2.5', '/ 克', True), ('PETG 单价', '3', '/ 克', False)]) +
      rulecard('快接把手', [('圆柱把手', '30', '/ 个', False), ('方柱把手', '30', '/ 个', False), ('蘑菇把手', '40', '/ 个', False)]) +
      rulecard('印章尺寸附加', [('边长 ≤ 30 mm', '0', '', False), ('31–45 mm', '20', '', False), ('46–60 mm', '40', '', False)]))
imp = [('山形笔架', '约 21 克', 62, 73), ('竹节镇纸', '约 38 克', 96, 115), ('莲花笔舔', '约 14 克', 48, 55), ('祥云书签', '约 6 克', 32, 35), ('定制方章 32 mm', '约 9 克', 58, 63)]
ih = ''.join(f'<tr><td>{n}</td><td class="muted">{g}</td><td>{a}</td><td><b>{b}</b></td><td><span class="pill p-amber">+{b - a}</span></td></tr>' for n, g, a, b in imp)
inner = head('价格与积分规则', '当前生效 v3 · 保存后只影响之后新建的任务',
             '<button class="btn btn-w btn-sm">放弃修改</button><button class="btn btn-g btn-sm">保存为 v4</button>') + f'''
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:18px">{rc}</div>
<section class="card" style="overflow-x:auto"><div style="padding:16px 16px 4px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><h2 class="sec">影响预览</h2><span class="muted" style="font-size:14px;font-weight:700">PLA 单价 2 → 2.5 积分/克 · 抽样 5 件</span></div>
 <table class="tbl"><thead><tr><th>物品</th><th>克重</th><th>原积分</th><th>新积分</th><th>变化</th></tr></thead><tbody>{ih}</tbody></table></section>
<div style="display:flex;gap:10px;align-items:center;padding:12px 16px;border-radius:14px;background:#E0F2FD;color:#0B66A0;font-weight:800;font-size:14px">{ic('clock', 20)}已经提交的 14 个任务按原价格快照结算，不受本次修改影响</div>'''
admin('A-Pricing.dc.html', '管理员 · 价格与积分规则', 'A-04 价格规则', '价格规则', inner, 900, row=4)

# A-Models upload
inner = head('上传模型', '模型管理 / 新模型', '<button class="btn btn-w btn-sm">保存草稿</button><button class="btn btn-g btn-sm">上架</button>') + f'''
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(460px,100%),1fr));gap:20px;align-items:start">
 <section style="display:flex;flex-direction:column;gap:16px">
  <div class="card" style="padding:18px;display:flex;gap:14px;align-items:center;border-style:dashed">
   <span style="width:56px;height:56px;border-radius:16px;background:#F1E8FD;color:#6B3FB0;display:flex;align-items:center;justify-content:center">{ic('cube', 30)}</span>
   <div style="flex:1;display:flex;flex-direction:column;gap:2px"><b>lotus-brush-rest.3mf</b><span class="muted" style="font-size:13px;font-weight:700">2.4 MB · 已上传</span></div><button class="btn btn-w btn-sm">{ic('upload', 18)}替换</button></div>
  <div class="card" style="padding:18px;display:flex;flex-direction:column;gap:12px;background:#F6FCF3;border-color:#BFE6B2">
   <div style="display:flex;align-items:center;gap:8px;color:#2B6E1C;font-weight:900">{ic('check', 22, sw=3)}网关校验通过 · 试切片完成</div>
   <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;font-weight:800">
    <div><div class="lbl">尺寸</div>70 × 70 × 12 mm</div><div><div class="lbl">克重（PLA）</div>约 14 克</div>
    <div><div class="lbl">打印时长</div>38 分钟</div><div><div class="lbl">单盘最多</div>6 件</div></div></div>
  <div style="display:flex;flex-direction:column;gap:8px"><span class="lbl">封面（最多 4 张）</span>
   <div style="display:flex;gap:12px"><div style="width:112px;border-radius:14px;overflow:hidden;border:2px solid #E6E3DE">{obj('lotus', 100, '#F1E8FD', '#8E5BD6')}</div>
    <div style="width:112px;border-radius:14px;overflow:hidden;border:2px solid #E6E3DE">{obj('lotus', 100, '#FDE3E1', '#D23B32')}</div>
    <button class="iconbtn" aria-label="添加封面" style="width:112px;height:104px;border-radius:14px;border:2px dashed #CFCAC2">{ic('plus', 28)}</button></div></div></section>
 <section class="card" style="padding:20px;display:flex;flex-direction:column;gap:16px">
  <div class="field"><label for="mn">名称</label><input id="mn" class="input" value="莲花笔舔"></div>
  <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">{sel('分类', '文房配件')}{sel('可选材料', 'PLA、PETG')}</div>
  <div class="field"><label for="md">简介</label><textarea id="md" class="input" style="height:88px;padding:12px 16px;line-height:1.5;resize:none">莲瓣造型笔舔，适合练字时理顺笔锋。</textarea></div>
  <div style="display:flex;flex-direction:column;gap:8px"><span class="lbl">积分</span>
   <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px"><button class="choice on">{ic('check', 20, sw=3)}按规则：48</button><button class="choice">自定义积分</button></div></div>
  <div class="field"><label for="ml">来源与授权</label><input id="ml" class="input" value="本店原创设计，可商用"></div></section>
</div>'''
admin('A-Models.dc.html', '管理员 · 上传模型', 'A-03 上传模型', '模型管理', inner, 900, row=4)

# A-Accounts
acc = [('林小悦', 'S2026001', '学生', 'p-sky', '周六篆刻班', '正常', '今天 10:02'), ('李想', 'S2026004', '学生', 'p-sky', '周六篆刻班', '正常', '今天 09:12'),
       ('王丽', 'T001', '老师', 'p-wis', '周六篆刻班、少儿启蒙班', '正常', '今天 08:55'), ('陈默', 'T002', '老师', 'p-wis', '周日楷书班', '正常', '昨天 19:20'),
       ('张敏', 'A001', '管理员', 'p-red', '—', '正常', '刚刚'), ('周子涵', 'S2026015', '学生', 'p-sky', '周日楷书班', '已停用', '10月02日')]
ah = ''.join(f'<tr><td style="display:flex;align-items:center;gap:10px;height:56px">{av(n, i, 32)}{n}</td><td>{a}</td><td><span class="pill {c}">{r}</span></td><td>{cl}</td>'
             f'<td>{"<span class=\"pill p-bam\">正常</span>" if s == "正常" else "<span class=\"pill p-gray\">已停用</span>"}</td><td class="muted">{t}</td>'
             f'<td><span style="display:flex;gap:6px"><button class="btn btn-w btn-sm" style="min-height:40px">重置密码</button><button class="btn btn-w btn-sm" style="min-height:40px">编辑</button></span></td></tr>' for i, (n, a, r, c, cl, s, t) in enumerate(acc))
inner = head('账号管理', '学生 30 · 老师 3 · 管理员 2', f'<button class="btn btn-w btn-sm">{ic("upload", 18)}批量导入 CSV</button><button class="btn btn-g btn-sm">{ic("plus", 20, sw=3)}新建账号</button>') + f'''
<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><div style="position:relative;flex:1;min-width:260px"><label for="aq" style="position:absolute;left:-9999px">搜索账号</label><input id="aq" class="input" placeholder="搜索姓名或账号" style="padding-left:46px;background:#fff"><span style="position:absolute;left:14px;top:14px;color:#6E6E6E">{ic('search', 24)}</span></div>
 <span class="chip on">全部</span><span class="chip">学生</span><span class="chip">老师</span><span class="chip">管理员</span><span class="chip">已停用</span></div>
<section class="card" style="overflow-x:auto"><table class="tbl"><thead><tr><th>姓名</th><th>账号</th><th>角色</th><th>班级</th><th>状态</th><th>最近登录</th><th>操作</th></tr></thead><tbody>{ah}</tbody></table></section>
<div style="display:flex;gap:10px;align-items:center;padding:12px 16px;border-radius:14px;background:#FFF0D5;color:#9A5200;font-weight:800;font-size:14px">{ic('alert', 20)}修改角色或停用后，该用户所有登录会立即失效；系统至少保留一名管理员</div>'''
admin('A-Accounts.dc.html', '管理员 · 账号管理', 'A-02 账号管理', '账号管理', inner, 900, row=4)

# ================= Motion prototypes (interactive) =================
def fill(tpl, **kw):
    for k, v in kw.items():
        tpl = tpl.replace('@@' + k + '@@', v)
    assert '@@' not in tpl, tpl[tpl.index('@@'):tpl.index('@@') + 40]
    return tpl

JS_BASE = r'''
  later(fn, ms) { const id = setTimeout(fn, ms); (this._t || (this._t = [])).push(id); return id; }
  componentWillUnmount() { (this._t || []).forEach(clearTimeout); if (this._iv) clearInterval(this._iv); }
  replay(key, ms) {
    this.setState({ [key]: false });
    this.later(() => this.setState({ [key]: true }), 30);
    if (ms) this.later(() => this.setState({ [key]: false }), ms);
  }
  tween(from, to, ms, onStep, onDone) {
    if (this._iv) clearInterval(this._iv);
    const t0 = Date.now();
    this._iv = setInterval(() => {
      const p = Math.min(1, (Date.now() - t0) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      onStep(from.map((f, i) => Math.round(f + (to[i] - f) * e)));
      if (p >= 1) { clearInterval(this._iv); this._iv = null; if (onDone) onDone(); }
    }, 30);
  }
  confetti() {
    if (!this._conf) {
      let s = 11; const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
      const cs = ['#3E9F2B', '#1A8FD6', '#D23B32', '#F5B90F', '#8E5BD6', '#F29A1F'];
      this._conf = Array.from({ length: 56 }, (_, i) => ({
        style: 'left:' + (r() * 100).toFixed(1) + '%;background:' + cs[i % 6] + ';--dx:' + ((r() - .5) * 180).toFixed(0) + 'px;--r:' +
          (r() * 720 - 360).toFixed(0) + 'deg;animation-delay:' + (r() * .45).toFixed(2) + 's;width:' + (6 + r() * 6).toFixed(0) + 'px;height:' + (10 + r() * 8).toFixed(0) + 'px'
      }));
    }
    return this._conf;
  }
  coins(x, y, tx, ty) {
    return Array.from({ length: 8 }, (_, i) => ({
      style: 'left:' + (x + (i % 3 - 1) * 14) + 'px;top:' + (y - (i % 2) * 10) + 'px;--tx:' + (tx - (i % 3 - 1) * 14) + 'px;--ty:' + (ty + (i % 2) * 10) + 'px;animation-delay:' + (i * .05).toFixed(2) + 's'
    }));
  }
'''
COIN_SVG = coin(26)
CONF = '<div style="position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:6" aria-hidden="true"><sc-for list="{{conf}}" as="c" hint-placeholder-count="0"><span class="cf" style="{{c.style}}"></span></sc-for></div>'
FLY = '<sc-for list="{{fly}}" as="f" hint-placeholder-count="0"><span class="flycoin" style="{{f.style}}" aria-hidden="true">' + COIN_SVG + '</span></sc-for>'

motion_boards = []
def mboard(fname, title, label, w, h, body, js):
    board(fname, title, w, h, body, js=js)
    motion_boards.append((fname, label, w, h, 5, False))

# ---- M-Login: error shake + feedback sheet ----
body = fill('''
<main style="flex:1;display:flex;flex-direction:column;align-items:center;padding:56px 26px 26px;gap:22px;background:#fff">
 <div class="{{mascotCls}}" style="display:flex">@@M@@</div>
 <h1 style="font-size:28px;font-weight:900;text-align:center">欢迎回到太悦印坊</h1>
 <div class="{{formCls}}" style="display:flex;flex-direction:column;gap:14px;width:100%;margin-top:8px">
  <div class="field"><label for="acc2">账号（学号）</label><input id="acc2" class="input" value="S2026001"></div>
  <div class="field"><label for="pwd2">密码</label><input id="pwd2" class="{{pwdCls}}" type="password" value="password1"></div>
  <button type="button" class="btn btn-g" style="margin-top:10px" onClick="{{tryBad}}">登录</button>
  <button type="button" class="btn btn-w" onClick="{{tryOk}}">用正确密码再试</button>
 </div>
 <p class="muted" style="font-size:14px;font-weight:700;text-align:center;margin-top:auto">原型：先点「登录」看错误反馈，再点「用正确密码再试」</p>
</main>
<sc-if value="{{isBad}}" hint-placeholder-val="{{false}}"><div class="fb fb-bad a-sheet" role="alert">
 <div style="display:flex;gap:12px;align-items:center"><span class="fb-ic a-icon">@@X@@</span><div><b style="font-size:21px;font-weight:900">账号或密码不对</b><div style="font-weight:800;font-size:15px">还可以再试 {{left}} 次，连续输错 5 次会锁定 15 分钟</div></div></div>
 <button class="btn btn-r" style="width:100%" onClick="{{close}}">知道了</button></div></sc-if>
<sc-if value="{{isOk}}" hint-placeholder-val="{{false}}"><div class="fb fb-ok a-sheet" role="status">
 <div style="display:flex;gap:12px;align-items:center"><span class="fb-ic a-icon">@@C@@</span><div><b style="font-size:21px;font-weight:900">欢迎回来，林小悦！</b><div style="font-weight:800;font-size:15px">你有 260 积分可以用</div></div></div>
 <button class="btn btn-g" style="width:100%" onClick="{{close}}">进入首页</button></div></sc-if>
''', M=mascot(132, 'open', 'wave'), X=ic('x', 26, '#D23B32', 3.4), C=ic('check', 26, '#3E9F2B', 3.4))
js = 'class Component extends DCLogic {\n  state = { phase: "idle", tries: 0, sh: false, hop: false };\n' + JS_BASE + r'''
  renderVals() {
    const s = this.state;
    return {
      isBad: s.phase === 'bad', isOk: s.phase === 'ok', left: Math.max(0, 5 - s.tries),
      formCls: s.sh ? 'a-shake' : '', mascotCls: s.hop ? 'a-hop' : '',
      pwdCls: s.phase === 'bad' ? 'input bad' : 'input',
      tryBad: () => { this.setState({ phase: 'bad', tries: Math.min(5, s.tries + 1) }); this.replay('sh', 500); },
      tryOk: () => { this.setState({ phase: 'ok', tries: 0 }); this.replay('hop', 1300); },
      close: () => this.setState({ phase: 'idle' })
    };
  }
}'''
mboard('M-Login.dc.html', '动效 · 登录错误反馈', '动效 · 登录对错反馈', 390, 844, body, js)

# ---- M-Points: teacher grant with coin fly + count-up + sheet ----
body = fill('''
<header class="topbar"><button class="iconbtn" aria-label="返回">@@BACK@@</button><h1 style="font-size:19px;font-weight:900">登分</h1>
 <span class="pill p-gold {{quotaCls}}" style="height:34px;font-size:15px">@@COIN@@今日 {{quota}}</span></header>
<main style="flex:1;overflow:hidden;padding:18px;display:flex;flex-direction:column;gap:14px">
 <div class="card" style="padding:12px 14px;display:flex;align-items:center;gap:12px">@@AV@@<b style="flex:1;font-size:15px">林小悦、李想、刘欣然</b></div>
 <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">
  <button class="{{addCls}}" onClick="{{setAdd}}">@@PLUS@@加分</button><button class="{{dedCls}}" onClick="{{setDed}}">@@MINUS@@扣分</button></div>
 <div class="{{numCls}}" style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 0"><span class="lbl">每人</span><b style="font-size:56px;font-weight:900;line-height:1;{{numStyle}}">{{sign}}{{amt}}</b></div>
 <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px">
  <sc-for list="{{amts}}" as="a" hint-placeholder-count="4"><button class="{{a.cls}}" style="justify-content:center" onClick="{{a.pick}}">{{a.v}}</button></sc-for></div>
 <div style="display:flex;gap:8px;flex-wrap:wrap"><span class="chip">课堂表现好</span><span class="chip on">书写进步</span><span class="chip">作业完成</span></div>
 <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;border-radius:14px;background:#F8F6F2;font-weight:800">
  <span>3 位学生各 {{sign}}{{amt}}</span><span>共 {{total}}</span></div>
 <p class="muted" style="font-size:13px;font-weight:700">原型：点「确认登分」看金币飞入；切到「扣分」选 100 看错误反馈</p>
</main>
<div style="padding:14px 18px 22px;border-top:2px solid #E6E3DE;flex:none"><button class="btn btn-g" style="width:100%" onClick="{{confirm}}">{{btnText}}</button></div>
@@FLY@@
<sc-if value="{{isOk}}" hint-placeholder-val="{{false}}"><div class="fb fb-ok a-sheet" role="status">
 <div style="display:flex;gap:12px;align-items:center"><span class="fb-ic a-icon">@@C@@</span><div><b style="font-size:22px;font-weight:900">{{okTitle}}</b><div style="font-weight:800;font-size:15px">3 位学生各 {{sign}}{{amt}} 积分</div></div></div>
 <div style="display:flex;flex-direction:column;gap:6px;background:rgba(255,255,255,.6);border-radius:14px;padding:10px 14px">
  <sc-for list="{{rows}}" as="r" hint-placeholder-count="3"><div style="display:flex;justify-content:space-between;font-weight:800"><span>{{r.n}}</span><span style="font-variant-numeric:tabular-nums">{{r.b}}</span></div></sc-for></div>
 <button class="btn btn-g" style="width:100%" onClick="{{reset}}">继续</button></div></sc-if>
<sc-if value="{{isBad}}" hint-placeholder-val="{{false}}"><div class="fb fb-bad a-sheet" role="alert">
 <div style="display:flex;gap:12px;align-items:center"><span class="fb-ic a-icon">@@X@@</span><div><b style="font-size:22px;font-weight:900">扣不了这么多</b><div style="font-weight:800;font-size:15px">李想可用积分只有 {{lixiang}}，积分不能扣成负数</div></div></div>
 <button class="btn btn-r" style="width:100%" onClick="{{reset}}">知道了</button></div></sc-if>
''', BACK=ic('back', 26), COIN=coin(18), AV=av('林', 0, 34) + av('李', 1, 34) + av('刘', 2, 34), PLUS=ic('plus', 22, sw=3), MINUS=ic('minus', 22, sw=3),
     FLY=FLY, C=ic('check', 26, '#3E9F2B', 3.4), X=ic('x', 26, '#D23B32', 3.4))
js = 'class Component extends DCLogic {\n  state = { mode: "add", amt: 20, phase: "edit", quota: 380, bal: [260, 75, 410], flyOn: false, qb: false, nb: false };\n' + JS_BASE + r'''
  renderVals() {
    const s = this.state, add = s.mode === 'add', names = ['林小悦', '李想', '刘欣然'];
    const confirm = () => {
      if (s.phase !== 'edit') return;
      if (!add && s.amt > s.bal[1]) { this.setState({ phase: 'bad' }); this.replay('nb', 400); return; }
      this.setState({ phase: 'sending' });
      this.later(() => {
        const d = add ? s.amt : -s.amt, from = [s.quota].concat(s.bal), to = [s.quota + (add ? 3 * s.amt : 0)].concat(s.bal.map(b => b + d));
        this.setState({ phase: 'ok', from: s.bal.slice() });
        if (add) this.replay('flyOn', 1100);
        this.later(() => this.tween(from, to, 800, v => this.setState({ quota: v[0], bal: v.slice(1) }), () => this.replay('qb', 400)), add ? 650 : 200);
      }, 420);
    };
    return {
      quota: s.quota, quotaCls: s.qb ? 'a-bump' : '', amt: s.amt, sign: add ? '+' : '−', total: (add ? '+' : '−') + 3 * s.amt,
      numStyle: add ? 'color:#2B6E1C' : 'color:#B42A22', numCls: s.nb ? 'a-shake' : '',
      addCls: add ? 'btn btn-g' : 'btn btn-w', dedCls: add ? 'btn btn-wr' : 'btn btn-r',
      setAdd: () => this.setState({ mode: 'add' }), setDed: () => this.setState({ mode: 'deduct' }),
      amts: [5, 10, 20, 100].map(v => ({ v, cls: v === s.amt ? 'chip on' : 'chip', pick: () => this.setState({ amt: v }) })),
      btnText: s.phase === 'sending' ? '正在提交…' : '确认登分',
      fly: s.flyOn ? this.coins(183, 760, 120, -730) : [],
      isOk: s.phase === 'ok', isBad: s.phase === 'bad', okTitle: add ? '太棒了！积分已到账' : '已扣分',
      rows: names.map((n, i) => ({ n, b: (s.from ? s.from[i] : s.bal[i]) + ' → ' + s.bal[i] })),
      lixiang: s.bal[1], confirm, reset: () => this.setState({ phase: 'edit', from: null })
    };
  }
}'''
mboard('M-Points.dc.html', '动效 · 登分到账', '动效 · 登分金币飞入', 390, 844, body, js)

# ---- M-Submit: submit -> loading hop -> celebration ----
body = fill('''
<sc-if value="{{isConfirm}}" hint-placeholder-val="{{true}}"><div style="display:flex;flex-direction:column;flex:1">
 <header class="topbar"><button class="iconbtn" aria-label="关闭">@@XX@@</button><h1 style="font-size:19px;font-weight:900">确认打印</h1><span class="coin">@@COIN@@{{bal}}</span></header>
 <main style="flex:1;padding:18px;display:flex;flex-direction:column;gap:14px">
  <div class="card" style="padding:14px;display:flex;gap:14px;align-items:center"><div class="paper" style="border-radius:12px;padding:8px">@@SEAL@@</div>
   <div style="display:flex;flex-direction:column;gap:4px"><b style="font-size:17px">山高水长</b><span class="muted" style="font-size:14px;font-weight:700">圆角方章 32 mm · PLA 朱红 · 圆柱把手</span></div></div>
  <div class="card" style="padding:14px 16px;display:flex;justify-content:space-between;font-size:17px"><b>合计</b><span class="coin">@@COIN@@88</span></div>
  <p class="muted" style="font-size:13px;font-weight:700">原型：点「提交打印」看加载与庆祝</p></main>
 <div style="padding:14px 18px 22px;border-top:2px solid #E6E3DE"><button class="btn btn-g" style="width:100%" onClick="{{submit}}">提交打印 · 88</button></div></div></sc-if>
<sc-if value="{{isLoading}}" hint-placeholder-val="{{false}}"><div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px">
 <div class="a-hopl" style="display:flex">@@M@@</div><b style="font-size:20px;font-weight:900">正在帮你排队…</b></div></sc-if>
<sc-if value="{{isDone}}" hint-placeholder-val="{{false}}"><div style="flex:1;display:flex;flex-direction:column;align-items:center;padding:70px 22px 22px;gap:16px;position:relative">
 @@CONF@@
 <div class="a-hop" style="display:flex">@@M2@@</div>
 <h1 class="a-fade" style="font-size:30px;font-weight:900;color:#2B6E1C">提交成功！</h1>
 <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;width:100%">
  <div class="card a-fade" style="padding:12px;display:flex;flex-direction:column;align-items:center;gap:4px;animation-delay:.15s;border-color:#B5DDF6"><span class="lbl" style="color:#0B66A0">排队</span><b style="font-size:24px;font-weight:900">第 3 位</b></div>
  <div class="card a-fade" style="padding:12px;display:flex;flex-direction:column;align-items:center;gap:4px;animation-delay:.3s;border-color:#D9C4F7"><span class="lbl" style="color:#6B3FB0">预计完成</span><b style="font-size:24px;font-weight:900">16:40</b></div>
  <div class="card a-fade {{balCls}}" style="padding:12px;display:flex;flex-direction:column;align-items:center;gap:4px;animation-delay:.45s;border-color:#F3D98C"><span class="lbl" style="color:#8A5D00">剩余积分</span><b style="font-size:24px;font-weight:900;font-variant-numeric:tabular-nums">{{bal}}</b></div></div>
 <p class="muted a-fade" style="font-weight:700;animation-delay:.6s">88 积分已冻结，开始打印时才正式扣除</p>
 <button class="btn btn-b a-fade" style="width:100%;margin-top:auto;animation-delay:.7s" onClick="{{reset}}">查看进度</button></div></sc-if>
''', XX=ic('x', 26), COIN=coin(20), SEAL=seal('山高水长', 64), M=mascot(120), M2=mascot(140, 'open'), CONF=CONF)
js = 'class Component extends DCLogic {\n  state = { phase: "confirm", bal: 260, bb: false };\n' + JS_BASE + r'''
  renderVals() {
    const s = this.state;
    return {
      isConfirm: s.phase === 'confirm', isLoading: s.phase === 'loading', isDone: s.phase === 'done',
      bal: s.bal, balCls: s.bb ? 'a-bump' : '', conf: s.phase === 'done' ? this.confetti() : [],
      submit: () => {
        this.setState({ phase: 'loading' });
        this.later(() => { this.setState({ phase: 'done' }); this.later(() => this.tween([s.bal], [s.bal - 88], 800, v => this.setState({ bal: v[0] }), () => this.replay('bb', 400)), 700); }, 1300);
      },
      reset: () => this.setState({ phase: 'confirm', bal: 260 })
    };
  }
}'''
mboard('M-Submit.dc.html', '动效 · 提交成功庆祝', '动效 · 提交→排队→庆祝', 390, 844, body, js)

# ---- M-Done: progress to 100 -> celebration -> pickup stamp ----
body = fill('''
<sc-if value="{{isPrinting}}" hint-placeholder-val="{{true}}"><div style="display:flex;flex-direction:column;flex:1">
 <header class="topbar"><button class="iconbtn" aria-label="返回">@@BACK@@</button><h1 style="font-size:19px;font-weight:900">TY-261113-0012</h1><div style="width:44px"></div></header>
 <main style="flex:1;padding:18px;display:flex;flex-direction:column;gap:16px">
  <div style="border-radius:20px;background:#1A8FD6;box-shadow:0 4px 0 #136FA8;padding:18px;color:#fff;display:flex;flex-direction:column;gap:12px">
   <div style="display:flex;align-items:center;gap:10px">@@PR@@<b style="font-size:24px;font-weight:900">打印中</b><span style="margin-left:auto;font-weight:900;font-size:20px;font-variant-numeric:tabular-nums">{{prog}}%</span></div>
   <div class="bar {{barCls}}" style="background:rgba(255,255,255,.3)"><i style="width:{{progW}};background:#fff;overflow:hidden"><span class="shinebar"></span></i></div>
   <span style="font-weight:800;font-size:15px">P2S-01 · 实时同步，延迟小于 5 秒</span></div>
  <p class="muted" style="font-size:13px;font-weight:700">原型：快进到 100%，看完成庆祝与取件盖章</p></main>
 <div style="padding:14px 18px 22px;border-top:2px solid #E6E3DE"><button class="btn btn-b" style="width:100%" onClick="{{ff}}">快进到完成</button></div></div></sc-if>
<sc-if value="{{isDone}}" hint-placeholder-val="{{false}}"><div style="flex:1;display:flex;flex-direction:column;align-items:center;padding:40px 22px 22px;gap:14px;position:relative">
 @@CONF@@
 <div class="a-hop" style="display:flex">@@MB@@</div>
 <h1 class="a-fade" style="font-size:28px;font-weight:900;color:#2B6E1C">可以取件啦！</h1>
 <div class="card {{cardCls}}" style="padding:18px;display:flex;flex-direction:column;align-items:center;gap:12px;width:100%;position:relative">
  <span class="lbl">取件码</span>
  <div style="display:flex;gap:8px"><sc-for list="{{digits}}" as="d" hint-placeholder-count="6"><span class="codebox a-icon" style="animation-delay:{{d.delay}}">{{d.v}}</span></sc-for></div>
  <span class="muted" style="font-weight:700;font-size:14px">前台取件柜 · 09:00–20:00</span>
  <sc-if value="{{isPicked}}" hint-placeholder-val="{{false}}"><div class="a-stamp" style="position:absolute;right:18px;top:14px;border:5px solid #D23B32;border-radius:12px;padding:6px 14px;color:#D23B32;display:flex;flex-direction:column;align-items:center;background:rgba(255,255,255,.85)">
   <b style="font-family:STKaiti,KaiTi,serif;font-size:34px;line-height:1.1">已领取</b><span style="font-size:12px;font-weight:800">11-13 14:20 · 王老师</span></div></sc-if></div>
 <button class="btn {{btnCls}}" style="width:100%;margin-top:auto" onClick="{{act}}">{{actText}}</button></div></sc-if>
''', BACK=ic('back', 26), PR=ic('printer', 30), CONF=CONF, MB=mascot(110, 'open', 'box'))
js = 'class Component extends DCLogic {\n  state = { phase: "printing", prog: 64, bp: false };\n' + JS_BASE + r'''
  renderVals() {
    const s = this.state;
    return {
      isPrinting: s.phase === 'printing', isDone: s.phase !== 'printing', isPicked: s.phase === 'picked',
      prog: s.prog, progW: s.prog + '%', barCls: s.bp ? 'a-barpop' : '',
      conf: s.phase === 'done' ? this.confetti() : [], cardCls: s.phase === 'picked' ? 'a-thud' : '',
      digits: '483196'.split('').map((v, i) => ({ v, delay: (0.35 + i * 0.08).toFixed(2) + 's' })),
      ff: () => { if (s.prog >= 100) return; this.tween([s.prog], [100], 1200, v => this.setState({ prog: v[0] }), () => { this.replay('bp', 400); this.later(() => this.setState({ phase: 'done' }), 600); }); },
      btnCls: s.phase === 'picked' ? 'btn-w' : 'btn-g', actText: s.phase === 'picked' ? '再演示一次' : '老师确认取件',
      act: () => s.phase === 'picked' ? this.setState({ phase: 'printing', prog: 64 }) : this.setState({ phase: 'picked' })
    };
  }
}'''
mboard('M-Done.dc.html', '动效 · 完成与取件', '动效 · 完成庆祝→盖章', 390, 844, body, js)

# ---- Motion kit: spec + playground ----
def tile(title, spec, demo, btn=''):
    return (f'<section class="card" style="padding:18px;display:flex;flex-direction:column;gap:12px;position:relative;overflow:hidden;min-height:330px">'
            f'<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px"><div><h2 class="sec">{title}</h2>'
            f'<p class="muted" style="font-size:13px;font-weight:700;margin-top:4px;line-height:1.5">{spec}</p></div>{btn}</div>'
            f'<div style="flex:1;display:flex;align-items:center;justify-content:center;position:relative">{demo}</div></section>')
def playb(handler, label='播放'):
    return f'<button class="btn btn-b btn-sm" onClick="{{{{{handler}}}}}">{ic("play", 16)}{label}</button>'
tiles = ''.join([
    tile('立体按钮', '按下：下沉 4px、阴影归零，80ms ease-out<br>松开回弹；悬停提亮 6%',
         '<div style="display:flex;flex-direction:column;gap:14px;width:100%"><button class="btn btn-g">按住试试</button><button class="btn btn-w">次要按钮</button><button class="btn btn-d" disabled>不可用</button></div>'),
    tile('选项选中', '缩放 0.94 → 1.05 → 1，240ms 回弹曲线<br>颜色过渡 120ms',
         '<div style="display:flex;flex-direction:column;gap:10px;width:100%"><sc-for list="{{opts}}" as="o" hint-placeholder-count="3"><button class="{{o.cls}}" onClick="{{o.pick}}">{{o.t}}</button></sc-for></div>'),
    tile('进度条', '宽度 600ms 缓出；高光扫过 1.1s<br>到达里程碑时纵向弹跳 320ms',
         '<div style="width:100%;display:flex;flex-direction:column;gap:12px"><div class="bar {{barCls}}" style="height:20px"><i style="width:{{barW}};overflow:hidden"><sc-if value="{{shine}}" hint-placeholder-val="{{false}}"><span class="shinebar"></span></sc-if></i></div><b style="text-align:center;font-size:22px">{{barW}}</b></div>',
         playb('playBar')),
    tile('底部反馈条', '从底部弹出 280ms（带过冲）<br>图标 0 → 1.25 → 1，延迟 120ms',
         '<div style="display:flex;gap:10px"><button class="btn btn-g btn-sm" onClick="{{showOk}}">成功</button><button class="btn btn-r btn-sm" onClick="{{showBad}}">失败</button></div>'
         '<sc-if value="{{sheetOk}}" hint-placeholder-val="{{false}}"><div class="fb fb-ok a-sheet" style="bottom:-18px;left:-18px;right:-18px;padding:14px 18px"><div style="display:flex;gap:10px;align-items:center"><span class="fb-ic a-icon">' + ic('check', 24, '#3E9F2B', 3.4) + '</span><b style="font-size:19px">太棒了！已提交</b></div></div></sc-if>'
         '<sc-if value="{{sheetBad}}" hint-placeholder-val="{{false}}"><div class="fb fb-bad a-sheet" style="bottom:-18px;left:-18px;right:-18px;padding:14px 18px"><div style="display:flex;gap:10px;align-items:center"><span class="fb-ic a-icon">' + ic('x', 24, '#D23B32', 3.4) + '</span><b style="font-size:19px">积分不够，还差 40</b></div></div></sc-if>'),
    tile('金币飞入 + 数字滚动', '8 枚金币错峰 50ms，飞行 750ms<br>落地后数字滚动 800ms，余额弹跳',
         '<div style="position:absolute;right:0;top:0" class="{{coinCls}}"><span class="pill p-gold" style="height:40px;font-size:18px">' + coin(22) + '{{coinVal}}</span></div>'
         '<sc-for list="{{fly}}" as="f" hint-placeholder-count="0"><span class="flycoin" style="{{f.style}}" aria-hidden="true">' + coin(26) + '</span></sc-for>'
         '<span class="lbl" style="position:absolute;left:0;bottom:0">从这里飞出</span>',
         playb('playCoin')),
    tile('错误抖动', '左右抖动 420ms，幅度 10 → 4px<br>输入框转为红色描边',
         '<input aria-label="示例输入" class="input {{shakeCls}}" value="S2026O01" style="{{shakeStyle}}">', playb('playShake')),
    tile('庆祝', '彩带 56 片下落 1.9s；小印挤压-拉伸跳两下<br>（系统「减少动态效果」时关闭）',
         '<div class="{{hopCls}}" style="display:flex">' + mascot(110, 'open') + '</div><div style="position:absolute;inset:-18px;overflow:hidden;pointer-events:none" aria-hidden="true"><sc-for list="{{conf}}" as="c" hint-placeholder-count="0"><span class="cf" style="{{c.style}}"></span></sc-for></div>',
         playb('playParty')),
    tile('盖章', '从 2.6 倍砸下并旋转到 -10°，420ms<br>纸面随之下沉 4px 回弹',
         '<div class="paper {{paperCls}}" style="width:100%;height:150px;border-radius:14px;border:2px solid #E6E3DE;display:flex;align-items:center;justify-content:center;position:relative">'
         '<span class="muted" style="font-weight:800">取件单 TY-261113-0012</span><sc-if value="{{stamp}}" hint-placeholder-val="{{false}}"><div class="a-stamp" style="position:absolute;right:20px;top:20px;border:5px solid #D23B32;border-radius:12px;padding:4px 14px;color:#D23B32"><b style="font-family:STKaiti,KaiTi,serif;font-size:32px">已领取</b></div></sc-if></div>',
         playb('playStamp')),
])
body = f'''<div style="padding:40px 48px;display:flex;flex-direction:column;gap:24px;flex:1;background:#F8F6F2">
 <div style="display:flex;align-items:flex-end;justify-content:space-between"><div><h1 style="font-size:32px;font-weight:900">交互与动效规范</h1>
  <p class="muted" style="font-weight:700;margin-top:6px">每个卡片都可以点击播放；数值即开发验收标准（见 docs/02 §1.4）</p></div>{mascot(64)}</div>
 <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px">{tiles}</div></div>'''
js = 'class Component extends DCLogic {\n  state = { pick: 1, bar: 30, coinVal: 260 };\n' + JS_BASE + r'''
  renderVals() {
    const s = this.state;
    return {
      opts: ['PLA · 朱红', 'PLA · 墨黑', 'PETG · 竹青'].map((t, i) => ({ t, cls: i === s.pick ? 'choice on' : 'choice', pick: () => this.setState({ pick: i }) })),
      barW: s.bar + '%', barCls: s.bp ? 'a-barpop' : '', shine: !!s.sh,
      playBar: () => { const to = s.bar >= 80 ? 30 : 80; this.setState({ bar: to }); this.replay('sh', 1200); this.later(() => this.replay('bp', 400), 600); },
      sheetOk: !!s.ok, sheetBad: !!s.bad,
      showOk: () => { this.setState({ bad: false }); this.replay('ok', 1800); },
      showBad: () => { this.setState({ ok: false }); this.replay('bad', 1800); },
      coinVal: s.coinVal, coinCls: s.cb ? 'a-bump' : '', fly: s.fly ? this.coins(10, 170, 225, -165) : [],
      playCoin: () => { this.replay('fly', 1100); this.later(() => this.tween([s.coinVal], [s.coinVal + 20], 800, v => this.setState({ coinVal: v[0] }), () => this.replay('cb', 400)), 650); },
      shakeCls: s.shk ? 'a-shake' : '', shakeStyle: s.shk ? 'border-color:#F4B9B4;background:#FFF5F4' : '',
      playShake: () => this.replay('shk', 600),
      hopCls: s.party ? 'a-hop' : '', conf: s.party ? this.confetti() : [],
      playParty: () => this.replay('party', 2400),
      stamp: !!s.st, paperCls: s.st ? 'a-thud' : '',
      playStamp: () => this.replay('st')
    };
  }
}'''
board('Motion.dc.html', '交互与动效规范', 1440, 900, body, js=js)
motion_boards.insert(0, ('Motion.dc.html', '交互与动效规范', 1440, 900, 5, False))
boards.extend(motion_boards)

# ---------- canvas.json ----------
rows_y = {0: 0, 1: 820 + 420, 2: 820 + 420 + 844 + 420}
rows_y[3] = rows_y[2] + 844 + 420
row3h = max(b[3] for b in boards if b[4] == 3)
rows_y[4] = rows_y[3] + row3h + 200
rows_y[5] = rows_y[4] + 900 + 420
x_cursor = {r: 0 for r in rows_y}
entries, order = {}, []
for f, label, w, h, row, page in boards:
    e = {'x': x_cursor[row], 'y': rows_y[row], 'w': w, 'h': h, 'title': label}
    if page:
        e['expand'] = 'fill'
    if row == 5:
        e['is_interactive'] = True
    entries[f] = e; order.append(f)
    x_cursor[row] += w + 80
now = datetime.datetime.now(datetime.UTC).strftime('%Y-%m-%dT%H:%M:%SZ')
wid = lambda r: max(x_cursor[r] - 80, 1200)
canvas = {'v': 3, 'createdOnFiles': {'v': 1, 'at': now}, 'title': '太悦印坊 · 页面设计稿 V1.0', 'launch': {'view': 'canvas'}, 'pages': [],
          'boards': entries, 'order': order,
          'notes': {
              'stu': {'x': 0, 'y': rows_y[1] - 300, 'text': '学生端 · 手机', 'kind': 'title1', 'maxW': wid(1)},
              'tea': {'x': 0, 'y': rows_y[2] - 300, 'text': '老师端 · 手机', 'kind': 'title1', 'maxW': wid(2)},
              'adm': {'x': 0, 'y': rows_y[3] - 300, 'text': '管理员后台 · 桌面', 'kind': 'title1', 'maxW': wid(3)},
              'mot': {'x': 0, 'y': rows_y[5] - 300, 'text': '交互与动效 · 可点击播放', 'kind': 'title1', 'maxW': wid(5)},
          },
          'designSystems': []}
with open(os.path.join(PROJ, 'canvas.json'), 'w', encoding='utf-8') as f:
    json.dump(canvas, f, ensure_ascii=False, indent=1)
print('\n'.join(order))
