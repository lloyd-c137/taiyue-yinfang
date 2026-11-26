import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SEAL_STYLES, SealDesign, MODEL_CATEGORIES, buildDesign, validateDesign, gradeMatches } from '@taiyue/shared';
import { api, ApiErr } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { Avatar, BrandBar, Coin, CoinFly, Confetti, Empty, Feedback, FriendlyPill, HandleImg, Icon, Loading, Modal, SealPreview, Steps, Stepper, Swatches, Tabbar, Topbar, fontStack, timeAgo } from '../../components/ui';
import { TaskView, itemName } from '../shared/TaskDetail';
import { Model, useFonts, useModels, pickFont, shortTitle, socialTag } from '../shared/catalog';
import { track, newFlowId } from '../../lib/track';
import { StudentProfile, useProfile } from '../shared/StudentProfile';
import { Coach, SlideArt, Welcome } from '../../components/onboarding';

export const TEACHER_TABS = [
  { to: '/t', icon: 'home', label: '工作台', end: true }, { to: '/t/points', icon: 'coins', label: '登分' },
  { to: '/t/print', icon: 'cube', label: '帮兑换' }, { to: '/t/handout', icon: 'gift', label: '发成品' }, { to: '/t/students', icon: 'users', label: '学生' },
];

interface Student { id: string; login: string; name: string; py: string; available: number; classes: string | null }
const useClasses = () => useQuery({ queryKey: ['classes'], queryFn: () => api<{ items: { id: string; name: string; students: number }[] }>('/classes') });
const useStudents = (classId: string | null, q: string) => useQuery({ queryKey: ['students', classId, q], queryFn: () => api<{ items: Student[] }>(`/students?${new URLSearchParams({ ...(classId ? { classId } : {}), ...(q ? { q } : {}) })}`) });

export function TeacherHome() {
  const me = useMe();
  const tasks = useQuery({ queryKey: ['tasks', 'class'], queryFn: () => api<{ items: (TaskView & { studentName: string })[] }>('/tasks?limit=100') });
  const all = tasks.data?.items ?? [];
  const ready = all.filter((t) => t.friendly === 'ready');
  const oops = all.filter((t) => t.friendly === 'oops');
  const active = all.filter((t) => ['print', 'queue', 'wait'].includes(t.friendly)).slice(0, 6);
  const hour = new Date().getHours();
  const nav = useNavigate();
  const noClass = !me.classes.some((c) => c.role === 'TEACHER');
  return (
    <div className="ty phone">
      <Welcome id="t-welcome" finish={{ primary: '带我登一次分（30 秒）', secondary: '我自己看看' }} onFinish={(go) => go && nav('/t/points')} slides={[
        { art: <SlideArt bg="#fff" fg="#D23B32" />, title: `欢迎，${me.displayName}老师！`, text: <>在这里只做三件事。<br />学生<b>不用登录</b>，都由你来点。</> },
        { art: <SlideArt icon="coins" bg="#E3F6DC" fg="#3E9F2B" />, title: '① 登分', text: <>学生表现好：点头像 → 点分数 → 点原因，<br />分就到账了。点错了能马上撤回。</> },
        { art: <SlideArt icon="cube" bg="#E0F2FD" fg="#1A8FD6" />, title: '② 帮学生兑换', text: <>学生攒够分来找你：挑把手 → 要不要刻印章 → 确认。<br />提交就<b>马上扣分</b>；还没开始做之前可以取消，分会退回。</> },
        { art: <SlideArt icon="gift" bg="#FFF0D5" fg="#C77A0E" />, title: '③ 发成品', text: <>做好了会提醒你。学生来了，<br />在「发成品」点他的名字，当面交给他。</> },
      ]} />
      <BrandBar right={<Link to="/t/me" className="pill p-sky" style={{ height: 36, fontSize: 15, textDecoration: 'none' }}>{me.displayName}</Link>} />
      <main className="page" style={{ gap: 14 }}>
        <h1 style={{ fontSize: 26, fontWeight: 900 }}>{me.displayName}老师，{hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好'}</h1>
        {noClass && <div className="card col" style={{ padding: 16, gap: 6, background: '#FFF6D6', borderColor: '#F3D98C' }}><b style={{ fontSize: 18, color: '#8A5D00' }}>你还没有分到班级</b><span style={{ fontSize: 15, fontWeight: 700, color: '#8A5D00' }}>请管理员在「账号和设置 → 账号」里点你的名字，把你加到班里。加好后回到这页就能看到学生。</span></div>}
        {ready.length > 0 && <h2 className="sec">需要你做的</h2>}
        {ready.length > 0 && <Link to="/t/handout" className="card todo" style={{ textDecoration: 'none', color: '#3C3C3C', borderColor: '#F6D49A' }}><span className="n" style={{ background: '#FFF0D5', color: '#9A5200' }}>{ready.length}</span><b style={{ flex: 1, fontSize: 18 }}>件成品等着发给学生</b><span className="btn btn-sm" style={{ background: '#F29A1F', color: '#3C2600', boxShadow: '0 4px 0 #C77A0E' }}>去发</span></Link>}
        <div className="grid2" style={{ marginTop: 4 }}>
          <Link to="/t/points" className="btn btn-g" style={{ minHeight: 96, flexDirection: 'column', gap: 6, fontSize: 19 }}><Icon n="coins" s={32} />登分</Link>
          <Link to="/t/print" className="btn btn-b" style={{ minHeight: 96, flexDirection: 'column', gap: 6, fontSize: 19 }}><Icon n="cube" s={32} />帮学生兑换</Link>
        </div>
        <p className="note" style={{ fontSize: 15 }}>学生不用登录：想兑换模型的同学来找你，你帮他挑、帮他下单，做好后在「发成品」交给他。</p>
        {oops.map((t) => <Link key={t.id} to={`/t/tasks/${t.id}`} className="card row" style={{ padding: '14px 16px', background: '#FDE3E1', borderColor: '#F4B9B4', color: '#B42A22', textDecoration: 'none' }}><Icon n="alert" s={26} /><b style={{ flex: 1, fontSize: 16 }}>{t.studentName}的{itemName(t)}出了点问题，管理员在处理</b></Link>)}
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
      <Topbar title="兑换进度" />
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

/** 选人（头像网格，点一下选中、再点取消）——登分与帮兑换共用 */
function StudentPicker({ selected, onToggle, single, onSetMany }: { selected: string[]; onToggle: (s: Student) => void; single?: boolean; onSetMany?: (list: Student[], on: boolean) => void }) {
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
      {!single && onSetMany && !!st.data?.items.length && (() => { const list = st.data.items; const allOn = list.every((s) => selected.includes(s.id)); return (
        <button className="link" style={{ alignSelf: 'flex-start', fontSize: 15 }} onClick={() => onSetMany(list, !allOn)}>{allOn ? '全不选' : `全选${q ? '搜到的' : '这个班'}（${list.length} 人）`}</button>); })()}
      {st.isLoading ? <Loading /> : !st.data?.items.length ? <p className="note">{q ? '没找到这个学生' : '这个班还没有学生'}</p> : (
        <div data-coach="picker" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 2 }}>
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
  const [sp] = useSearchParams();
  const [sel, setSel] = useState<Student[]>([]), [amt, setAmt] = useState(20), [custom, setCustom] = useState(''), [reason, setReason] = useState('书写进步'), [deduct, setDeduct] = useState(false);
  const pre = useProfile(sp.get('s'));
  useEffect(() => { const s = pre.data?.student; if (s) setSel((x) => (x.length ? x : [{ id: s.id, login: s.login, name: s.name, py: '', available: s.available, classes: s.classes }])); }, [pre.data?.student.id]);
  const [undone, setUndone] = useState(false), [touched, setTouched] = useState({ amt: false, reason: false });
  const [res, setRes] = useState<any>(null), [err, setErr] = useState<string | null>(null), [fly, setFly] = useState<{ from: DOMRect; to: DOMRect } | null>(null);
  const tpl = useQuery({ queryKey: ['reasons'], queryFn: () => api<{ items: { id: string; direction: string; label: string; defaultAmount: number }[] }>('/reason-templates') });
  const quota = useQuery({ queryKey: ['quota'], queryFn: () => api<{ granted: number; limit: number }>('/points/quota'), enabled: !embedded });
  const btn = useRef<HTMLButtonElement>(null), target = useRef<HTMLSpanElement>(null);
  const reasons = (tpl.data?.items ?? []).filter((r) => r.direction === (deduct ? 'DEDUCT' : 'ADD'));
  const go = useMutation({
    mutationFn: () => api<{ total: number; results: { name: string; available: number }[] }>('/points/grants', { body: { studentIds: sel.map((s) => s.id), direction: deduct ? 'DEDUCT' : 'ADD', amount: amt, reason } }),
    onSuccess: (r) => {
      if (!deduct && btn.current && target.current) setFly({ from: btn.current.getBoundingClientRect(), to: target.current.getBoundingClientRect() });
      setRes(r); setUndone(false); qc.invalidateQueries({ queryKey: ['students'] }); qc.invalidateQueries({ queryKey: ['quota'] }); qc.invalidateQueries({ queryKey: ['student'] });
    },
    onError: (e: any) => setErr(e.message),
  });
  const undo = useMutation({
    mutationFn: () => api(`/points/grants/${res.batchId}/undo`, { method: 'POST' }),
    onSuccess: () => { setUndone(true); qc.invalidateQueries({ queryKey: ['students'] }); qc.invalidateQueries({ queryKey: ['quota'] }); qc.invalidateQueries({ queryKey: ['student'] }); },
    onError: (e: any) => { setRes(null); setErr(e.message); },
  });
  const setMany = (list: Student[], on: boolean) => setSel((x) => (on ? [...x, ...list.filter((s) => !x.some((y) => y.id === s.id))] : x.filter((y) => !list.some((s) => s.id === y.id))));
  const toggle = (s: Student) => setSel((x) => (x.some((y) => y.id === s.id) ? x.filter((y) => y.id !== s.id) : [...x, s]));
  const left = quota.data ? quota.data.limit - quota.data.granted : null;
  const PRESETS = [5, 10, 20, 50];
  const customOn = !PRESETS.includes(amt) || custom !== '';
  const amtOk = Number.isInteger(amt) && amt >= 1 && amt <= 500;
  const label = sel.length === 0 ? '先点学生' : deduct ? `从 ${sel.length} 人各扣 ${amt} 分` : `给 ${sel.length} 人各加 ${amt} 分`;
  return (
    <div className="ty phone" style={deduct ? { boxShadow: '0 0 0 4px #F4B9B4' } : undefined}>
      <Topbar title={deduct ? '扣分' : '登分'} right={<span ref={target} className="pill p-gold" style={{ height: 34 }}><Coin s={18} />{embedded ? '' : left != null ? `今天还能发 ${left}` : ''}</span>} />
      <main className="page" style={{ gap: 12 }}>
        <StudentPicker selected={sel.map((s) => s.id)} onToggle={toggle} onSetMany={setMany} />
        {sel.length > 0 && <div className="row" style={{ flexWrap: 'wrap', gap: 6 }} aria-label="已选的学生">{sel.map((s) => <button key={s.id} className="chip on" style={{ height: 34, fontSize: 14 }} onClick={() => toggle(s)} aria-label={`取消选择${s.name}`}>{s.name}<Icon n="x" s={14} w={3} /></button>)}</div>}
        <b className="big">② {deduct ? '扣多少' : '加多少'}</b>
        <div data-coach="amount" onClick={() => setTouched((t) => ({ ...t, amt: true }))} style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0,1fr))', gap: 8 }}>
          {PRESETS.map((a) => { const on = amt === a && !customOn; return <button key={a} className={`btn ${on ? (deduct ? 'btn-r' : 'btn-g') : 'btn-w'}`} aria-pressed={on} style={{ minHeight: 56, fontSize: 20, padding: 0, color: on ? undefined : deduct ? '#B42A22' : '#2B6E1C' }} onClick={() => { setAmt(a); setCustom(''); }}>{deduct ? '−' : '+'}{a}</button>; })}
          <input className="input" inputMode="numeric" aria-label="其他分数" placeholder="其他" value={custom}
            onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 3); setCustom(v); setAmt(v ? Number(v) : 20); }}
            style={{ height: 56, padding: 0, textAlign: 'center', fontSize: 19, fontWeight: 900, borderColor: custom ? (deduct ? '#F4B9B4' : '#BFE6B2') : undefined, background: custom ? (deduct ? '#FDE3E1' : '#E3F6DC') : '#fff' }} />
        </div>
        {custom && !amtOk && <p className="err">一次 1 到 500 分</p>}
        <b className="big">③ 为什么</b>
        <div data-coach="reason" onClick={() => setTouched((t) => ({ ...t, reason: true }))} className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{reasons.map((r) => <button key={r.id} className={`chip${reason === r.label ? ' on' : ''}`} aria-pressed={reason === r.label} onClick={() => setReason(r.label)}>{r.label}</button>)}</div>
      </main>
      <div className="foot">
        <button ref={btn} data-coach="submit" className={`btn ${deduct ? 'btn-r' : 'btn-g'}`} style={{ width: '100%', minHeight: 58, fontSize: 20 }} disabled={!sel.length || !reason || !amtOk || go.isPending} onClick={() => go.mutate()}>{go.isPending ? '正在提交…' : label}</button>
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 6 }}>
          <button className="link" style={{ color: '#6E6E6E', fontSize: 15 }} onClick={() => { setDeduct(!deduct); setAmt(deduct ? 20 : 5); setCustom(''); setReason(deduct ? '书写进步' : '作业没写完'); }}>{deduct ? '回到加分' : '需要扣分？'}</button></div>
      </div>
      <Coach id="t-grant" enabled={!embedded && !deduct} finishText="学会登分了！以后每节课都这样点" steps={[
        { target: 'picker', title: '① 点学生的头像', text: '可以点好几个，一起加分。再点一下就取消。', done: sel.length > 0 },
        { target: 'amount', title: '② 点要加多少分', text: '也可以在「其他」里自己填。', done: touched.amt },
        { target: 'reason', title: '③ 点一个原因', text: '会记在学生的积分记录里，一看就明白。', done: touched.reason },
        { target: 'submit', title: '④ 点绿色按钮，分就到账了', text: '按钮上写着给谁加多少。点错了，下一步就能撤回。', done: !!res },
      ]} />
      {fly && <CoinFly from={fly.from} to={fly.to} onDone={() => setFly(null)} />}
      {res && !undone && <Feedback ok title={deduct ? '已扣分' : '太棒了！积分已到账'} sub={`${res.results.length} 位学生各 ${deduct ? '−' : '+'}${amt} 分`} button="继续" onClose={() => { setRes(null); setSel([]); setCustom(''); }}>
        <div className="col" style={{ gap: 6, background: 'rgba(255,255,255,.6)', borderRadius: 14, padding: '10px 14px', maxHeight: 220, overflowY: 'auto' }}>{res.results.map((r: any) => <div key={r.studentId} className="spread" style={{ fontWeight: 800 }}><span>{r.name}</span><span>现在 {r.available} 分</span></div>)}</div>
        <button className="link" style={{ alignSelf: 'center', color: '#5A5A5A', fontSize: 15 }} disabled={undo.isPending} onClick={() => undo.mutate()}>{undo.isPending ? '正在撤回…' : '点错了？撤回这次'}</button>
      </Feedback>}
      {res && undone && <Feedback ok title="撤回好了" sub="这次登的分已经收回，可以重新登" button="知道了" onClose={() => { setRes(null); setUndone(false); }} />}
      {err && <Feedback ok={false} title={deduct ? '扣不了' : '没加上'} sub={err} button="知道了" onClose={() => setErr(null)} />}
      {!embedded && <Tabbar items={TEACHER_TABS} />}
    </div>
  );
}

const GRADE_KEY = 'taiyue.grade';
const PAGE = 40;

/** 挑把手：先按年级、再按分类，也可以直接搜名字 */
function HandlePicker({ value, onChange, available, studentId, flow }: { value: string | null; onChange: (m: Model) => void; available: number; studentId: string; flow: string }) {
  const models = useModels(false, studentId);
  const [grade, setGrade] = useState<'LOW' | 'HIGH' | 'ALL'>(() => (localStorage.getItem(GRADE_KEY) as any) || 'ALL');
  const [cat, setCat] = useState('全部'), [q, setQ] = useState(''), [shown, setShown] = useState(PAGE), [sort, setSort] = useState<'hot' | 'rating'>('hot');
  const all = models.data?.items ?? [];
  const inGrade = all.filter((m) => gradeMatches(m.gradeBand, grade));
  const cats = MODEL_CATEGORIES.filter((c) => inGrade.some((m) => m.category === c));
  const kw = q.trim().toLowerCase();
  const filtered = inGrade.filter((m) => (cat === '全部' || m.category === cat) && (!kw || m.title.toLowerCase().includes(kw)));
  // 热门：同班换过的人多 → 近 30 天换得多 → 原清单评分；评分高：原清单顺序
  const items = sort === 'hot' ? [...filtered].sort((x, y) => (y.classmates - x.classmates) || (y.popular30 - x.popular30) || ((x.sourceRank ?? 9999) - (y.sourceRank ?? 9999))) : filtered;
  const ev = { sessionId: flow, studentId };
  useEffect(() => { if (models.data) track('shop_open', { ...ev, props: { grade, listed: all.length, withSocial: all.filter((m) => socialTag(m).tag !== 'none').length } }); }, [!!models.data]);
  useEffect(() => { if (!kw) return; const t = setTimeout(() => track('shop_search', { ...ev, props: { q: kw.slice(0, 40), results: items.length } }), 800); return () => clearTimeout(t); }, [kw]);
  const setG = (g: 'LOW' | 'HIGH' | 'ALL') => { setGrade(g); setCat('全部'); setShown(PAGE); track('shop_filter', { ...ev, props: { kind: 'grade', value: g } }); try { localStorage.setItem(GRADE_KEY, g); } catch { /* 隐私模式 */ } };
  if (models.isLoading) return <Loading />;
  if (!all.length) return <Empty text="把手库还是空的。管理员给模型补上文件后，这里就会出现" />;
  const mates = sort === 'hot' && !kw && cat === '全部' ? items.filter((m) => m.classmates > 0).length : 0;
  return (
    <div className="col" style={{ gap: 10 }}>
      <div data-coach="handles" className="row" style={{ gap: 8 }} role="tablist" aria-label="年级">
        {([['LOW', '1-2年级'], ['HIGH', '4-6年级'], ['ALL', '全部']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={grade === k} className={`chip${grade === k ? ' on' : ''}`} style={{ flex: 1, height: 44, fontSize: 16 }} onClick={() => setG(k)}>{l}</button>)}
      </div>
      <div style={{ position: 'relative' }}><label htmlFor="hq" className="sr">搜把手</label><input id="hq" className="input" placeholder="搜名字，比如：猫、恐龙、火箭" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} style={{ paddingLeft: 46, height: 52 }} /><span style={{ position: 'absolute', left: 14, top: 13, color: '#6E6E6E' }}><Icon n="search" /></span></div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {([['hot', '大家都在换'], ['rating', '评分高']] as const).map(([k, l]) => <button key={k} className={`chip${sort === k ? ' on' : ''}`} aria-pressed={sort === k} onClick={() => { setSort(k); setShown(PAGE); track('shop_filter', { ...ev, props: { kind: 'sort', value: k } }); }}>{l}</button>)}
        {cats.length > 1 && <span style={{ width: 1, background: '#E6E3DE', alignSelf: 'stretch' }} />}
        {cats.length > 1 && ['全部', ...cats].map((c) => <button key={c} className={`chip${cat === c ? ' on' : ''}`} aria-pressed={cat === c} onClick={() => { setCat(c); setShown(PAGE); track('shop_filter', { ...ev, props: { kind: 'category', value: c } }); }}>{c}</button>)}
      </div>
      {mates > 0 && <p className="note" style={{ fontSize: 15, color: '#2B6E1C', fontWeight: 800 }}>前面 {mates} 个是同班同学最近换过的</p>}
      {items.length === 0 ? <p className="note">{kw ? '没找到，换个字试试' : '这一类还没有能兑换的把手'}</p> : (
        <div className="grid2">{items.slice(0, shown).map((x, i) => { const on = value === x.id; const short = shortTitle(x.title); const st = socialTag(x); return (
          <button key={x.id} className={`pick${on ? ' on' : ''}`} aria-pressed={on} title={x.title}
            onClick={() => { onChange(x); track('model_pick', { ...ev, modelId: x.id, props: { position: i + 1, tag: st.tag, sort, price: x.price, affordable: x.price <= available, classmates: x.classmates, popular30: x.popular30 } }); }}
            style={{ border: `2px solid ${on ? '#7CC4EE' : '#E6E3DE'}`, borderBottomWidth: 4, background: on ? '#E0F2FD' : '#fff', padding: '10px 8px' }}>
            <span style={{ position: 'relative', width: '100%' }}>
              <HandleImg coverKey={x.coverKey} title={short} />
              {st.text && <span className={`pill ${st.tag === 'classmates' ? 'p-bam' : st.tag === 'hot' ? 'p-red' : 'p-gold'}`} style={{ position: 'absolute', left: 6, bottom: 6, fontSize: 12, padding: '2px 8px' }}>{st.tag === 'hot' && <Icon n="flame" s={12} />}{st.text}</span>}
            </span>
            <b className="clamp2" style={{ fontSize: 16 }}>{short}</b>
            {x.price > available ? <span className="note" style={{ fontSize: 14 }}>还差 {x.price - available} 分</span> : <span className="coin"><Coin s={16} />{x.price} 分</span>}
            {x.mine > 0 && <span className="note" style={{ fontSize: 13 }}>他换过 {x.mine} 次</span>}
            {on && <span className="tick"><Icon n="check" s={14} w={3.4} /></span>}</button>); })}</div>)}
      {items.length > shown && <button className="btn btn-w" onClick={() => { setShown(shown + PAGE); track('shop_more', { ...ev, props: { shown: shown + PAGE } }); }}>再看 {Math.min(PAGE, items.length - shown)} 个（还有 {items.length - shown} 个）</button>}
    </div>
  );
}

type BaseChoice = { kind: 'none' } | { kind: 'old'; id: string } | { kind: 'new' } | null;

export function TeacherPrint() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [flow] = useState(newFlowId);
  const [sp] = useSearchParams();
  const [stuId, setStuId] = useState<string | null>(null);
  const models = useModels(false, stuId);
  const pre = useProfile(sp.get('s'));
  const fonts = useFonts();
  const [step, setStep] = useState(0), [stu, setStu] = useState<Student | null>(null), [handle, setHandle] = useState<string | null>(null), [base, setBase] = useState<BaseChoice>(null);
  const [text, setText] = useState(''), [styleId, setStyleId] = useState<string | null>(null), [design, setDesign] = useState<string | null>(null);
  const [hc, setHc] = useState('orange'), [bc, setBc] = useState('red'), [qty, setQty] = useState(1), [err, setErr] = useState<string | null>(null), [done, setDone] = useState<string | null>(null);
  const designs = useQuery({ queryKey: ['designs', stu?.id], queryFn: () => api<{ items: { id: string; name: string; design: SealDesign }[] }>(`/designs?studentId=${stu!.id}`), enabled: !!stu });
  const quote = useQuery({ queryKey: ['quote', stu?.id, handle, design, qty], queryFn: () => api<any>('/quotes', { body: { studentId: stu!.id, handleModelId: handle, baseDesignId: design, quantity: qty }, idem: false }), enabled: step === 3 && !!stu && !!handle });
  const textOk = [...text].length >= 1 && [...text].length <= 4 && /^[㐀-鿿豈-﫿]+$/.test(text);
  const saveDesign = useMutation({
    mutationFn: async () => {
      const style = SEAL_STYLES.find((s) => s.id === styleId)!;
      const font = pickFont(fonts.data?.items, style.fontTag);
      if (!font) throw new ApiErr(0, 'NO_FONT', '店里还没准备好字体');
      const d = buildDesign(text, style, font.id);
      const v = validateDesign(d); if (v) throw new ApiErr(0, 'BAD', v);
      return api<{ id: string }>('/designs', { body: { studentId: stu!.id, name: text, design: d } });
    },
    onSuccess: (r) => { setDesign(r.id); qc.invalidateQueries({ queryKey: ['designs', stu?.id] }); setStep(3); },
    onError: (e: any) => setErr(e.message),
  });
  const submit = useMutation({
    mutationFn: () => api<{ id: string }>('/tasks', { body: { studentId: stu!.id, handleModelId: handle, handleColor: hc, baseDesignId: design, baseColor: design ? bc : null, quantity: qty, expectedTotal: quote.data.total } }),
    onSuccess: (r) => { setDone(r.id); track('redeem_submit', { sessionId: flow, studentId: stu?.id, modelId: handle ?? undefined, props: { total: quote.data.total, withBase: !!design, qty, taskId: r.id } }); qc.invalidateQueries({ queryKey: ['students'] }); qc.invalidateQueries({ queryKey: ['tasks'] }); qc.invalidateQueries({ queryKey: ['models'] }); },
    onError: (e: any) => { setErr(e.message); track('redeem_fail', { sessionId: flow, studentId: stu?.id, modelId: handle ?? undefined, props: { code: e.code ?? 'ERROR' } }); quote.refetch(); },
  });
  const m = models.data?.items.find((x) => x.id === handle);
  const d = designs.data?.items.find((x) => x.id === design);
  const noFonts = !!fonts.data && fonts.data.items.length === 0;
  const nameHint = stu ? (stu.name.length > 1 && stu.name.length <= 3 ? stu.name.slice(-2) : stu.name.slice(0, 4)) : '';
  useEffect(() => {
    if (step === 2) track('base_step', { sessionId: flow, studentId: stu?.id, modelId: handle ?? undefined });
    if (step === 3) track('confirm_view', { sessionId: flow, studentId: stu?.id, modelId: handle ?? undefined, props: { withBase: !!design } });
  }, [step]);
  const next = () => {
    if (step === 2) {
      if (base) track('base_choice', { sessionId: flow, studentId: stu?.id, props: { choice: base.kind } });
      if (base?.kind === 'new') return saveDesign.mutate();
      setDesign(base?.kind === 'old' ? base.id : null);
    }
    setStep(step + 1);
  };
  useEffect(() => { const s = pre.data?.student; if (s && !stu) { setStu({ id: s.id, login: s.login, name: s.name, py: '', available: s.available, classes: s.classes }); setStuId(s.id); setStep(1); } }, [pre.data?.student.id]);
  const canNext = (step === 0 && !!stu) || (step === 1 && !!handle) || (step === 2 && !!base && (base.kind !== 'new' || (textOk && !!styleId)));
  return (
    <div className="ty phone">
      <Topbar title="帮学生兑换" onBack={() => { track('flow_back', { sessionId: flow, studentId: stu?.id, props: { fromStep: step } }); if (step) setStep(step - 1); else nav('/t'); }} />
      <main className="page" style={{ gap: 14 }}>
        <Steps names={['学生', '把手', '底座', '确认']} cur={step} />
        {stu && step > 0 && <div className="card row" style={{ padding: '12px 14px' }}><Avatar name={stu.name} s={44} /><b style={{ flex: 1, fontSize: 17 }}>{stu.name}</b><span className="note">有 {stu.available} 分</span></div>}
        {step === 0 && <StudentPicker single selected={stu ? [stu.id] : []} onToggle={(s) => { setStu(s); setStuId(s.id); setBase(null); setDesign(null); setText(''); }} />}
        {step === 1 && stu && <HandlePicker value={handle} onChange={(x) => setHandle(x.id)} available={stu.available} studentId={stu.id} flow={flow} />}
        {step === 2 && <div className="col" data-coach="base">
          <b className="big">要不要配一个印章底座？</b>
          <button className={`choice${base?.kind === 'none' ? ' on' : ''}`} aria-pressed={base?.kind === 'none'} onClick={() => setBase({ kind: 'none' })}>不要底座，只打把手</button>
          {designs.data?.items.map((x) => { const on = base?.kind === 'old' && base.id === x.id; return (
            <button key={x.id} className={`choice${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setBase({ kind: 'old', id: x.id })}><SealPreview design={x.design} size={56} tag={SEAL_STYLES.find((s) => s.id === x.design.style)?.fontTag} /><span style={{ flex: 1 }}>用以前刻过的「{x.name}」</span></button>); })}
          <button className={`choice${base?.kind === 'new' ? ' on' : ''}`} aria-pressed={base?.kind === 'new'} disabled={noFonts} onClick={() => { setBase({ kind: 'new' }); if (!text) setText(nameHint); }}>
            {noFonts ? '刻一个新印章（店里还没准备好字体）' : '刻一个新印章'}</button>
          {base?.kind === 'new' && <div className="card col" style={{ padding: 14, gap: 12 }}>
            <label htmlFor="stxt" className="lbl">刻什么字（1 到 4 个汉字）</label>
            <input id="stxt" className="input" value={text} maxLength={4} onChange={(e) => setText(e.target.value.replace(/\s/g, '').slice(0, 4))} style={{ height: 66, fontSize: 34, textAlign: 'center', letterSpacing: 12, fontFamily: fontStack('楷') }} />
            {text && !textOk && <p className="err">只能是汉字，最多 4 个</p>}
            <span className="lbl">挑一个样子</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 6 }}>
              {SEAL_STYLES.map((st) => { const on = styleId === st.id; const font = pickFont(fonts.data?.items, st.fontTag); return (
                <button key={st.id} className={`pick${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setStyleId(st.id)}><SealPreview design={buildDesign(textOk ? text : '印', st, font?.id ?? 'x')} size={80} tag={st.fontTag} />{st.name}{on && <span className="tick"><Icon n="check" s={14} w={3.4} /></span>}</button>); })}
            </div>
            <p className="note" style={{ fontSize: 14 }}>红字 = 盖出来字是红的；白字 = 盖出来底是红的</p>
          </div>}
        </div>}
        {step === 3 && <>
          <div className="paper row" style={{ borderRadius: 18, padding: '12px 14px', gap: 14 }}><div style={{ width: 72 }}><HandleImg coverKey={m?.coverKey} title={m?.title ?? ''} /></div>{d && <><span style={{ fontSize: 24, fontWeight: 900, color: '#6E6E6E' }}>+</span><SealPreview design={d.design} size={60} /></>}<b style={{ flex: 1 }}>{m ? shortTitle(m.title) : ''}{d ? ` +「${d.name}」底座` : ''}</b></div>
          <Swatches label="把手颜色" value={hc} onChange={setHc} ids={['orange', 'white', 'green', 'blue', 'red', 'black']} />
          {d && <Swatches label="底座颜色" value={bc} onChange={setBc} ids={['red', 'black', 'white', 'green']} />}
          <Stepper label="要几套" value={qty} onChange={setQty} max={4} />
          {quote.data && (quote.data.enough
            ? <p className="big">{stu?.name}有 {quote.data.available} 分，兑换后剩 <span style={{ color: '#8A5D00' }}>{quote.data.after} 分</span></p>
            : <p className="big">{stu?.name}有 {quote.data.available} 分，这个要 {quote.data.total} 分，<span style={{ color: '#B42A22' }}>还差 {quote.data.total - quote.data.available} 分</span>。可以先登分，或换个小一点的</p>)}
          <p className="note">提交后马上扣分；还没开始做之前可以取消，分会退回</p>
        </>}
      </main>
      <div className="foot">
        {step < 3 ? <button className="btn btn-g" style={{ width: '100%' }} disabled={!canNext || saveDesign.isPending} onClick={next}>{saveDesign.isPending ? '正在保存印章…' : step === 1 && m ? `就要${shortTitle(m.title)}` : '下一步'}</button>
          : <button data-coach="submit" className="btn btn-g" style={{ width: '100%' }} disabled={!quote.data || !quote.data.enough || submit.isPending} onClick={() => submit.mutate()}>
            {!quote.data ? '正在算分…' : !quote.data.enough ? `${stu?.name}还差 ${quote.data.total - quote.data.available} 分` : submit.isPending ? '正在提交…' : `用${stu?.name}的 ${quote.data.total} 分兑换`}</button>}
      </div>
      <Coach id="t-redeem" finishText="学会帮学生兑换了！" steps={[
        { target: 'picker', title: '① 先点要兑换的学生', text: '头像下面是他现在能用的分。', done: step > 0 },
        { target: 'handles', title: '② 挑一个把手', text: '先选年级，也可以搜名字。分不够的会写「还差 N 分」。挑好点下面的绿色按钮。', done: step > 1, place: 'above' },
        { target: 'base', title: '③ 要不要配一个印章底座？', text: '不要也行。要的话写 1–4 个字，看图挑一个样子。', done: step > 2, place: 'above' },
        { target: 'submit', title: '④ 选颜色和数量，点绿色按钮', text: '按钮上写着用多少分，提交就马上扣。还没开始做之前能取消，分会退回。', done: !!done, place: 'top' },
      ]} />
      {done && <><Confetti /><Feedback ok title="兑换好了，已经排队" sub={`${stu?.name}的${m ? shortTitle(m.title) : ''}`} button="看进度" onClose={() => nav(`/t/tasks/${done}`)} /></>}
      {err && <Feedback ok={false} title="没成功" sub={err} button="知道了" onClose={() => setErr(null)} />}
    </div>
  );
}

/** 我的学生：按班看，每人现在多少分；点进去看记录 */
export function TeacherStudents() {
  const classes = useClasses();
  const [cls, setCls] = useState<string | null>(null), [q, setQ] = useState('');
  const classId = cls ?? classes.data?.items[0]?.id ?? null;
  const st = useStudents(q ? null : classId, q);
  return (
    <div className="ty phone">
      <Topbar title="我的学生" back={false} />
      <main className="page" style={{ gap: 12 }}>
        <div style={{ position: 'relative' }}><label htmlFor="sq" className="sr">找学生</label><input id="sq" className="input" placeholder="名字、学号或拼音首字母，如 lxy" value={q} onChange={(e) => setQ(e.target.value)} style={{ paddingLeft: 46 }} /><span style={{ position: 'absolute', left: 14, top: 14, color: '#6E6E6E' }}><Icon n="search" /></span></div>
        {!q && (classes.data?.items.length ?? 0) > 1 && <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{classes.data!.items.map((c) => <button key={c.id} className={`chip${classId === c.id ? ' on' : ''}`} onClick={() => setCls(c.id)}>{c.name}</button>)}</div>}
        {st.isLoading ? <Loading /> : !st.data?.items.length ? <Empty text={q ? '没找到这个学生' : '这个班还没有学生'} /> : st.data.items.map((s, i) => (
          <Link key={s.id} to={`/t/students/${s.id}`} className="row" style={{ minHeight: 66, borderBottom: '2px solid #F1EEE9', textDecoration: 'none', color: '#3C3C3C' }}>
            <Avatar name={s.name} i={i} s={46} /><div className="col" style={{ flex: 1, gap: 2 }}><b style={{ fontSize: 17 }}>{s.name}</b><span className="note" style={{ fontSize: 13 }}>{s.login}</span></div>
            <span className="coin" style={{ fontSize: 18 }}><Coin s={18} />{s.available}</span><Icon n="chev" s={20} c="#9A948A" /></Link>))}
      </main>
      <Tabbar items={TEACHER_TABS} />
    </div>
  );
}

export function TeacherStudent() {
  const { id } = useParams();
  return (
    <div className="ty phone">
      <Topbar title="学生" />
      <main className="page"><StudentProfile id={id!} base="/t" /></main>
      <Tabbar items={TEACHER_TABS} />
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
        {q.isLoading ? <Loading /> : items.length === 0 ? <Empty text="现在没有要发的成品" /> : items.map((t, ti) => { const on = sel.includes(t.id); return (
          <button key={t.id} data-coach={ti === 0 ? 'handout-first' : undefined} className={`choice${on ? ' on' : ''}`} aria-pressed={on} style={{ width: '100%', minHeight: 84 }} onClick={() => setSel((x) => (on ? x.filter((y) => y !== t.id) : [...x, t.id]))}>
            <Avatar name={t.studentName} s={48} /><span className="col" style={{ flex: 1, gap: 4 }}><span style={{ fontSize: 18 }}>{t.studentName}</span><span className="note" style={{ fontSize: 15, color: on ? '#0B66A0' : undefined }}>{itemName(t)}{t.quantity > 1 ? ` × ${t.quantity}` : ''}</span></span>
            <div style={{ width: 56 }}><HandleImg coverKey={t.handle.coverKey} title={t.handle.title} /></div>
            <span className={`check${on ? ' on' : ''}`} style={{ width: 30, height: 30 }}>{on && <Icon n="check" s={18} w={3.2} />}</span></button>); })}
      </main>
      <Coach id="t-handout" enabled={items.length > 0} finishText="学会发成品了！" steps={[
        { target: 'handout-first', title: '① 学生来了，点他的名字', text: '一个学生有好几件，可以都点上。', done: sel.length > 0 || ok != null },
        { target: 'submit', title: '② 点绿色按钮，核对一下就交给他', text: '有印章底座的，先装好横销和卡簧再给孩子。', done: confirm || ok != null },
      ]} />
      <div className="foot"><button data-coach="submit" className="btn btn-g" style={{ width: '100%' }} disabled={!sel.length} onClick={() => setConfirm(true)}>{sel.length ? `已交给 ${sel.length} 位学生` : '先点学生'}</button></div>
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

export { useMemo };
