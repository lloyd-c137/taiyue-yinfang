import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SEAL_STYLES, buildDesign, validateDesign, SealDesign } from '@taiyue/shared';
import { api, ApiErr } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { Coin, Confetti, Empty, Feedback, HandleImg, Icon, Loading, Mascot, SealPreview, Steps, Stepper, Swatches, Topbar, fontStack, useCountUp } from '../../components/ui';

export interface Model { id: string; title: string; category: string; coverKey: string | null; price: number; estGrams: number | null; status: string }
export interface Font { id: string; name: string; styleTag: string }

interface Draft { handleId?: string; wantBase?: boolean; text: string; styleId?: string; designId?: string; handleColor: string; baseColor: string; qty: number }
const KEY = 'taiyue.make';
const initial: Draft = { text: '', handleColor: 'orange', baseColor: 'red', qty: 1 };
const Ctx = createContext<{ d: Draft; set: (p: Partial<Draft>) => void; reset: () => void }>({ d: initial, set: () => {}, reset: () => {} });

export function MakeProvider({ children }: { children: ReactNode }) {
  const [d, setD] = useState<Draft>(() => { try { return { ...initial, ...JSON.parse(sessionStorage.getItem(KEY) ?? '{}') }; } catch { return initial; } });
  useEffect(() => { try { sessionStorage.setItem(KEY, JSON.stringify(d)); } catch { /* 隐私模式 */ } }, [d]);
  return <Ctx.Provider value={{ d, set: (p) => setD((x) => ({ ...x, ...p })), reset: () => setD(initial) }}>{children}</Ctx.Provider>;
}
const useDraft = () => useContext(Ctx);

export const useModels = () => useQuery({ queryKey: ['models'], queryFn: () => api<{ items: Model[] }>('/models') });
export const useFonts = () => useQuery({ queryKey: ['fonts'], queryFn: () => api<{ items: Font[] }>('/fonts') });
export function pickFont(fonts: Font[] | undefined, tag: string) { return fonts?.find((f) => f.styleTag === tag) ?? fonts?.[0]; }

const STEPS = ['把手', '底座', '样子', '确认'];
function MakeTop({ cur }: { cur: number }) {
  const nav = useNavigate();
  return (
    <header className="topbar" style={{ height: 'auto', padding: '12px 14px', flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
      <div className="spread"><button className="iconbtn" aria-label="关闭" onClick={() => nav('/s')}><Icon n="x" s={26} /></button><b style={{ fontSize: 17 }}>做一个</b><span style={{ width: 44 }} /></div>
      <Steps names={STEPS} cur={cur} />
    </header>
  );
}

// ① 挑一个把手（必选）
export function PickHandle() {
  const { d, set } = useDraft();
  const me = useMe();
  const nav = useNavigate();
  const q = useModels();
  const [cat, setCat] = useState('全部');
  const items = (q.data?.items ?? []).filter((m) => cat === '全部' || m.category === cat);
  const avail = me.wallet?.available ?? 0;
  const chosen = q.data?.items.find((m) => m.id === d.handleId);
  return (
    <div className="ty phone">
      <MakeTop cur={0} />
      <main className="page">
        <h1 style={{ fontSize: 26, fontWeight: 900 }}>先挑一个把手</h1>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{['全部', '动物', '交通', '经典'].map((c) => <button key={c} className={`chip${cat === c ? ' on' : ''}`} onClick={() => setCat(c)} aria-pressed={cat === c}>{c}</button>)}</div>
        {q.isLoading ? <Loading /> : items.length === 0 ? <Empty text="这一类还没有把手" /> : (
          <div className="grid2">
            {items.map((m) => {
              const on = d.handleId === m.id;
              return (
                <button key={m.id} className={`pick${on ? ' on' : ''}`} aria-pressed={on} onClick={() => set({ handleId: m.id })}
                  style={{ border: `2px solid ${on ? '#7CC4EE' : '#E6E3DE'}`, borderBottomWidth: 4, background: on ? '#E0F2FD' : '#fff', padding: '10px 8px' }}>
                  <HandleImg coverKey={m.coverKey} title={m.title} />
                  <b style={{ fontSize: 17 }}>{m.title}</b>
                  {m.price > avail ? <span className="note" style={{ fontSize: 15 }}>还差 {m.price - avail} 分</span> : <span className="coin" style={{ fontSize: 16 }}><Coin s={18} />{m.price} 分</span>}
                  {on && <span className="tick"><Icon n="check" s={14} w={3.4} /></span>}
                </button>
              );
            })}
          </div>
        )}
      </main>
      <div className="foot"><button className="btn btn-g" style={{ width: '100%' }} disabled={!chosen} onClick={() => nav('/s/make/base')}>{chosen ? `就要${chosen.title}` : '先点一个把手'}</button></div>
    </div>
  );
}

// ② 要配印章底座吗？（可选）
export function WantBase() {
  const { d, set } = useDraft();
  const nav = useNavigate();
  const fonts = useFonts();
  const models = useModels();
  const m = models.data?.items.find((x) => x.id === d.handleId);
  const [tip, setTip] = useState(() => localStorage.getItem('taiyue.tip.swap') !== '1');
  useEffect(() => { if (!d.handleId) nav('/s/make', { replace: true }); }, [d.handleId, nav]);
  const noFonts = fonts.data && fonts.data.items.length === 0;
  const Opt = ({ on, title, sub, art, onClick, disabled }: { on: boolean; title: string; sub: string; art: ReactNode; onClick: () => void; disabled?: boolean }) => (
    <button className={`pick${on ? ' on' : ''}`} aria-pressed={on} disabled={disabled} onClick={onClick}
      style={{ flexDirection: 'row', gap: 14, padding: 14, border: `2px solid ${on ? '#7CC4EE' : '#E6E3DE'}`, borderBottomWidth: 4, background: on ? '#E0F2FD' : '#fff', justifyContent: 'flex-start', textAlign: 'left', opacity: disabled ? 0.5 : 1 }}>
      <div className="paper" style={{ width: 96, height: 110, borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>{art}</div>
      <span className="col" style={{ gap: 4 }}><b style={{ fontSize: 19 }}>{title}</b><span className="note" style={on ? { color: '#0B66A0' } : undefined}>{sub}</span></span>
      {on && <span className="tick"><Icon n="check" s={14} w={3.4} /></span>}
    </button>
  );
  const sample = buildDesign('印', SEAL_STYLES[0], 'x');
  return (
    <div className="ty phone">
      <MakeTop cur={1} />
      <main className="page" style={{ gap: 14 }}>
        <h1 style={{ fontSize: 26, fontWeight: 900 }}>要配一个印章底座吗？</h1>
        {tip && (
          <div className="card row" style={{ padding: '12px 14px', background: '#FFF6D6', borderColor: '#F3D98C' }}>
            <span className="big" style={{ flex: 1, fontSize: 15, color: '#8A5D00' }}>把手可以从底座上推下来，换别的把手</span>
            <button className="iconbtn" aria-label="知道了，关闭提示" style={{ color: '#8A5D00' }} onClick={() => { setTip(false); localStorage.setItem('taiyue.tip.swap', '1'); }}><Icon n="x" s={20} /></button>
          </div>
        )}
        <Opt on={d.wantBase === true} title="要，设计我的印章" sub={noFonts ? '店里还没准备好字体，先只做把手吧' : '刻上你的名字'} disabled={!!noFonts}
          art={<SealPreview design={sample} size={70} />} onClick={() => set({ wantBase: true })} />
        <Opt on={d.wantBase === false} title="不用，只要把手" sub="装到我已经有的底座上" art={<div style={{ width: 80 }}><HandleImg coverKey={m?.coverKey} title={m?.title ?? '把手'} /></div>} onClick={() => set({ wantBase: false, designId: undefined })} />
      </main>
      <div className="foot"><button className="btn btn-g" style={{ width: '100%' }} disabled={d.wantBase === undefined} onClick={() => nav(d.wantBase ? '/s/make/write' : '/s/make/confirm')}>{d.wantBase === false ? '下一步：确认' : '下一步：写字'}</button></div>
    </div>
  );
}

// ③ 写字
export function WriteText() {
  const { d, set } = useDraft();
  const me = useMe();
  const nav = useNavigate();
  const chars = [...d.text];
  const name = me.displayName.length > 1 && me.displayName.length <= 3 ? me.displayName.slice(-2) : me.displayName.slice(0, 4);
  const ok = chars.length >= 1 && chars.length <= 4 && /^[㐀-鿿豈-﫿]+$/.test(d.text);
  return (
    <div className="ty phone">
      <MakeTop cur={1} />
      <main className="page">
        <h1 style={{ fontSize: 26, fontWeight: 900 }}>印章上刻什么字？</h1>
        <p className="note">1 到 4 个汉字，比如你的名字</p>
        <label htmlFor="txt" className="sr">印章文字</label>
        <input id="txt" className="input" value={d.text} maxLength={4} autoFocus onChange={(e) => set({ text: e.target.value.replace(/\s/g, '').slice(0, 4), designId: undefined })}
          style={{ height: 78, fontSize: 40, textAlign: 'center', letterSpacing: 16, fontFamily: fontStack('楷') }} placeholder="写在这里" />
        {d.text && !ok && <p className="err">只能是汉字，最多 4 个</p>}
        <div className="col" style={{ gap: 10 }}><span className="lbl">也可以点一个</span>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{[name, '山高水长', '福', '上善若水'].filter((v, i, a) => v && a.indexOf(v) === i).map((t) => <button key={t} className={`chip${d.text === t ? ' on' : ''}`} onClick={() => set({ text: t, designId: undefined })}>{t}</button>)}</div></div>
        {ok && <div className="paper row" style={{ borderRadius: 16, padding: 16, marginTop: 'auto', gap: 14 }}><SealPreview design={buildDesign(d.text, SEAL_STYLES[0], 'x')} size={72} /><span className="note">刻出来大概是这样，下一步挑样子</span></div>}
      </main>
      <div className="foot"><button className="btn btn-g" style={{ width: '100%' }} disabled={!ok} onClick={() => nav('/s/make/style')}>下一步：挑样子</button></div>
    </div>
  );
}

// ④ 挑样子 → 保存设计
export function PickStyle() {
  const { d, set } = useDraft();
  const nav = useNavigate();
  const fonts = useFonts();
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!d.text) nav('/s/make/write', { replace: true }); }, [d.text, nav]);
  const save = useMutation({
    mutationFn: async () => {
      const style = SEAL_STYLES.find((s) => s.id === d.styleId)!;
      const font = pickFont(fonts.data?.items, style.fontTag);
      if (!font) throw new ApiErr(0, 'NO_FONT', '店里还没准备好字体');
      const design = buildDesign(d.text, style, font.id);
      const v = validateDesign(design); if (v) throw new ApiErr(0, 'BAD', v);
      return api<{ id: string }>('/designs', { body: { name: d.text, design } });
    },
    onSuccess: (r) => { set({ designId: r.id }); nav('/s/make/confirm'); },
    onError: (e: any) => setErr(e.message),
  });
  return (
    <div className="ty phone">
      <MakeTop cur={2} />
      <main className="page" style={{ gap: 14 }}>
        <h1 style={{ fontSize: 26, fontWeight: 900 }}>挑一个你喜欢的样子</h1>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 6 }}>
          {SEAL_STYLES.map((s) => {
            const on = d.styleId === s.id; const font = pickFont(fonts.data?.items, s.fontTag);
            return (
              <button key={s.id} className={`pick${on ? ' on' : ''}`} aria-pressed={on} onClick={() => set({ styleId: s.id, designId: undefined })}>
                <SealPreview design={buildDesign(d.text || '印', s, font?.id ?? 'x')} size={92} tag={s.fontTag} />{s.name}
                {on && <span className="tick"><Icon n="check" s={14} w={3.4} /></span>}
              </button>
            );
          })}
        </div>
        <p className="note">红字 = 盖出来字是红的；白字 = 盖出来底是红的</p>
        <p className="note" style={{ fontSize: 14 }}>这是示意图，最终样子以老师那边生成的「校样」为准</p>
      </main>
      <div className="foot"><button className="btn btn-g" style={{ width: '100%' }} disabled={!d.styleId || save.isPending} onClick={() => save.mutate()}>{save.isPending ? '正在保存…' : '就要这个'}</button></div>
      {err && <Feedback ok={false} title="这个样子不行" sub={err} button="换一个" onClose={() => setErr(null)} />}
    </div>
  );
}

// ⑤ 确认一下 → 提交 → 庆祝
export function ConfirmMake() {
  const { d, set, reset } = useDraft();
  const me = useMe();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [fulfillmentType, setFulfillmentType] = useState<'PRINT' | 'STOCK'>('PRINT');
  const models = useModels();
  const m = models.data?.items.find((x) => x.id === d.handleId);
  const designs = useQuery({ queryKey: ['designs', me.id], queryFn: () => api<{ items: { id: string; name: string; design: SealDesign }[] }>('/designs'), enabled: !!d.designId });
  const design = designs.data?.items.find((x) => x.id === d.designId)?.design;
  const style = SEAL_STYLES.find((s) => s.id === design?.style);
  const quote = useQuery({
    queryKey: ['quote', d.handleId, d.designId ?? null, d.qty, fulfillmentType],
    queryFn: () => api<{ total: number; standardTotal: number; extraPoints: number; handlePoints: number; basePoints: number; available: number; after: number; enough: boolean; readyStampRedeemEnabled: boolean; readyStampExtraPoints: number }>('/quotes', { body: { handleModelId: d.handleId, baseDesignId: d.designId ?? null, quantity: d.qty, fulfillmentType }, idem: false }),
    enabled: !!d.handleId && (d.wantBase === false || !!d.designId),
  });
  const [err, setErr] = useState<string | null>(null), [done, setDone] = useState<{ id: string; status: string; before: number; total: number; fulfillmentType: 'PRINT' | 'STOCK' } | null>(null), [why, setWhy] = useState(false);
  useEffect(() => { if (done) return; if (!d.handleId) nav('/s/make', { replace: true }); else if (d.wantBase && !d.designId) nav('/s/make/style', { replace: true }); }, [d, nav, done]);
  const submit = useMutation({
    mutationFn: () => api<{ id: string; status: string; total: number; fulfillmentType: 'PRINT' | 'STOCK' }>('/tasks', { body: { handleModelId: d.handleId, handleColor: d.handleColor, baseDesignId: d.designId ?? null, baseColor: d.designId ? d.baseColor : null, quantity: d.qty, fulfillmentType, expectedTotal: quote.data!.total } }),
    onSuccess: (r) => { setDone({ ...r, before: quote.data!.available, total: r.total }); qc.invalidateQueries({ queryKey: ['me'] }); qc.invalidateQueries({ queryKey: ['tasks'] }); },
    onError: (e: any) => { setErr(e.message); quote.refetch(); },
  });
  if (done) return <Celebrate id={done.id} wait={done.status === 'PENDING_REVIEW'} direct={done.fulfillmentType === 'STOCK'} before={done.before} total={done.total} onGo={() => { nav(`/s/tasks/${done.id}`); setTimeout(reset, 0); }} />;
  const q = quote.data;
  return (
    <div className="ty phone">
      <MakeTop cur={3} />
      <main className="page" style={{ gap: 14 }}>
        <h1 style={{ fontSize: 24, fontWeight: 900 }}>确认一下</h1>
        <div className="paper row" style={{ borderRadius: 18, padding: '14px 16px', gap: 16 }}>
          <div style={{ width: 92 }}><HandleImg coverKey={m?.coverKey} title={m?.title ?? ''} /></div>
          {design && <><span style={{ fontSize: 26, fontWeight: 900, color: '#6E6E6E' }}>+</span><SealPreview design={design} size={78} tag={style?.fontTag} /></>}
          <b style={{ fontSize: 19, flex: 1 }}>{m?.title}{design ? ` +「${d.text}」` : ''}</b>
        </div>
        <Swatches label="把手颜色" value={d.handleColor} onChange={(v) => set({ handleColor: v })} ids={['orange', 'white', 'green', 'blue', 'red', 'black']} />
        {design && <Swatches label="底座颜色" value={d.baseColor} onChange={(v) => set({ baseColor: v })} ids={['red', 'black', 'white', 'green']} />}
        <Stepper label="要几套" value={d.qty} onChange={(v) => set({ qty: v })} max={4} />
        {design && q?.readyStampRedeemEnabled && <div className="col" style={{ gap: 8 }}>
          <span className="lbl">领取方式</span>
          <div className="grid2">
            <button type="button" className={`choice${fulfillmentType === 'PRINT' ? ' on' : ''}`} aria-pressed={fulfillmentType === 'PRINT'} onClick={() => setFulfillmentType('PRINT')}>排队制作</button>
            <button type="button" className={`choice${fulfillmentType === 'STOCK' ? ' on' : ''}`} aria-pressed={fulfillmentType === 'STOCK'} onClick={() => setFulfillmentType('STOCK')}>直接兑换印章（每件 +{q.readyStampExtraPoints} 分）</button>
          </div>
        </div>}
        <div className="row big"><Icon n="gift" c="#6E6E6E" />{fulfillmentType === 'STOCK' ? <>可以到<b>前台取件柜</b>领取</> : <>做好后到<b>前台取件柜</b>拿</>}</div>
      </main>
      <div className="foot">
        {q && (
          <div className="spread" style={{ marginBottom: 12 }}>
            <span className="big">需要 <span style={{ color: '#8A5D00' }}>{q.total} 分</span>，你有 {q.available} 分</span>
            <button className="link" style={{ fontSize: 15 }} onClick={() => setWhy(true)}>怎么算的</button>
          </div>
        )}
        <button className="btn btn-g" style={{ width: '100%' }} disabled={!q || !q.enough || submit.isPending} onClick={() => submit.mutate()}>
          {!q ? '正在算分…' : !q.enough ? `还差 ${q.total - q.available} 分` : submit.isPending ? '正在提交…' : fulfillmentType === 'STOCK' ? `用 ${q.total} 分直接兑换` : `用 ${q.total} 分打印`}
        </button>
        <p className="note" style={{ textAlign: 'center', marginTop: 8, fontSize: 14 }}>{fulfillmentType === 'STOCK' ? '提交后立即扣分并生成取件码' : '开始打印时才扣分，之前随时可以取消'}</p>
      </div>
      {why && q && <Feedback ok title="积分怎么算" button="知道了" onClose={() => setWhy(false)}>
        <div className="col" style={{ gap: 6, fontWeight: 800 }}>
          <div className="spread"><span>{m?.title}把手</span><span>{q.handlePoints} 分</span></div>
          {q.basePoints > 0 && <div className="spread"><span>印章底座</span><span>{q.basePoints} 分</span></div>}
          {q.extraPoints > 0 && <div className="spread"><span>直接兑换附加积分</span><span>{q.extraPoints} 分</span></div>}
          <div className="spread"><span>× {d.qty} 套</span><span>共 {q.total} 分</span></div>
        </div></Feedback>}
      {err && <Feedback ok={false} title="没提交成功" sub={err} button="知道了" onClose={() => setErr(null)} />}
    </div>
  );
}

function Celebrate({ id, wait, direct, before, total, onGo }: { id: string; wait: boolean; direct: boolean; before: number; total: number; onGo: () => void }) {
  const [after, setAfter] = useState(before);
  useEffect(() => { const t = setTimeout(() => setAfter(before - total), 700); return () => clearTimeout(t); }, [before, total]);
  const v = useCountUp(after);
  const task = useQuery({ queryKey: ['task', id], queryFn: () => api<any>(`/tasks/${id}`) });
  const ahead = task.data?.task?.queueAhead;
  return (
    <div className="ty phone">
      <Confetti />
      <main className="page" style={{ alignItems: 'center', paddingTop: 70, gap: 16 }}>
        <div className="a-hop" style={{ display: 'flex' }}><Mascot s={140} mood="open" /></div>
        <h1 className="a-fade" style={{ fontSize: 30, fontWeight: 900, color: '#2B6E1C' }}>提交成功！</h1>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 10, width: '100%' }}>
          <div className="card a-fade col" style={{ padding: 14, alignItems: 'center', gap: 4, animationDelay: '.15s', borderColor: '#B5DDF6' }}>
            <span className="lbl" style={{ color: '#0B66A0' }}>{wait ? '接下来' : direct ? '领取' : '排队'}</span><b style={{ fontSize: 22, fontWeight: 900 }}>{wait ? '等老师同意' : direct ? '可以领取' : ahead ? `前面 ${ahead} 个` : '马上轮到你'}</b></div>
          <div className="card a-fade col" style={{ padding: 14, alignItems: 'center', gap: 4, animationDelay: '.3s', borderColor: '#F3D98C' }}>
            <span className="lbl" style={{ color: '#8A5D00' }}>还能用</span><b style={{ fontSize: 22, fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>{v} 分</b></div>
        </div>
        <p className="note a-fade" style={{ animationDelay: '.45s', textAlign: 'center' }}>{direct ? `${total} 分已扣，取件码已生成` : `${total} 分先预留着，开始打印时才扣`}</p>
      </main>
      <div className="foot"><button className="btn btn-b a-fade" style={{ width: '100%', animationDelay: '.6s' }} onClick={onGo}>{direct ? '查看取件码' : '看进度'}</button></div>
    </div>
  );
}

export function useMakeReset() { return useDraft().reset; }
export function MakeRoot({ children }: { children: ReactNode }) { return <MakeProvider>{children}</MakeProvider>; }
export { useParams, useMemo };
