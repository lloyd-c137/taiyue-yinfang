import { ReactNode, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { COLORS, FRIENDLY_LABEL, FriendlyStatus, SealDesign, ADMIN_STATUS_LABEL, TaskStatus } from '@taiyue/shared';
import { Icon } from './icons';
import { fileUrl } from '../lib/api';
import i18n from '../i18n';

export { Icon };

export function Coin({ s = 22 }: { s?: number }) {
  return (
    <svg style={{ width: s, height: s, flex: 'none' }} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#F5B90F" /><circle cx="12" cy="12" r="10" fill="none" stroke="#C99400" strokeWidth="2" />
      <rect x="8" y="8" width="8" height="8" rx="1.5" fill="none" stroke="#8A5D00" strokeWidth="1.8" /><path d="M12 10v4M10 12h4" stroke="#8A5D00" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** 吉祥物「印印熊」：一整个圆团身体（Duo 式结构），四色扁平。mood=open 张嘴笑；prop=wave 挥手；prop=box 欢呼 */
export function Mascot({ s = 120, mood = 'smile', prop, className }: { s?: number; mood?: 'smile' | 'open'; prop?: 'wave' | 'box'; className?: string }) {
  const M = '#D98A4E', D = '#BF743A', C = '#FCE6C8', K = '#3B2A22', P = '#F59A93', F = '#A9632D';
  const cheer = prop === 'box';
  const arm = (cx: number, cy: number, r: number) => <ellipse cx={cx} cy={cy} rx="13" ry="24" fill={D} transform={`rotate(${r} ${cx} ${cy})`} />;
  return (
    <svg className={`mascot${className ? ` ${className}` : ''}`} style={{ width: s, height: s, flex: 'none' }} viewBox="10 22 180 176" role="img" aria-label="吉祥物印印熊">
      <ellipse cx="100" cy="192" rx="50" ry="6" fill="#000" opacity=".08" />
      <circle cx="54" cy="48" r="21" fill={M} /><circle cx="146" cy="48" r="21" fill={M} />
      <circle cx="54" cy="48" r="10" fill={P} /><circle cx="146" cy="48" r="10" fill={P} />
      <g className="mascot-arm-l">{cheer ? arm(28, 92, -35) : arm(30, 136, 18)}</g>
      <g className={prop ? 'mascot-arm-r wave' : 'mascot-arm-r'}>{prop ? arm(172, 92, 35) : arm(170, 136, -18)}</g>
      <ellipse cx="78" cy="184" rx="16" ry="9" fill={F} /><ellipse cx="122" cy="184" rx="16" ry="9" fill={F} />
      <path d="M100 34 C152 34 172 74 172 118 C172 162 142 184 100 184 C58 184 28 162 28 118 C28 74 48 34 100 34Z" fill={M} />
      <ellipse cx="100" cy="164" rx="34" ry="18" fill={C} />
      <ellipse cx="54" cy="124" rx="10" ry="6" fill={P} opacity=".7" /><ellipse cx="146" cy="124" rx="10" ry="6" fill={P} opacity=".7" />
      {cheer
        ? <><path d="M58 98 Q74 78 90 98" fill="none" stroke={K} strokeWidth="8" strokeLinecap="round" /><path d="M110 98 Q126 78 142 98" fill="none" stroke={K} strokeWidth="8" strokeLinecap="round" /></>
        : <g className="mascot-eyes"><circle cx="74" cy="94" r="23" fill="#fff" /><circle cx="126" cy="94" r="23" fill="#fff" />
          <circle cx="78" cy="98" r="12" fill={K} /><circle cx="122" cy="98" r="12" fill={K} />
          <circle cx="82" cy="93" r="4.5" fill="#fff" /><circle cx="126" cy="93" r="4.5" fill="#fff" /></g>}
      <ellipse cx="100" cy="128" rx="17" ry="12" fill={C} /><ellipse cx="100" cy="122" rx="8" ry="5.5" fill={K} />
      {mood === 'open' || prop ? <path d="M90 130 Q100 146 110 130 Z" fill={K} /> : <path d="M92 131 Q100 138 108 131" fill="none" stroke={K} strokeWidth="3.5" strokeLinecap="round" />}
    </svg>
  );
}

const FONT_STACK: Record<string, string> = {
  篆: "STKaiti, KaiTi, 'Kaiti SC', serif", 楷: "STKaiti, KaiTi, 'Kaiti SC', serif", 隶: "STLiti, LiSu, 'Baoli SC', serif",
  宋: "STSong, SimSun, 'Songti SC', 'Noto Serif CJK SC', serif", 行: "STXingkai, 'Xingkai SC', serif", 黑: "'PingFang SC', 'Microsoft YaHei', sans-serif",
};
export const fontStack = (tag?: string) => FONT_STACK[tag ?? '楷'] ?? FONT_STACK['楷'];

/** 印章盖印预览（正向）。与网关引擎同一 JSON；以网关生成的「最终校样」为准。 */
export function SealPreview({ design, size = 96, tag, color = '#D23B32', label }: { design: Pick<SealDesign, 'shape' | 'width' | 'height' | 'engraving' | 'layers' | 'border'>; size?: number; tag?: string; color?: string; label?: string }) {
  const w = 100, h = Math.round((100 * design.height) / design.width);
  const fill = design.engraving === 'yin' ? color : '#FBF7EF', fg = design.engraving === 'yin' ? '#FBF7EF' : color;
  const scale = Math.min(w, h);
  const shape = design.shape === '圆形' || design.shape === '椭圆形'
    ? <ellipse cx={w / 2} cy={h / 2} rx={w / 2 - 3} ry={h / 2 - 3} fill={fill} stroke={color} strokeWidth="5" />
    : <rect x="3" y="3" width={w - 6} height={h - 6} rx={design.shape === '圆角方形' ? 12 : design.shape === '长方形' ? 6 : 2} fill={fill} stroke={color} strokeWidth="5" />;
  const text = design.layers.map((l) => l.text).join('');
  return (
    <svg style={{ width: size, height: (size * h) / w, flex: 'none' }} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label ?? `印章：${text}`}>
      {shape}
      {design.layers.map((l, i) => (
        <text key={i} x={l.x * w} y={l.y * h} textAnchor="middle" dominantBaseline="central" fontSize={l.size * scale} fontFamily={fontStack(tag)} fontWeight={700} fill={fg}
          transform={l.angle ? `rotate(${l.angle} ${l.x * w} ${l.y * h})` : undefined}>{l.text}</text>
      ))}
    </svg>
  );
}

/** 把手照片（管理员上传）；没有照片时用通用玩具图形 */
export function HandleImg({ coverKey, title, size }: { coverKey?: string | null; title: string; size?: number }) {
  const [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); }, [coverKey]);
  if (coverKey && !bad) return <img className="cover" src={fileUrl(coverKey)} alt={title} style={size ? { width: size, height: size } : undefined} onError={() => setBad(true)} />;
  return (
    <svg className="cover" style={size ? { width: size, height: size } : undefined} viewBox="0 0 100 100" role="img" aria-label={title}>
      <rect width="100" height="100" fill="#FFF0D5" /><circle cx="36" cy="28" r="8" fill="#F29A1F" /><circle cx="64" cy="28" r="8" fill="#F29A1F" />
      <circle cx="50" cy="44" r="20" fill="#F29A1F" /><ellipse cx="50" cy="74" rx="22" ry="16" fill="#F29A1F" /><circle cx="43" cy="42" r="3" fill="#2A1A18" /><circle cx="57" cy="42" r="3" fill="#2A1A18" />
      <path d="M40 88 h20 l3 8 h-26 z" fill="#9A948A" />
    </svg>
  );
}

const F_CLASS: Record<FriendlyStatus, [string, string]> = {
  wait: ['p-amber', 'hour'], queue: ['p-sky', 'list'], print: ['p-skyx', 'cube'], ready: ['p-bam', 'gift'], gone: ['p-gray', 'check'], oops: ['p-red', 'alert'], cancelled: ['p-gray', 'x'],
};
export function FriendlyPill({ f }: { f: FriendlyStatus }) {
  const [c, i] = F_CLASS[f];
  return <span className={`pill ${c}`}><Icon n={i} s={16} w={2.8} />{FRIENDLY_LABEL[f]}</span>;
}
const A_CLASS: Partial<Record<TaskStatus, string>> = { PENDING_REVIEW: 'p-amber', QUEUED: 'p-sky', PREPARING: 'p-wis', READY: 'p-sky', STARTING: 'p-skyx', PRINTING: 'p-skyx', PAUSED: 'p-amber', COMPLETED: 'p-bam', EXCEPTION: 'p-red' };
export function AdminPill({ s }: { s: TaskStatus }) { return <span className={`pill ${A_CLASS[s] ?? 'p-gray'}`}>{ADMIN_STATUS_LABEL[s]}</span>; }

export function Steps({ names, cur }: { names: string[]; cur: number }) {
  return (
    <div style={{ display: 'flex', gap: 4, alignItems: 'flex-start' }} aria-label={`第 ${cur + 1} 步，共 ${names.length} 步`}>
      {names.map((n, i) => (
        <div key={n} className={`step ${i < cur ? 'done' : i === cur ? 'now' : ''}`}><i>{i < cur ? <Icon n="check" s={18} w={3.2} /> : i + 1}</i>{n}</div>
      ))}
    </div>
  );
}

export function Topbar({ title, back = true, right, onBack }: { title: ReactNode; back?: boolean | 'close'; right?: ReactNode; onBack?: () => void }) {
  const nav = useNavigate();
  return (
    <header className="topbar">
      {back ? <button className="iconbtn" aria-label={back === 'close' ? '关闭' : '返回'} onClick={() => (onBack ? onBack() : nav(-1))}><Icon n={back === 'close' ? 'x' : 'back'} s={26} /></button> : <span style={{ width: 44 }} />}
      <h1 style={{ fontSize: 19, fontWeight: 900 }}>{title}</h1>
      <div style={{ minWidth: 44, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}>{right}</div>
    </header>
  );
}

export function BrandBar({ right }: { right?: ReactNode }) {
  return (
    <header className="topbar">
      <Link to="/" className="row" style={{ textDecoration: 'none', gap: 10 }}><Mascot s={34} /><span style={{ fontSize: 18, fontWeight: 900, color: '#D23B32' }}>太悦印坊</span></Link>
      <div className="brandbar-actions">{right}</div>
    </header>
  );
}

export function Tabbar({ items }: { items: { to: string; icon: string; label: string; end?: boolean }[] }) {
  return (
    <nav className="tabbar" aria-label="主导航">
      {items.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => `tab${isActive ? ' on' : ''}`} style={{ minWidth: items.length > 4 ? 60 : 76, fontSize: 14 }}>
          <Icon n={t.icon} s={28} />{t.label}
        </NavLink>
      ))}
    </nav>
  );
}

export function Avatar({ name, i = 0, s = 40 }: { name: string; i?: number; s?: number }) {
  const AV = ['#D23B32', '#1A8FD6', '#8E5BD6', '#3E9F2B', '#C77A0E', '#6E6E6E'];
  let h = i; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return <span className="avatar" aria-hidden="true" style={{ background: AV[h % AV.length], width: s, height: s, fontSize: Math.round(s * 0.42) }}>{name.slice(0, 1)}</span>;
}

export function Swatches({ value, onChange, ids, label }: { value: string; onChange: (v: string) => void; ids?: string[]; label: string }) {
  const list = COLORS.filter((c) => !ids || ids.includes(c.id));
  return (
    <div className="col" style={{ gap: 8 }} role="radiogroup" aria-label={label}>
      <span className="lbl">{label}</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))', gap: 8, justifyItems: 'center' }}>
        {list.map((c) => (
          <button key={c.id} role="radio" aria-checked={value === c.id} className={`swatch${value === c.id ? ' on' : ''}`} onClick={() => onChange(c.id)}>
            <span style={{ background: c.hex, border: c.id === 'white' ? '2px solid #E6E3DE' : undefined }} />{c.name}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Stepper({ value, onChange, min = 1, max = 8, label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; label: string }) {
  return (
    <div className="spread">
      <span className="lbl">{label}</span>
      <div className="row" style={{ gap: 18 }}>
        <button className="iconbtn" aria-label="少一个" disabled={value <= min} style={{ width: 52, height: 52, border: '2px solid #E6E3DE', color: value <= min ? '#BDBDBD' : '#0B66A0' }} onClick={() => onChange(Math.max(min, value - 1))}><Icon n="minus" /></button>
        <b style={{ fontSize: 24, minWidth: 20, textAlign: 'center' }} aria-live="polite">{value}</b>
        <button className="iconbtn" aria-label="多一个" disabled={value >= max} style={{ width: 52, height: 52, border: '2px solid #E6E3DE', color: value >= max ? '#BDBDBD' : '#0B66A0' }} onClick={() => onChange(Math.min(max, value + 1))}><Icon n="plus" /></button>
      </div>
    </div>
  );
}

export function Loading({ text = '马上就好…' }: { text?: string }) {
  return <div className="empty" role="status"><div className="a-hopl" style={{ display: 'flex' }}><Mascot s={72} /></div><b className="big">{text}</b></div>;
}
export function Empty({ text, action }: { text: string; action?: ReactNode }) {
  return <div className="empty"><Mascot s={84} /><p className="big" style={{ color: '#6E6E6E' }}>{text}</p>{action}</div>;
}

/** 底部反馈条（多邻国式）：成功竹青、失败朱砂；图标弹出；一个全宽按钮 */
export function Feedback({ ok, title, sub, button, onClose, children }: { ok: boolean; title: string; sub?: ReactNode; button: string; onClose: () => void; children?: ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="sheet">
      <div className={`fb ${ok ? 'fb-ok' : 'fb-bad'} a-sheet`} role={ok ? 'status' : 'alert'} style={{ position: 'relative', paddingBottom: 'calc(22px + env(safe-area-inset-bottom))' }}>
        <div className="row"><span className="fb-ic a-icon"><Icon n={ok ? 'check' : 'x'} s={26} c={ok ? '#3E9F2B' : '#D23B32'} w={3.4} /></span>
          <div><b style={{ fontSize: 21, fontWeight: 900 }}>{title}</b>{sub && <div style={{ fontWeight: 800, fontSize: 15 }}>{sub}</div>}</div></div>
        {children}
        <button autoFocus className={`btn ${ok ? 'btn-g' : 'btn-r'}`} style={{ width: '100%' }} onClick={onClose}>{button}</button>
      </div>
    </div>
  );
}

export function Confetti() {
  const pieces = useMemo(() => {
    let s = 11; const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    const cs = ['#3E9F2B', '#1A8FD6', '#D23B32', '#F5B90F', '#8E5BD6', '#F29A1F'];
    return Array.from({ length: 56 }, (_, i) => ({ left: `${(r() * 100).toFixed(1)}%`, background: cs[i % 6], ['--dx' as any]: `${((r() - 0.5) * 180).toFixed(0)}px`, ['--r' as any]: `${(r() * 720 - 360).toFixed(0)}deg`, animationDelay: `${(r() * 0.45).toFixed(2)}s`, width: 6 + r() * 6, height: 10 + r() * 8 }));
  }, []);
  return <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', pointerEvents: 'none', zIndex: 45 }} aria-hidden="true">{pieces.map((p, i) => <span key={i} className="cf" style={p} />)}</div>;
}

/** 金币从 from 元素飞向 to 元素 */
export function CoinFly({ from, to, onDone }: { from: DOMRect; to: DOMRect; onDone: () => void }) {
  useEffect(() => { const t = setTimeout(onDone, 1100); return () => clearTimeout(t); }, [onDone]);
  const tx = to.left + to.width / 2 - (from.left + from.width / 2), ty = to.top + to.height / 2 - (from.top + from.height / 2);
  return (
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 46 }} aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <span key={i} className="flycoin" style={{ left: from.left + from.width / 2 - 13 + ((i % 3) - 1) * 14, top: from.top - (i % 2) * 10, ['--tx' as any]: `${tx - ((i % 3) - 1) * 14}px`, ['--ty' as any]: `${ty + (i % 2) * 10}px`, animationDelay: `${i * 0.05}s` }}><Coin s={26} /></span>
      ))}
    </div>
  );
}

export function useCountUp(target: number, ms = 800) {
  const [v, setV] = useState(target);
  useEffect(() => {
    const from = v; if (from === target) return;
    const t0 = performance.now(); let raf = 0;
    const step = (t: number) => { const p = Math.min(1, (t - t0) / ms); setV(Math.round(from + (target - from) * (1 - Math.pow(1 - p, 3)))); if (p < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  return v;
}

export function Modal({ children, onClose, label }: { children: ReactNode; onClose: () => void; label: string }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return <div className="modalbg" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.target === e.currentTarget && onClose()}><div className="card a-fade" style={{ width: 'min(560px, 100%)', padding: 26, display: 'flex', flexDirection: 'column', gap: 16, borderBottomWidth: 6, maxHeight: '90vh', overflow: 'auto' }}>{children}</div></div>;
}

export function Toast({ msg, ok = true, onDone }: { msg: string; ok?: boolean; onDone: () => void }) {
  useEffect(() => { const t = setTimeout(onDone, 2600); return () => clearTimeout(t); }, [msg, onDone]);
  return <div className="toast a-sheet" role="status"><div className={`fb ${ok ? 'fb-ok' : 'fb-bad'}`} style={{ position: 'static', borderRadius: 16, padding: '14px 18px', flexDirection: 'row', alignItems: 'center' }}><Icon n={ok ? 'check' : 'alert'} /><b>{msg}</b></div></div>;
}

export const timeAgo = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso), diff = (Date.now() - d.getTime()) / 1000;
  const relative = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' });
  if (diff < 60) return i18n.t('justNow', { ns: 'common' });
  if (diff < 3600) return relative.format(-Math.floor(diff / 60), 'minute');
  const today = new Date(), yesterday = new Date(Date.now() - 86400_000);
  const hm = new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' }).format(d);
  if (d.toDateString() === today.toDateString() || d.toDateString() === yesterday.toDateString()) return `${relative.format(d.toDateString() === today.toDateString() ? 0 : -1, 'day')} ${hm}`;
  return new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }).format(d);
};
