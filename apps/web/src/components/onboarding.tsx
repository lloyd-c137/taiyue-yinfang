import { ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Icon, Mascot } from './ui';

/**
 * 新手教程（V1.3）
 * - 欢迎卡片：第一次登录时用 3–4 张卡讲清楚「这里做哪几件事」
 * - 边做边学：在真页面上高亮下一步要点的地方；用户真的点了才往下走，不用读说明书
 * - 看过的记在账号上（换设备不重看）；「我的 → 再看一遍新手教程」可以重来
 */
export function useOnboarding() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const seenMap = me?.onboarding ?? {};
  const setLocal = (o: Record<string, string>) => qc.setQueryData(['me'], (d: any) => (d?.user ? { ...d, user: { ...d.user, onboarding: o } } : d));
  const mark = useCallback((key: string) => {
    setLocal({ ...(qc.getQueryData<any>(['me'])?.user?.onboarding ?? {}), [key]: new Date().toISOString() });
    api('/auth/onboarding', { body: { key }, idem: false }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qc]);
  const reset = useCallback(async () => { setLocal({}); await api('/auth/onboarding', { body: { reset: true }, idem: false }); }, [qc]); // eslint-disable-line react-hooks/exhaustive-deps
  return { seen: (k: string) => !!seenMap[k], mark, reset, ready: !!me };
}

export interface Slide { art: ReactNode; title: string; text: ReactNode }

/** 欢迎卡片：一张一件事，大图 + 一句话；可以左右滑，随时跳过 */
export function Welcome({ id, slides, finish, onFinish }: { id: string; slides: Slide[]; finish: { primary: string; secondary?: string }; onFinish?: (primary: boolean) => void }) {
  const ob = useOnboarding();
  const [i, setI] = useState(0);
  const x0 = useRef<number | null>(null);
  const close = (primary: boolean) => { ob.mark(id); onFinish?.(primary); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(false); if (e.key === 'ArrowRight') setI((v) => Math.min(slides.length - 1, v + 1)); if (e.key === 'ArrowLeft') setI((v) => Math.max(0, v - 1)); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });
  if (!ob.ready || ob.seen(id)) return null;
  const last = i === slides.length - 1, s = slides[i];
  return (
    <div className="modalbg" role="dialog" aria-modal="true" aria-label="新手教程" style={{ zIndex: 60 }}
      onPointerDown={(e) => { x0.current = e.clientX; }} onPointerUp={(e) => { if (x0.current == null) return; const dx = e.clientX - x0.current; x0.current = null; if (dx < -50 && !last) setI(i + 1); if (dx > 50 && i > 0) setI(i - 1); }}>
      <div className="card col" style={{ width: 'min(440px, 100%)', padding: '22px 22px 18px', gap: 14, borderBottomWidth: 6, alignItems: 'stretch' }}>
        <div className="spread"><span className="note" style={{ fontSize: 14 }}>{i + 1} / {slides.length}</span>{!last && <button className="link" style={{ color: '#6E6E6E', fontSize: 15 }} onClick={() => close(false)}>跳过</button>}</div>
        <div key={i} className="a-fade col" style={{ alignItems: 'center', gap: 14, textAlign: 'center', minHeight: 290 }}>
          <div style={{ height: 150, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{s.art}</div>
          <h2 style={{ fontSize: 24, fontWeight: 900 }}>{s.title}</h2>
          <p className="big" style={{ lineHeight: 1.6, color: '#4B4B4B' }}>{s.text}</p>
        </div>
        <div className="row" style={{ justifyContent: 'center', gap: 8 }} aria-hidden="true">{slides.map((_, k) => <span key={k} onClick={() => setI(k)} style={{ width: k === i ? 22 : 9, height: 9, borderRadius: 9, background: k === i ? '#3E9F2B' : '#E6E3DE', transition: 'width .2s', cursor: 'pointer' }} />)}</div>
        {last ? <>
          <button className="btn btn-g" style={{ width: '100%', minHeight: 58, fontSize: 19 }} onClick={() => close(true)} autoFocus>{finish.primary}</button>
          {finish.secondary && <button className="link" style={{ alignSelf: 'center', color: '#6E6E6E' }} onClick={() => close(false)}>{finish.secondary}</button>}
        </> : <div className="row">{i > 0 && <button className="btn btn-w" style={{ flex: 1 }} onClick={() => setI(i - 1)}>上一张</button>}<button className="btn btn-g" style={{ flex: 2, minHeight: 56 }} onClick={() => setI(i + 1)} autoFocus>下一步</button></div>}
      </div>
    </div>
  );
}

/** 卡片上的插图：一个大圆图标 + 小印（吉祥物） */
export function SlideArt({ icon, bg, fg, mascot = true }: { icon?: string; bg: string; fg: string; mascot?: boolean }) {
  return (
    <div style={{ position: 'relative', width: 170, height: 150 }}>
      {icon ? <span className="a-icon" style={{ position: 'absolute', left: 20, top: 8, width: 120, height: 120, borderRadius: 36, background: bg, color: fg, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: `0 6px 0 ${fg}33` }}><Icon n={icon} s={64} w={2.4} /></span> : null}
      {mascot && <span style={{ position: 'absolute', right: icon ? -6 : 40, bottom: 0 }} className="a-hopl"><Mascot s={icon ? 66 : 110} prop={icon ? undefined : 'wave'} mood="open" /></span>}
    </div>
  );
}

export interface CoachStep {
  /** 页面上 data-coach="..." 的元素 */
  target: string;
  title: string;
  text?: ReactNode;
  /** 用户做到了就自动下一步；不填则显示「知道了」按钮 */
  done?: boolean;
  /** 气泡放哪：默认下面；above 放上面（下面是接着要点的东西时用） */
  /** top：贴在屏幕顶部（目标附近都是要操作的东西时用） */
  place?: 'above' | 'below' | 'top';
}

/** 边做边学：高亮要点的地方，旁边一句话。用户真的去点，就自动进入下一步 */
export function Coach({ id, steps, enabled = true, finishText = '学会了！以后就这样用' }: { id: string; steps: CoachStep[]; enabled?: boolean; finishText?: string }) {
  const ob = useOnboarding();
  const [manual, setManual] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null), [vh, setVh] = useState(window.innerHeight), [vw, setVw] = useState(window.innerWidth);
  const [finished, setFinished] = useState(false);
  const active = enabled && ob.ready && !ob.seen(id) && !finished;
  // 当前步骤 = 第一个还没做到的（自动步骤看 done，手动步骤看点没点「知道了」）
  let idx = 0;
  for (; idx < steps.length; idx++) { const st = steps[idx]; if (st.done === undefined ? idx >= manual : !st.done) break; }
  const step = steps[idx];
  useEffect(() => { if (active && idx >= steps.length && steps.length) { setFinished(true); ob.mark(id); } }, [active, idx, steps.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const target = step?.target;
  useLayoutEffect(() => {
    if (!active || !target) return;
    let el: Element | null = null, raf = 0, last = '';
    const find = () => { el = document.querySelector(`[data-coach="${target}"]`); return el; };
    const first = find() as HTMLElement | null;
    if (first) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const tick = () => {
      if (!el || !el.isConnected) find();
      const r = el?.getBoundingClientRect() ?? null;
      const key = r ? `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}` : '';
      if (key !== last) { last = key; setRect(r && r.width ? r : null); setVh(window.innerHeight); setVw(window.innerWidth); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, target]);
  if (!active || !step) return finished && enabled ? <CoachDone text={finishText} /> : null;
  const pad = 8, W = Math.min(340, vw - 24);
  const r = rect ? { x: Math.max(4, rect.left - pad), y: Math.max(4, rect.top - pad), w: Math.min(vw - 8, rect.width + pad * 2), h: rect.height + pad * 2 } : null;
  // 气泡放在目标下面，放不下就放上面；目标太高（比如整页列表）就贴在屏幕底部
  const below = r ? r.y + r.h + 12 : 0, above = r ? r.y - 12 : 0;
  const bubbleH = 170;
  const cx = r ? Math.min(Math.max(12, r.x + r.w / 2 - W / 2), vw - W - 12) : 0;
  const fitsBelow = r && below + bubbleH < vh - 80, fitsAbove = r && above - bubbleH > 12;
  // 目标很窄（比如表头的勾选框）且右边有地方：放右边，不挡住它下面那一行
  const side = r && r.w < 160 && r.x + r.w + 16 + W < vw - 12;
  const pos: React.CSSProperties = !r ? { left: (vw - W) / 2, bottom: 96 }
    : step.place === 'top' ? { left: (vw - W) / 2, top: 64 }
    : side ? { left: r.x + r.w + 16, top: Math.min(Math.max(12, r.y - 8), vh - bubbleH - 12) }
    : step.place === 'above' && fitsAbove ? { left: cx, top: above - bubbleH }
    : fitsBelow ? { left: cx, top: below }
    : fitsAbove ? { left: cx, top: above - bubbleH }
    : { left: (vw - W) / 2, bottom: 96 };
  return (
    <div aria-live="polite" data-testid="coach">
      {r && <div aria-hidden="true" className="coach-spot" style={{ left: r.x, top: r.y, width: r.w, height: r.h }} />}
      <div className="card col a-fade coach-bubble" role="note" key={idx} style={{ ...pos, width: W }}>
        <span className="note" style={{ fontSize: 13, color: '#2B6E1C', fontWeight: 900 }}>新手教程 · 第 {idx + 1} 步 / 共 {steps.length} 步</span>
        <b style={{ fontSize: 19, lineHeight: 1.4 }}>{step.title}</b>
        {step.text && <span style={{ fontSize: 15, fontWeight: 700, color: '#5A5A5A', lineHeight: 1.55 }}>{step.text}</span>}
        <div className="spread" style={{ marginTop: 2 }}>
          <button className="link" style={{ color: '#6E6E6E', fontSize: 14 }} onClick={() => { setFinished(true); ob.mark(id); }}>跳过教程</button>
          {step.done === undefined ? <button className="btn btn-g btn-sm" style={{ minHeight: 40 }} onClick={() => setManual(idx + 1)}>{idx === steps.length - 1 ? '知道了' : '下一步'}</button>
            : <span className="row note" style={{ fontSize: 13, gap: 4 }}><Icon n="hour" s={16} />做完自动下一步</span>}
        </div>
      </div>
    </div>
  );
}

function CoachDone({ text }: { text: string }) {
  const [show, setShow] = useState(true);
  useEffect(() => { const t = setTimeout(() => setShow(false), 2600); return () => clearTimeout(t); }, []);
  if (!show) return null;
  return <div className="toast a-fade" role="status" style={{ zIndex: 70, top: 20, bottom: "auto" }}><div className="fb fb-ok" style={{ position: 'static', borderRadius: 16, padding: '14px 18px', flexDirection: 'row', alignItems: 'center' }}><Mascot s={34} /><b>{text}</b></div></div>;
}
