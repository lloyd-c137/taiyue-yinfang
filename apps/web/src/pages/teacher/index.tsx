import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SEAL_STYLES, SealDesign } from '@taiyue/shared';
import { api } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { Avatar, BrandBar, Coin, CoinFly, Empty, Feedback, FriendlyPill, HandleImg, Icon, Loading, Modal, SealPreview, Steps, Stepper, Swatches, Tabbar, Topbar, timeAgo } from '../../components/ui';
import { TaskView, itemName } from '../shared/TaskDetail';
import { useModels } from '../student/make';

export const TEACHER_TABS = [
  { to: '/t', icon: 'home', label: '工作台', end: true }, { to: '/t/points', icon: 'coins', label: '登分' },
  { to: '/t/print', icon: 'printer', label: '帮打印' }, { to: '/t/handout', icon: 'gift', label: '发成品' },
];

interface Student { id: string; login: string; name: string; py: string; available: number; classes: string | null }
const useClasses = () => useQuery({ queryKey: ['classes'], queryFn: () => api<{ items: { id: string; name: string; students: number }[] }>('/classes') });
const useStudents = (classId: string | null, q: string) => useQuery({ queryKey: ['students', classId, q], queryFn: () => api<{ items: Student[] }>(`/students?${new URLSearchParams({ ...(classId ? { classId } : {}), ...(q ? { q } : {}) })}`) });

export function TeacherHome() {
  const me = useMe();
  const tasks = useQuery({ queryKey: ['tasks', 'class'], queryFn: () => api<{ items: (TaskView & { studentName: string })[] }>('/tasks?limit=100') });
  const reviews = useQuery({ queryKey: ['reviews'], queryFn: () => api<{ items: TaskView[] }>('/reviews') });
  const all = tasks.data?.items ?? [];
  const ready = all.filter((t) => t.friendly === 'ready');
  const oops = all.filter((t) => t.friendly === 'oops');
  const active = all.filter((t) => ['print', 'queue', 'wait'].includes(t.friendly)).slice(0, 6);
  const hour = new Date().getHours();
  return (
    <div className="ty phone">
      <BrandBar right={<Link to="/t/me" className="pill p-sky" style={{ height: 36, fontSize: 15, textDecoration: 'none' }}>{me.displayName}</Link>} />
      <main className="page" style={{ gap: 14 }}>
        <h1 style={{ fontSize: 26, fontWeight: 900 }}>{me.displayName}老师，{hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好'}</h1>
        {(ready.length > 0 || (reviews.data?.items.length ?? 0) > 0) && <h2 className="sec">需要你做的</h2>}
        {ready.length > 0 && <Link to="/t/handout" className="card todo" style={{ textDecoration: 'none', color: '#3C3C3C', borderColor: '#F6D49A' }}><span className="n" style={{ background: '#FFF0D5', color: '#9A5200' }}>{ready.length}</span><b style={{ flex: 1, fontSize: 18 }}>件成品等着发给学生</b><span className="btn btn-sm" style={{ background: '#F29A1F', color: '#3C2600', boxShadow: '0 4px 0 #C77A0E' }}>去发</span></Link>}
        {(reviews.data?.items.length ?? 0) > 0 && <Link to="/t/reviews" className="card todo" style={{ textDecoration: 'none', color: '#3C3C3C', borderColor: '#D9C4F7' }}><span className="n" style={{ background: '#F1E8FD', color: '#6B3FB0' }}>{reviews.data!.items.length}</span><b style={{ flex: 1, fontSize: 18 }}>个打印要你同意</b><span className="btn btn-p btn-sm">去看</span></Link>}
        <div className="grid2" style={{ marginTop: 4 }}>
          <Link to="/t/points" className="btn btn-g" style={{ minHeight: 96, flexDirection: 'column', gap: 6, fontSize: 19 }}><Icon n="coins" s={32} />登分</Link>
          <Link to="/t/print" className="btn btn-b" style={{ minHeight: 96, flexDirection: 'column', gap: 6, fontSize: 19 }}><Icon n="printer" s={32} />帮学生打印</Link>
        </div>
        {oops.map((t) => <Link key={t.id} to={`/t/tasks/${t.id}`} className="card row" style={{ padding: '14px 16px', background: '#FDE3E1', borderColor: '#F4B9B4', color: '#B42A22', textDecoration: 'none' }}><Icon n="alert" s={26} /><b style={{ flex: 1, fontSize: 16 }}>{t.studentName}的{itemName(t)}没打好，管理员在处理</b></Link>)}
        <div className="spread"><h2 className="sec">本班在做的</h2><Link to="/t/tasks" className="link">全部 · 搜索</Link></div>
        {tasks.isLoading ? <Loading /> : active.length === 0 ? <p className="note">现在没有在做的</p> : active.map((t) => (
          <Link key={t.id} to={`/t/tasks/${t.id}`} className="row" style={{ minHeight: 62, borderBottom: '2px solid #F1EEE9', textDecoration: 'none', color: '#3C3C3C' }}>
            <Avatar name={t.studentName} /><div className="col" style={{ flex: 1, gap: 2 }}><b>{t.studentName}</b><span className="note" style={{ fontSize: 14 }}>{itemName(t)}{t.friendly === 'print' ? ` · ${t.progress}%` : ''}</span></div><FriendlyPill f={t.friendly} /></Link>
        ))}
      </main>
      <Tabbar items={TEACHER_TABS} />
    </div>
  );
}

export function TeacherTasks() {
  const [q, setQ] = useState('');
  const tasks = useQuery({ queryKey: ['tasks', 'search', q], queryFn: () => api<{ items: (TaskView & { studentName: string })[] }>(`/tasks?limit=100${q ? `&q=${encodeURIComponent(q)}` : ''}`) });
  return (
    <div className="ty phone">
      <Topbar title="打印进度" />
      <main className="page">
        <div style={{ position: 'relative' }}><label htmlFor="tq" className="sr">搜学生或任务号</label><input id="tq" className="input" placeholder="搜学生名字、拼音首字母或任务号" value={q} onChange={(e) => setQ(e.target.value)} style={{ paddingLeft: 46 }} /><span style={{ position: 'absolute', left: 14, top: 14, color: '#6E6E6E' }}><Icon n="search" /></span></div>
        {tasks.isLoading ? <Loading /> : !tasks.data?.items.length ? <Empty text="没找到" /> : tasks.data.items.map((t) => (
          <Link key={t.id} to={`/t/tasks/${t.id}`} className="row" style={{ minHeight: 66, borderBottom: '2px solid #F1EEE9', textDecoration: 'none', color: '#3C3C3C' }}>
            <Avatar name={t.studentName} /><div className="col" style={{ flex: 1, gap: 2 }}><b>{t.studentName}</b><span className="note" style={{ fontSize: 14 }}>{itemName(t)} · {timeAgo(t.createdAt)}</span></div><FriendlyPill f={t.friendly} /></Link>
        ))}
      </main>
      <Tabbar items={TEACHER_TABS} />
    </div>
  );
}

/** 选人（头像网格，点一下选中、再点取消）——登分与帮打印共用 */
function StudentPicker({ selected, onToggle, single }: { selected: string[]; onToggle: (s: Student) => void; single?: boolean }) {
  const classes = useClasses();
  const [cls, setCls] = useState<string | null>(null), [q, setQ] = useState(''), [search, setSearch] = useState(false);
  const classId = cls ?? classes.data?.items[0]?.id ?? null;
  const st = useStudents(q ? null : classId, q);
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="spread"><b className="big">① 点{single ? '一个' : ''}学生</b>
        <button className="iconbtn" aria-label="搜索学生" onClick={() => setSearch(!search)}><Icon n="search" /></button></div>
      {search && <input className="input" autoFocus placeholder="名字、学号或拼音首字母，如 lxy" value={q} onChange={(e) => setQ(e.target.value)} aria-label="搜索学生" />}
      {!q && (classes.data?.items.length ?? 0) > 1 && <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{classes.data!.items.map((c) => <button key={c.id} className={`chip${classId === c.id ? ' on' : ''}`} onClick={() => setCls(c.id)}>{c.name}</button>)}</div>}
      {st.isLoading ? <Loading /> : !st.data?.items.length ? <p className="note">{q ? '没找到这个学生' : '这个班还没有学生'}</p> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 2 }}>
          {st.data.items.map((s, i) => { const on = selected.includes(s.id); return (
            <button key={s.id} className={`pick${on ? ' on' : ''}`} aria-pressed={on} onClick={() => onToggle(s)}><Avatar name={s.name} i={i} s={52} />{s.name}
              <span className="note" style={{ fontSize: 13 }}>{s.available} 分</span>{on && <span className="tick"><Icon n="check" s={14} w={3.4} /></span>}</button>); })}
        </div>
      )}
    </div>
  );
}

export function TeacherPoints({ embedded = false }: { embedded?: boolean }) {
  const qc = useQueryClient();
  const [sel, setSel] = useState<Student[]>([]), [amt, setAmt] = useState(20), [reason, setReason] = useState('书写进步'), [deduct, setDeduct] = useState(false);
  const [res, setRes] = useState<any>(null), [err, setErr] = useState<string | null>(null), [fly, setFly] = useState<{ from: DOMRect; to: DOMRect } | null>(null);
  const tpl = useQuery({ queryKey: ['reasons'], queryFn: () => api<{ items: { id: string; direction: string; label: string; defaultAmount: number }[] }>('/reason-templates') });
  const quota = useQuery({ queryKey: ['quota'], queryFn: () => api<{ granted: number; limit: number }>('/points/quota'), enabled: !embedded });
  const btn = useRef<HTMLButtonElement>(null), target = useRef<HTMLSpanElement>(null);
  const reasons = (tpl.data?.items ?? []).filter((r) => r.direction === (deduct ? 'DEDUCT' : 'ADD'));
  const go = useMutation({
    mutationFn: () => api<{ total: number; results: { name: string; available: number }[] }>('/points/grants', { body: { studentIds: sel.map((s) => s.id), direction: deduct ? 'DEDUCT' : 'ADD', amount: amt, reason } }),
    onSuccess: (r) => {
      if (!deduct && btn.current && target.current) setFly({ from: btn.current.getBoundingClientRect(), to: target.current.getBoundingClientRect() });
      setRes(r); qc.invalidateQueries({ queryKey: ['students'] }); qc.invalidateQueries({ queryKey: ['quota'] });
    },
    onError: (e: any) => setErr(e.message),
  });
  const toggle = (s: Student) => setSel((x) => (x.some((y) => y.id === s.id) ? x.filter((y) => y.id !== s.id) : [...x, s]));
  const left = quota.data ? quota.data.limit - quota.data.granted : null;
  const label = sel.length === 0 ? '先点学生' : deduct ? `从 ${sel.length} 人各扣 ${amt} 分` : `给 ${sel.length} 人各加 ${amt} 分`;
  return (
    <div className="ty phone" style={deduct ? { boxShadow: '0 0 0 4px #F4B9B4' } : undefined}>
      <Topbar title={deduct ? '扣分' : '登分'} right={<span ref={target} className="pill p-gold" style={{ height: 34 }}><Coin s={18} />{embedded ? '' : left != null ? `今天还能发 ${left}` : ''}</span>} />
      <main className="page" style={{ gap: 12 }}>
        <StudentPicker selected={sel.map((s) => s.id)} onToggle={toggle} />
        <b className="big">② {deduct ? '扣多少' : '加多少'}</b>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 10 }}>
          {[5, 10, 20, 50].map((a) => <button key={a} className={`btn ${amt === a ? (deduct ? 'btn-r' : 'btn-g') : 'btn-w'}`} aria-pressed={amt === a} style={{ minHeight: 56, fontSize: 21, color: amt === a ? undefined : deduct ? '#B42A22' : '#2B6E1C' }} onClick={() => setAmt(a)}>{deduct ? '−' : '+'}{a}</button>)}
        </div>
        <b className="big">③ 为什么</b>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{reasons.map((r) => <button key={r.id} className={`chip${reason === r.label ? ' on' : ''}`} aria-pressed={reason === r.label} onClick={() => setReason(r.label)}>{r.label}</button>)}</div>
      </main>
      <div className="foot">
        <button ref={btn} className={`btn ${deduct ? 'btn-r' : 'btn-g'}`} style={{ width: '100%', minHeight: 58, fontSize: 20 }} disabled={!sel.length || !reason || go.isPending} onClick={() => go.mutate()}>{go.isPending ? '正在提交…' : label}</button>
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 6 }}>
          <button className="link" style={{ color: '#6E6E6E', fontSize: 15 }} onClick={() => { setDeduct(!deduct); setAmt(5); setReason(deduct ? '书写进步' : '作业没写完'); }}>{deduct ? '回到加分' : '需要扣分？'}</button></div>
      </div>
      {fly && <CoinFly from={fly.from} to={fly.to} onDone={() => setFly(null)} />}
      {res && <Feedback ok title={deduct ? '已扣分' : '太棒了！积分已到账'} sub={`${res.results.length} 位学生各 ${deduct ? '−' : '+'}${amt} 分`} button="继续" onClose={() => { setRes(null); setSel([]); }}>
        <div className="col" style={{ gap: 6, background: 'rgba(255,255,255,.6)', borderRadius: 14, padding: '10px 14px' }}>{res.results.map((r: any) => <div key={r.studentId} className="spread" style={{ fontWeight: 800 }}><span>{r.name}</span><span>现在 {r.available} 分</span></div>)}</div>
      </Feedback>}
      {err && <Feedback ok={false} title={deduct ? '扣不了' : '没加上'} sub={err} button="知道了" onClose={() => setErr(null)} />}
      {!embedded && <Tabbar items={TEACHER_TABS} />}
    </div>
  );
}

export function TeacherPrint() {
  const nav = useNavigate();
  const models = useModels();
  const [step, setStep] = useState(0), [stu, setStu] = useState<Student | null>(null), [handle, setHandle] = useState<string | null>(null), [design, setDesign] = useState<string | null | undefined>(undefined);
  const [hc, setHc] = useState('orange'), [bc, setBc] = useState('red'), [qty, setQty] = useState(1), [err, setErr] = useState<string | null>(null), [done, setDone] = useState<string | null>(null);
  const designs = useQuery({ queryKey: ['designs', stu?.id], queryFn: () => api<{ items: { id: string; name: string; design: SealDesign }[] }>(`/designs?studentId=${stu!.id}`), enabled: !!stu });
  const quote = useQuery({ queryKey: ['quote', stu?.id, handle, design, qty], queryFn: () => api<any>('/quotes', { body: { studentId: stu!.id, handleModelId: handle, baseDesignId: design ?? null, quantity: qty }, idem: false }), enabled: step === 3 && !!stu && !!handle });
  const submit = useMutation({
    mutationFn: () => api<{ id: string }>('/tasks', { body: { studentId: stu!.id, handleModelId: handle, handleColor: hc, baseDesignId: design ?? null, baseColor: design ? bc : null, quantity: qty, expectedTotal: quote.data.total } }),
    onSuccess: (r) => setDone(r.id), onError: (e: any) => { setErr(e.message); quote.refetch(); },
  });
  const m = models.data?.items.find((x) => x.id === handle);
  const d = designs.data?.items.find((x) => x.id === design);
  const names = ['学生', '把手', '底座', '颜色'];
  return (
    <div className="ty phone">
      <Topbar title="帮学生打印" onBack={() => (step ? setStep(step - 1) : nav('/t'))} />
      <main className="page" style={{ gap: 14 }}>
        <Steps names={names} cur={step} />
        {stu && step > 0 && <div className="card row" style={{ padding: '12px 14px' }}><Avatar name={stu.name} s={44} /><b style={{ flex: 1, fontSize: 17 }}>{stu.name}</b><span className="note">有 {stu.available} 分</span></div>}
        {step === 0 && <StudentPicker single selected={stu ? [stu.id] : []} onToggle={(s) => setStu(s)} />}
        {step === 1 && (models.isLoading ? <Loading /> : <div className="grid2">{models.data!.items.map((x) => (
          <button key={x.id} className={`pick${handle === x.id ? ' on' : ''}`} aria-pressed={handle === x.id} onClick={() => setHandle(x.id)} style={{ border: `2px solid ${handle === x.id ? '#7CC4EE' : '#E6E3DE'}`, borderBottomWidth: 4, background: handle === x.id ? '#E0F2FD' : '#fff' }}>
            <HandleImg coverKey={x.coverKey} title={x.title} /><b>{x.title}</b><span className="coin"><Coin s={16} />{x.price} 分</span></button>))}</div>)}
        {step === 2 && <div className="col">
          {designs.isLoading ? <Loading /> : designs.data!.items.map((x) => (
            <button key={x.id} className={`choice${design === x.id ? ' on' : ''}`} aria-pressed={design === x.id} onClick={() => setDesign(x.id)}><SealPreview design={x.design} size={56} tag={SEAL_STYLES.find((s) => s.id === x.design.style)?.fontTag} /><span style={{ flex: 1 }}>「{x.name}」底座<br /><span className="note" style={{ fontSize: 14 }}>{stu?.name}自己设计的</span></span></button>))}
          {designs.data && designs.data.items.length === 0 && <p className="note">{stu?.name}还没有设计过印章底座</p>}
          <button className={`choice${design === null ? ' on' : ''}`} aria-pressed={design === null} onClick={() => setDesign(null)}>不要底座，只打把手</button>
        </div>}
        {step === 3 && <>
          <div className="card row" style={{ padding: '12px 14px' }}><div style={{ width: 56 }}><HandleImg coverKey={m?.coverKey} title={m?.title ?? ''} /></div>{d && <SealPreview design={d.design} size={50} />}<b style={{ flex: 1 }}>{m?.title}{d ? ` +「${d.name}」底座` : ''}</b></div>
          <Swatches label="把手颜色" value={hc} onChange={setHc} ids={['orange', 'white', 'green', 'blue', 'red', 'black']} />
          {d && <Swatches label="底座颜色" value={bc} onChange={setBc} ids={['red', 'black', 'white', 'green']} />}
          <Stepper label="要几套" value={qty} onChange={setQty} max={4} />
          {quote.data && <p className="big">{stu?.name}有 {quote.data.available} 分，打印后剩 <span style={{ color: '#8A5D00' }}>{quote.data.after} 分</span></p>}
          <p className="note">老师帮打的不用等同意，直接排队</p>
        </>}
      </main>
      <div className="foot">
        {step < 3 ? <button className="btn btn-g" style={{ width: '100%' }} disabled={(step === 0 && !stu) || (step === 1 && !handle) || (step === 2 && design === undefined)} onClick={() => setStep(step + 1)}>下一步</button>
          : <button className="btn btn-g" style={{ width: '100%' }} disabled={!quote.data || !quote.data.enough || submit.isPending} onClick={() => submit.mutate()}>
            {!quote.data ? '正在算分…' : !quote.data.enough ? `${stu?.name}还差 ${quote.data.total - quote.data.available} 分` : `用${stu?.name}的 ${quote.data.total} 分打印`}</button>}
      </div>
      {done && <Feedback ok title="提交好了，直接排队" sub={`${stu?.name}的${m?.title}`} button="看进度" onClose={() => nav(`/t/tasks/${done}`)} />}
      {err && <Feedback ok={false} title="没提交成功" sub={err} button="知道了" onClose={() => setErr(null)} />}
    </div>
  );
}

export function Handout() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['tasks', 'ready'], queryFn: () => api<{ items: (TaskView & { studentName: string })[] }>('/tasks?status=COMPLETED') });
  const [sel, setSel] = useState<string[]>([]), [ok, setOk] = useState<number | null>(null), [err, setErr] = useState<string | null>(null), [confirm, setConfirm] = useState(false);
  const go = useMutation({ mutationFn: () => api<{ done: string[] }>('/pickups/confirm', { body: { taskIds: sel } }), onSuccess: (r) => { setConfirm(false); setOk(r.done.length); setSel([]); qc.invalidateQueries(); }, onError: (e: any) => { setConfirm(false); setErr(e.message); } });
  const items = q.data?.items ?? [];
  const chosen = items.filter((t) => sel.includes(t.id));
  return (
    <div className="ty phone">
      <Topbar title="发成品" back={false} />
      <main className="page">
        <p className="big">学生在你面前？点一下他的名字</p>
        {q.isLoading ? <Loading /> : items.length === 0 ? <Empty text="现在没有要发的成品" /> : items.map((t) => { const on = sel.includes(t.id); return (
          <button key={t.id} className={`choice${on ? ' on' : ''}`} aria-pressed={on} style={{ width: '100%', minHeight: 84 }} onClick={() => setSel((x) => (on ? x.filter((y) => y !== t.id) : [...x, t.id]))}>
            <Avatar name={t.studentName} s={48} /><span className="col" style={{ flex: 1, gap: 4 }}><span style={{ fontSize: 18 }}>{t.studentName}</span><span className="note" style={{ fontSize: 15, color: on ? '#0B66A0' : undefined }}>{itemName(t)}{t.quantity > 1 ? ` × ${t.quantity}` : ''}</span></span>
            <div style={{ width: 56 }}><HandleImg coverKey={t.handle.coverKey} title={t.handle.title} /></div>
            <span className={`check${on ? ' on' : ''}`} style={{ width: 30, height: 30 }}>{on && <Icon n="check" s={18} w={3.2} />}</span></button>); })}
      </main>
      <div className="foot"><button className="btn btn-g" style={{ width: '100%' }} disabled={!sel.length} onClick={() => setConfirm(true)}>{sel.length ? `已交给 ${sel.length} 位学生` : '先点学生'}</button></div>
      {confirm && <Modal label="确认交付" onClose={() => setConfirm(false)}>
        <h2 style={{ fontSize: 24, fontWeight: 900 }}>核对一下</h2>
        {chosen.map((t) => <div key={t.id} className="row"><Avatar name={t.studentName} /><b style={{ flex: 1 }}>{t.studentName}</b><span className="note">{itemName(t)}</span></div>)}
        {chosen.some((t) => t.base) && <div className="row" style={{ padding: '12px 14px', borderRadius: 14, background: '#FFF0D5', color: '#9A5200', fontWeight: 800 }}><Icon n="wrench" />有底座的先装好横销和卡簧（小零件别单独给孩子）</div>}
        <div className="row"><button className="btn btn-g" style={{ flex: 2 }} disabled={go.isPending} onClick={() => go.mutate()}>都交给他们了</button><button className="btn btn-w" style={{ flex: 1 }} onClick={() => setConfirm(false)}>再看看</button></div>
      </Modal>}
      {ok != null && <Feedback ok title={`发好了 ${ok} 件`} button="继续" onClose={() => setOk(null)} />}
      {err && <Feedback ok={false} title="没成功" sub={err} button="知道了" onClose={() => setErr(null)} />}
      <Tabbar items={TEACHER_TABS} />
    </div>
  );
}

export function Reviews() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['reviews'], queryFn: () => api<{ items: (TaskView & { studentName: string })[] }>('/reviews') });
  const [rej, setRej] = useState<string | null>(null), [reason, setReason] = useState(''), [msg, setMsg] = useState<string | null>(null);
  const act = useMutation({ mutationFn: (p: { id: string; decision: 'approve' | 'reject'; reason?: string }) => api(`/tasks/${p.id}/review`, { body: p }), onSuccess: (_, p) => { setRej(null); setReason(''); setMsg(p.decision === 'approve' ? '同意了，已排队' : '已告诉学生，积分退回了'); qc.invalidateQueries(); } });
  return (
    <div className="ty phone">
      <Topbar title="等我同意" />
      <main className="page">
        {q.isLoading ? <Loading /> : !q.data?.items.length ? <Empty text="没有要同意的" /> : q.data.items.map((t) => (
          <div key={t.id} className="card col" style={{ padding: 16 }}>
            <div className="row"><Avatar name={t.studentName} /><div className="col" style={{ flex: 1, gap: 2 }}><b>{t.studentName}</b><span className="note">{itemName(t)} · {t.pointsTotal} 分</span></div></div>
            <div className="row"><button className="btn btn-g" style={{ flex: 2 }} onClick={() => act.mutate({ id: t.id, decision: 'approve' })}>同意</button><button className="btn btn-wr" style={{ flex: 1 }} onClick={() => setRej(t.id)}>不同意</button></div>
          </div>))}
      </main>
      {rej && <Modal label="不同意的原因" onClose={() => setRej(null)}>
        <h2 style={{ fontSize: 22, fontWeight: 900 }}>写一句原因给学生</h2>
        <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="比如：这周先把作业补上" aria-label="原因" />
        <button className="btn btn-r" disabled={!reason.trim()} onClick={() => act.mutate({ id: rej, decision: 'reject', reason })}>不同意，退回积分</button>
      </Modal>}
      {msg && <Feedback ok title={msg} button="继续" onClose={() => setMsg(null)} />}
    </div>
  );
}

export { useMemo };
