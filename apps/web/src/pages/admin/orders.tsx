import { ReactElement, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { humanFailure, ADMIN_STATUS_LABEL, TaskStatus, SealDesign } from '@taiyue/shared';
import { api, fileUrl } from '../../lib/api';
import { AdminPill, Avatar, Coin, Empty, HandleImg, Icon, Loading, Modal, SealPreview, Toast, timeAgo } from '../../components/ui';
import { Coach } from '../../components/onboarding';

export interface Order {
  id: string; taskNo: string; status: TaskStatus; studentId: string; studentName: string; studentLogin: string; studentClasses: string | null;
  creatorName: string | null; createdAt: string; startedAt: string | null; finishedAt: string | null; statusChangedAt: string;
  quantity: number; pointsTotal: number; captured: boolean; cancelRequested: boolean; hasOpenIssue: boolean;
  failureCode: string | null; failureDetail?: string | null;
  model: { id: string; title: string; coverKey: string | null; fileKey: string | null; clipKey: string | null; sourceUrl: string | null; color: string; colorName?: string; colorHex?: string };
  seal: null | { text: string; styleName: string; shape: string; engraving: string; widthMm: number; heightMm: number; baseMm: number; reliefMm: number; borderMm: number; connector: string; fontTag?: string; color: string; colorName?: string; colorHex?: string; design: SealDesign };
}

const TABS: [string, string][] = [['new', '新订单'], ['printing', '正在打印'], ['done', '打好了，等着发'], ['problem', '有问题'], ['all', '全部']];
const ext = (k: string | null) => k?.match(/\.[a-z0-9]+$/i)?.[0] ?? '.stl';
const dl = (key: string, name: string) => `${fileUrl(key)}?name=${encodeURIComponent(name)}`;
const Dot = ({ hex }: { hex?: string }) => <span style={{ width: 16, height: 16, borderRadius: '50%', background: hex, border: '2px solid #E6E3DE', flex: 'none', display: 'inline-block' }} />;
/** 一句话说清这单要做什么 */
export const orderSummary = (o: Order) => `${o.quantity} 套：${o.model.title}（${o.model.colorName ?? o.model.color}）${o.seal ? ` + 「${o.seal.text}」印章底座（${o.seal.colorName ?? o.seal.color}）` : '，不要底座'}`;

/** 人工打印：老师兑换后，技术员在这里看订单、下载模型、手动打印，打好了点一下 */
export function Orders({ Resolve }: { Resolve: (p: { t: any; onClose: () => void; onDone: (m: string) => void }) => ReactElement }) {
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') ?? 'new', openId = sp.get('id');
  const [kw, setKw] = useState(''), [dkw, setDkw] = useState('');
  useEffect(() => { const t = setTimeout(() => setDkw(kw.trim()), 300); return () => clearTimeout(t); }, [kw]);
  const q = useQuery({ queryKey: ['orders', tab, dkw], queryFn: () => api<{ items: Order[]; counts: Record<string, number> }>(`/tech/orders?tab=${tab}${dkw ? `&q=${encodeURIComponent(dkw)}` : ''}`), refetchInterval: 20_000 });
  const [toast, setToast] = useState<{ m: string; ok: boolean } | null>(null), [fail, setFail] = useState<Order | null>(null), [resolve, setResolve] = useState<any>(null);
  const done = (m: string) => { setToast({ m, ok: true }); qc.invalidateQueries({ queryKey: ['orders'] }); qc.invalidateQueries({ queryKey: ['order'] }); qc.invalidateQueries({ queryKey: ['today'] }); };
  const act = useMutation({
    mutationFn: (p: { o: Order; a: 'start' | 'finish' }) => api(`/tech/orders/${p.o.id}/${p.a}`, { method: 'POST' }),
    onSuccess: (_, p) => done(p.a === 'start' ? `开始打印${p.o.studentName}的${p.o.model.title}` : `${p.o.studentName}的打好了，已通知${p.o.creatorName ?? '老师'}`),
    onError: (e: any) => setToast({ m: e.message, ok: false }),
  });
  const c = q.data?.counts ?? {};
  const items = q.data?.items ?? [];
  const setTab = (v: string) => { sp.set('tab', v); sp.delete('id'); setSp(sp); };
  const open = (id: string | null) => { if (id) sp.set('id', id); else sp.delete('id'); setSp(sp); };
  const openResolve = async (o: Order) => { const d = await api<{ order: Order; issues: any[] }>(`/tech/orders/${o.id}`); setResolve({ ...d.order, issues: d.issues.filter((i) => i.status === 'OPEN'), failureText: o.failureCode ? `${humanFailure(o.failureCode)}${o.failureDetail ? `：${o.failureDetail}` : ''}` : null }); };
  return (
    <>
      <div className="spread" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div className="col" style={{ gap: 6 }}><h1 style={{ fontSize: 32, fontWeight: 900 }}>订单</h1><span className="note">老师帮学生兑换后马上出现在这里（积分已扣）：看清要做什么 → 下载模型手动打印 → 点「打好了」，老师会收到提醒去发给学生</span></div>
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`chip${tab === k ? ' on' : ''}`} style={{ height: 44, fontSize: 16 }} onClick={() => setTab(k)}>{l}{c[k] ? <span className={`pill ${k === 'problem' ? 'p-red' : k === 'new' ? 'p-gold' : 'p-sky'}`} style={{ marginLeft: 6, height: 24, fontSize: 13, padding: '0 8px' }}>{c[k]}</span> : null}</button>)}</div>
        <div style={{ position: 'relative', flex: 1, minWidth: 220 }}><label htmlFor="oq" className="sr">找订单</label><input id="oq" className="input" placeholder="学生名字、拼音首字母或订单号" value={kw} onChange={(e) => setKw(e.target.value)} style={{ paddingLeft: 48, background: '#fff', height: 46 }} /><span style={{ position: 'absolute', left: 14, top: 11, color: '#6E6E6E' }}><Icon n="search" /></span></div>
      </div>
      {q.isLoading ? <Loading /> : !items.length ? <Empty text={tab === 'new' ? '没有新订单。老师帮学生兑换后会出现在这里' : tab === 'problem' ? '没有问题，很好！' : '这里现在是空的'} /> : (
        <div className="col" style={{ gap: 12 }}>{items.map((o, i) => (
          <div key={o.id} className="card row" data-testid="order" style={{ padding: '14px 16px', gap: 14, flexWrap: 'wrap', cursor: 'pointer', borderColor: o.cancelRequested ? '#F4B9B4' : undefined }} onClick={() => open(o.id)}>
            <div style={{ width: 76 }}><HandleImg coverKey={o.model.coverKey} title={o.model.title} /></div>
            {o.seal && <SealPreview design={o.seal.design} size={60} tag={o.seal.fontTag} color={o.seal.colorHex} />}
            <div className="col" style={{ flex: 1, minWidth: 240, gap: 4 }}>
              <b style={{ fontSize: 19 }}>{o.studentName}<span className="note" style={{ fontSize: 14, marginLeft: 8 }}>{o.studentClasses ?? ''}</span></b>
              <span style={{ fontSize: 16, fontWeight: 800 }}>{o.model.title}{o.seal ? ` + 「${o.seal.text}」印章` : ''}{o.quantity > 1 ? ` × ${o.quantity} 套` : ''}</span>
              <span className="note row" style={{ gap: 6, fontSize: 14, flexWrap: 'wrap' }}>把手<Dot hex={o.model.colorHex} />{o.model.colorName}{o.seal && <>· 底座<Dot hex={o.seal.colorHex} />{o.seal.colorName}</>}<span>· {o.taskNo} · {o.creatorName ?? ''} {timeAgo(o.createdAt)}下单</span></span>
              {o.cancelRequested && <span className="err" style={{ fontSize: 14 }}>老师申请取消这单</span>}
              {o.failureCode && o.status === 'EXCEPTION' && <span className="err" style={{ fontSize: 14 }}>{humanFailure(o.failureCode)}{o.failureDetail ? `：${o.failureDetail}` : ''}</span>}
              {o.hasOpenIssue && <span className="err" style={{ fontSize: 14 }}>老师反馈了问题</span>}
            </div>
            <div className="row" style={{ gap: 8 }} onClick={(e) => e.stopPropagation()}>
              {['QUEUED', 'PREPARING', 'READY'].includes(o.status) && <button data-coach={i === 0 ? 'order-start' : undefined} className="btn btn-g" disabled={act.isPending} onClick={() => act.mutate({ o, a: 'start' })}><Icon n="play" s={20} />开始打印</button>}
              {['STARTING', 'PRINTING', 'PAUSED'].includes(o.status) && <><button className="btn btn-w btn-sm" onClick={() => setFail(o)}>没打好</button><button data-coach={i === 0 ? 'order-finish' : undefined} className="btn btn-g" disabled={act.isPending} onClick={() => act.mutate({ o, a: 'finish' })}><Icon n="check" s={20} w={3} />打好了</button></>}
              {o.status === 'COMPLETED' && !o.hasOpenIssue && <span className="pill p-bam">等老师发给学生</span>}
              {(o.status === 'EXCEPTION' || o.hasOpenIssue) && <button className="btn btn-b" onClick={() => openResolve(o)}>处理</button>}
              {['PICKED_UP', 'CANCELLED', 'CLOSED', 'REJECTED'].includes(o.status) && <AdminPill s={o.status} />}
              <button data-coach={i === 0 ? 'order-detail' : undefined} className="btn btn-w btn-sm" onClick={() => open(o.id)}>看详情</button>
            </div>
          </div>))}</div>
      )}
      <Coach id="k-orders" enabled={tab === 'new' && items.some((o) => o.status === 'QUEUED')} finishText="会处理订单了！" steps={[
        { target: 'order-detail', place: 'above', title: '先点「看详情」', text: '里面有模型文件下载、颜色、几套、印章刻什么字和尺寸。上机开始做了点「开始打印」，做完点「打好了」。', done: act.isSuccess || !!openId },
      ]} />
      {openId && <OrderDetail id={openId} onClose={() => open(null)} onFail={setFail} onResolve={openResolve} onDone={done} />}
      {fail && <FailDialog o={fail} onClose={() => setFail(null)} onDone={() => { setFail(null); open(null); done('已转到「有问题」，可以重打或退分'); }} />}
      {resolve && <Resolve t={resolve} onClose={() => setResolve(null)} onDone={(m) => { setResolve(null); open(null); done(m); }} />}
      {toast && <Toast msg={toast.m} ok={toast.ok} onDone={() => setToast(null)} />}
    </>
  );
}

function OrderDetail({ id, onClose, onFail, onResolve, onDone }: { id: string; onClose: () => void; onFail: (o: Order) => void; onResolve: (o: Order) => void; onDone: (m: string) => void }) {
  const q = useQuery({ queryKey: ['order', id], queryFn: () => api<{ order: Order; events: any[]; issues: any[] }>(`/tech/orders/${id}`) });
  const [err, setErr] = useState<string | null>(null), [cancel, setCancel] = useState(false);
  const act = useMutation({
    mutationFn: (a: 'start' | 'finish') => api(`/tech/orders/${id}/${a}`, { method: 'POST' }),
    onSuccess: (_, a) => { onDone(a === 'start' ? '开始打印了' : '打好了，已通知老师'); onClose(); }, onError: (e: any) => setErr(e.message),
  });
  const cancelOrder = useMutation({ mutationFn: () => api(`/tech/orders/${id}/cancel`, { body: { note: '技术员取消' } }), onSuccess: () => { onDone('订单取消了，积分已退回给学生'); onClose(); }, onError: (e: any) => setErr(e.message) });
  const decide = useMutation({ mutationFn: (decision: 'stop' | 'continue') => api(`/admin/tasks/${id}/cancel-request`, { body: { decision } }), onSuccess: (_, d) => { onDone(d === 'stop' ? '停下了，到「有问题」里退分' : '继续打，已告诉老师'); onClose(); }, onError: (e: any) => setErr(e.message) });
  if (!q.data) return <Modal label="订单详情" onClose={onClose}><Loading /></Modal>;
  const { order: o, events, issues } = q.data;
  const isNew = ['QUEUED', 'PREPARING', 'READY'].includes(o.status), printing = ['STARTING', 'PRINTING', 'PAUSED'].includes(o.status);
  const designFile = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(o.seal!.design, null, 2)], { type: 'application/json' })); a.download = `${o.taskNo}-印章-${o.seal!.text}.json`; a.click(); };
  const Row = ({ k, v }: { k: string; v: React.ReactNode }) => <div className="row" style={{ minHeight: 34, borderBottom: '1px solid #F1EEE9', gap: 12 }}><span className="note" style={{ width: 92, fontSize: 14, flex: 'none' }}>{k}</span><b style={{ fontSize: 15 }}>{v}</b></div>;
  return (
    <div className="modalbg" role="dialog" aria-modal="true" aria-label="订单详情" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card a-fade col" style={{ width: 'min(860px, 100%)', padding: 24, gap: 16, borderBottomWidth: 6, maxHeight: '92vh', overflow: 'auto' }}>
        <div className="spread" style={{ alignItems: 'flex-start' }}>
          <div className="row" style={{ gap: 12 }}><Avatar name={o.studentName} s={52} /><div className="col" style={{ gap: 2 }}><b style={{ fontSize: 24, fontWeight: 900 }}>{o.studentName}</b><span className="note" style={{ fontSize: 14 }}>{o.studentLogin}{o.studentClasses ? ` · ${o.studentClasses}` : ''} · {o.creatorName ?? ''}帮他兑换 · {new Date(o.createdAt).toLocaleString('zh-CN', { hour12: false })}</span></div></div>
          <div className="row" style={{ gap: 8 }}><AdminPill s={o.status} /><span className="note">{o.taskNo}</span><button className="iconbtn" aria-label="关闭" onClick={onClose}><Icon n="x" /></button></div>
        </div>
        <div className="card" style={{ padding: '12px 16px', background: '#F3FAFE', borderColor: '#BFE3F7' }}><b style={{ fontSize: 18, color: '#0B66A0' }}>要做：{orderSummary(o)}</b></div>
        {o.cancelRequested && printing && <div className="card col" style={{ padding: 14, gap: 10, background: '#FDE3E1', borderColor: '#F4B9B4' }}><b style={{ color: '#B42A22' }}>老师申请取消这单（学生不想要了）</b><div className="row"><button className="btn btn-r btn-sm" onClick={() => decide.mutate('stop')}>停下来，去退分</button><button className="btn btn-w btn-sm" onClick={() => decide.mutate('continue')}>已经快打完了，继续</button></div></div>}
        {o.status === 'EXCEPTION' && <div className="err">{humanFailure(o.failureCode)}{o.failureDetail ? `：${o.failureDetail}` : ''}</div>}
        {issues.filter((i) => i.status === 'OPEN').map((i) => <div key={i.id} className="err">{i.reporter}反馈：{i.description ?? i.type}</div>)}
        <div style={{ display: 'grid', gridTemplateColumns: o.seal ? 'repeat(auto-fit, minmax(300px, 1fr))' : '1fr', gap: 16 }}>
          <section className="card col" style={{ padding: 16, gap: 10 }}>
            <b className="big">① 把手</b>
            <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}><div style={{ width: 120, flex: 'none' }}><HandleImg coverKey={o.model.coverKey} title={o.model.title} /></div>
              <div className="col" style={{ flex: 1, gap: 0 }}><Row k="模型" v={o.model.title} /><Row k="颜色" v={<span className="row" style={{ gap: 6 }}><Dot hex={o.model.colorHex} />{o.model.colorName}</span>} /><Row k="数量" v={`${o.quantity} 个`} /></div></div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              {o.model.clipKey && <a className="btn btn-b btn-sm" href={dl(o.model.clipKey, `${o.model.title}-带卡扣${ext(o.model.clipKey)}`)}><Icon n="download" />下载（已加卡扣）</a>}
              {o.model.fileKey ? <a className={`btn ${o.model.clipKey ? 'btn-w' : 'btn-b'} btn-sm`} href={dl(o.model.fileKey, `${o.model.title}${ext(o.model.fileKey)}`)}><Icon n="download" />下载模型文件</a> : <span className="err">这个把手还没有上传文件</span>}
              {o.model.sourceUrl && <a className="btn btn-w btn-sm" href={o.model.sourceUrl} target="_blank" rel="noopener noreferrer">MakerWorld 原页面</a>}
            </div>
            {!o.model.clipKey && <p className="note" style={{ fontSize: 13 }}>这是上传的原始文件，底部还没有 QD18 卡扣。{o.seal ? '要和印章底座配在一起的，打印前在切片软件里加上卡扣。' : ''}</p>}
          </section>
          {o.seal && <section className="card col" style={{ padding: 16, gap: 10 }}>
            <b className="big">② 印章底座</b>
            <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}><div className="paper" style={{ padding: 10, borderRadius: 14, flex: 'none' }}><SealPreview design={o.seal.design} size={110} tag={o.seal.fontTag} color={o.seal.colorHex} /></div>
              <div className="col" style={{ flex: 1, gap: 0 }}><Row k="刻的字" v={<span style={{ fontSize: 20, letterSpacing: 4 }}>{o.seal.text}</span>} /><Row k="样子" v={o.seal.styleName} /><Row k="字" v={o.seal.engraving} /><Row k="颜色" v={<span className="row" style={{ gap: 6 }}><Dot hex={o.seal.colorHex} />{o.seal.colorName}</span>} /></div></div>
            <div className="col" style={{ gap: 0 }}><Row k="印面" v={`${o.seal.shape} ${o.seal.widthMm} × ${o.seal.heightMm} 毫米`} /><Row k="底座厚" v={`${o.seal.baseMm} 毫米 · 字高 ${o.seal.reliefMm} 毫米 · 边框 ${o.seal.borderMm} 毫米`} /><Row k="卡槽" v={o.seal.connector.toUpperCase()} /></div>
            <button className="btn btn-w btn-sm" style={{ alignSelf: 'flex-start' }} onClick={designFile}><Icon n="download" />下载印章设计文件</button>
            <p className="note" style={{ fontSize: 13 }}>预览是盖出来的样子（正字）。用「印章工坊」打开设计文件就能生成印章模型（会自动镜像）。</p>
          </section>}
        </div>
        <section className="col" style={{ gap: 6 }}>
          <span className="note row" style={{ gap: 6 }}><Coin s={16} />{o.pointsTotal} 分 · {o.captured ? '下单时已经扣了；还没开始做就取消会退回' : '还没扣（重打的订单不再扣分）'}</span>
          <details><summary className="link" style={{ cursor: 'pointer' }}>处理记录（{events.length}）</summary>
            <div className="col" style={{ gap: 4, marginTop: 8 }}>{events.map((e, k) => <span key={k} className="note" style={{ fontSize: 14 }}>{new Date(e.at).toLocaleString('zh-CN', { hour12: false })} · {e.actor ?? '系统'} · {e.toStatus ? ADMIN_STATUS_LABEL[e.toStatus as TaskStatus] : ''}{e.note ? `：${e.note}` : ''}</span>)}</div></details>
        </section>
        {err && <p className="err">{err}</p>}
        <div className="row" style={{ flexWrap: 'wrap', position: 'sticky', bottom: -24, background: '#fff', padding: '12px 0 0', borderTop: '2px solid #F1EEE9' }}>
          {isNew && <><button className="btn btn-g" style={{ flex: 2, minHeight: 56 }} disabled={act.isPending} onClick={() => act.mutate('start')}><Icon n="play" />开始打印</button>
            {cancel ? <button className="btn btn-r" style={{ flex: 1 }} disabled={cancelOrder.isPending} onClick={() => cancelOrder.mutate()}>确定取消，退回积分</button> : <button className="btn btn-w" style={{ flex: 1 }} onClick={() => setCancel(true)}>取消这单</button>}</>}
          {printing && <><button className="btn btn-g" style={{ flex: 2, minHeight: 56 }} disabled={act.isPending} onClick={() => act.mutate('finish')}><Icon n="check" w={3} />打好了</button><button className="btn btn-w" style={{ flex: 1 }} onClick={() => onFail(o)}>没打好</button></>}
          {o.status === 'COMPLETED' && <span className="note" style={{ flex: 1 }}>已经告诉老师了，老师（或门店）会在「发成品」交给学生</span>}
          {(o.status === 'EXCEPTION' || issues.some((i) => i.status === 'OPEN')) && <button className="btn btn-b" style={{ flex: 1 }} onClick={() => onResolve(o)}>处理问题（重打 / 退分）</button>}
          <button className="btn btn-w" style={{ flex: 1 }} onClick={onClose}>关上</button>
        </div>
      </div>
    </div>
  );
}

function FailDialog({ o, onClose, onDone }: { o: Order; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState(''), [err, setErr] = useState<string | null>(null);
  const go = useMutation({ mutationFn: () => api(`/tech/orders/${o.id}/fail`, { body: { note: note || undefined } }), onSuccess: onDone, onError: (e: any) => setErr(e.message) });
  const quick = ['翘边了', '断了', '字没印清楚', '颜色不对', '卡扣装不上'];
  return (
    <Modal label="没打好" onClose={onClose}>
      <h2 style={{ fontSize: 22, fontWeight: 900 }}>{o.studentName}的{o.model.title}没打好？</h2>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>{quick.map((x) => <button key={x} className={`chip${note === x ? ' on' : ''}`} onClick={() => setNote(x)}>{x}</button>)}</div>
      <div className="field"><label htmlFor="fn">哪里没打好（可以不填）</label><input id="fn" className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></div>
      {err && <p className="err">{err}</p>}
      <p className="note">会转到「有问题」，接着可以选：重新打印（不再扣分）、退回积分、或就这样结束。</p>
      <div className="row"><button className="btn btn-r" style={{ flex: 2 }} disabled={go.isPending} onClick={() => go.mutate()}>转到「有问题」</button><button className="btn btn-w" style={{ flex: 1 }} onClick={onClose}>算了</button></div>
    </Modal>
  );
}
