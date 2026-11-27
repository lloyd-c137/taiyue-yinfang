import { ReactNode, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { COLORS, PRINTER_LABEL, PrinterStatus, TaskStatus, PricingRule, colorById, humanFailure, MODEL_CATEGORIES, GRADE_BANDS, gradeLabel, gradeMatches } from '@taiyue/shared';
import { api, ApiErr, fileUrl, inPracticeMode } from '../../lib/api';
import { useMe, logout } from '../../lib/auth';
import { AdminPill, Avatar, Coin, Empty, Feedback, HandleImg, Icon, Loading, Mascot, Modal, Toast, timeAgo } from '../../components/ui';
import { itemName } from '../shared/TaskDetail';
import { Model, shortTitle } from '../shared/catalog';
import { StudentProfile, KIND_LABEL, cleanReason } from '../shared/StudentProfile';
import { Coach, SlideArt, Welcome, useOnboarding } from '../../components/onboarding';

// 管理员工作台；技术工具由 TECH 角色在同一导航中补充显示。
const NAV = [
  { to: '/a', icon: 'home', label: '今天', end: true }, { to: '/a/pickup', icon: 'gift', label: '发成品' }, { to: '/a/students', icon: 'user', label: '学生' },
  { to: '/a/points', icon: 'coins', label: '积分' }, { to: '/a/catalog', icon: 'cube', label: '模型和价格' }, { to: '/a/data', icon: 'chart', label: '数据' }, { to: '/a/accounts', icon: 'users', label: '账号和设置' },
];
const TECH_ADMIN_NAV = [
  { to: '/a/courses', icon: 'coins', label: '课包管理' }, { to: '/a/schedule', icon: 'clock', label: '班级与排课' },
  { to: '/a/followups', icon: 'alert', label: '学生跟进' }, { to: '/a/experiments', icon: 'chart', label: '产品实验' },
];
const TECH_TOOLS_NAV = [
  ['/tech/orders', 'list', '订单'], ['/tech/print', 'printer', '打印调度'], ['/tech/printers', 'wrench', '打印机和网关'],
  ['/tech/settings', 'gear', '打印设置'], ['/tech/audit', 'clock', '技术操作记录'], ['/tech/accounts', 'users', '技术员账号'],
] as const;
const useToday = (enabled = true) => useQuery({ queryKey: ['today'], queryFn: () => api<any>('/admin/today'), refetchInterval: 30_000, enabled });

export function AdminShell({ children, practice = false }: { children: ReactNode; practice?: boolean }) {
  const me = useMe();
  const t = useToday(!practice);
  const adminNav: { to: string; icon: string; label: string; end?: boolean }[] = [...NAV, ...(me.role === 'TECH' ? TECH_ADMIN_NAV : [])];
  if (practice) return <div className="ty adminshell"><main className="adminmain" style={{ maxWidth: 1280, width: '100%', margin: '0 auto' }}>{children}</main></div>;
  return (
    <div className="ty adminshell">
      <aside className="side" aria-label="管理后台导航">
        <div className="row" style={{ padding: '4px 8px 18px', gap: 10 }}><Mascot s={40} /><b style={{ fontSize: 20, fontWeight: 900, color: '#D23B32' }}>太悦印坊</b></div>
        {adminNav.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `nav${isActive ? ' on' : ''}`} style={{ fontSize: 17, height: 54 }}>
            <Icon n={n.icon} s={26} />{n.label}{n.to === '/a/pickup' && t.data?.todo.pickup ? <span className="pill p-bam" style={{ marginLeft: 'auto' }}>{t.data.todo.pickup}</span> : null}
          </NavLink>
        ))}
        {me.role === 'TECH' && <>
          <div className="lbl" style={{ padding: '12px 10px 4px' }}>技术管理</div>
          {TECH_TOOLS_NAV.map(([to, icon, label]) => <NavLink key={to} to={to} className={({ isActive }) => `nav${isActive ? ' on' : ''}`} style={{ fontSize: 16, height: 48 }}><Icon n={icon} s={23} />{label}</NavLink>)}
        </>}
        <ReplayTutorial />
        <div className="row" style={{ marginTop: 8, padding: '12px 8px 0', borderTop: '2px solid #F1EEE9' }}>
          <Avatar name={me.displayName} s={36} /><b style={{ fontSize: 15, flex: 1 }}>{me.displayName}</b>
          <button className="iconbtn" aria-label="退出登录" onClick={logout}><Icon n="logout" s={22} /></button>
        </div>
      </aside>
      <div className="adminmain">
        {children}
      </div>
    </div>
  );
}

function ReplayTutorial() {
  const ob = useOnboarding(); const nav = useNavigate();
  return <button className="nav" style={{ marginTop: 'auto', fontSize: 15, height: 46, color: '#6E6E6E', background: 'none', border: 0, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 800 }} onClick={async () => { await ob.reset(); nav('/a'); }}><Icon n="eye" s={22} />再看一遍新手教程</button>;
}

const Head = ({ title, sub, actions, tour }: { title: string; sub?: string; actions?: ReactNode; tour?: string }) => (
  <div className="spread" data-tour={tour} style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}><div className="col" style={{ gap: 6 }}><h1 style={{ fontSize: 32, fontWeight: 900 }}>{title}</h1>{sub && <span className="note">{sub}</span>}</div><div className="row" style={{ flexWrap: 'wrap' }}>{actions}</div></div>
);
const Tabs = ({ names, value, onChange }: { names: [string, string][]; value: string; onChange: (v: string) => void }) => (
  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="tablist">{names.map(([k, l]) => <button key={k} role="tab" aria-selected={value === k} className={`chip${value === k ? ' on' : ''}`} style={{ height: 44, fontSize: 16 }} onClick={() => onChange(k)}>{l}</button>)}</div>
);

// ---------------- 今天 ----------------
export function Today() {
  const nav = useNavigate();
  const t = useToday();
  const me = useMe();
  const setup = useQuery({ queryKey: ['setup'], queryFn: () => api<{ steps: { id: string; done: boolean; count: number }[]; done: number; total: number }>('/admin/setup') });
  if (!t.data) return <Loading />;
  const d = t.data;
  const rows: [number, string, string, string, string, string, string][] = [
    [d.todo.pickup, '件做好了，等着交给学生', '去发放', 'btn-g', '#E3F6DC', '#2B6E1C', '/a/pickup'],
    [d.todo.needFile ?? 0, '个模型还缺文件（补上才能兑换）', '去补', 'btn-w', '#FFF6D6', '#8A5D00', '/a/catalog?tab=models'],
    [d.todo.absent ?? 0, `个学生超过 ${d.todo.absentDays ?? 14} 天没来上课`, '去看', 'btn-w', '#FDE3E1', '#B42A22', '/a/data?tab=classes&view=absent'],
  ];
  const todo = rows.filter((r) => r[0] > 0);
  const setupLeft = setup.data ? setup.data.total - setup.data.done : 0;
  return (
    <>
      <Welcome id="a-welcome" finish={{ primary: setupLeft ? '先把开店清单做完' : '开始用' }} slides={[
        { art: <SlideArt bg="#fff" fg="#D23B32" />, title: `欢迎，${me.displayName}！`, text: <>每天从「今天」开始：<br />要你处理的事都列在最上面，点按钮就去办。</> },
        { art: <SlideArt icon="cube" bg="#E0F2FD" fg="#1A8FD6" />, title: '老师兑换，平台来做', text: <>老师帮学生兑换后，积分马上扣，<br />作品由平台的技术员做好，不用你操心。</> },
        { art: <SlideArt icon="gift" bg="#FFF0D5" fg="#C77A0E" />, title: '做好了就发', text: <>做好的会出现在「发成品」，<br />学生来了，点他的名字当面交给他。</> },
        { art: <SlideArt icon="coins" bg="#E3F6DC" fg="#3E9F2B" />, title: '查学生、改积分、改价格', text: <>「学生」看每个人的分和记录；「积分」能撤回点错的；<br />「模型和价格 → 把手积分」直接改每个把手要多少分。</> },
      ]} />
      {setup.data && <SetupChecklist s={setup.data} />}
      <Head title="今天" tour="admin-workbench" sub={new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })} />
      <h2 className="sec" style={{ fontSize: 22 }}>需要你处理</h2>
      {todo.length === 0 ? <div className="card row" style={{ padding: 20 }}><Mascot s={56} /><b className="big">都处理完了，休息一下吧</b></div> :
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(520px, 100%), 1fr))', gap: 16 }}>
          {todo.map(([n, txt, b, c, bg, fg, to]) => <div key={txt} className="card todo"><span className="n" style={{ background: bg, color: fg }}>{n}</span><b style={{ flex: 1, fontSize: 20 }}>{txt}</b><button className={`btn ${c} btn-sm`} style={{ minWidth: 120 }} onClick={() => nav(to)}>{b}</button></div>)}
        </div>}
      <h2 className="sec" style={{ fontSize: 22, marginTop: 10 }}>今天的情况</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: 16 }}>
        <div className="card kpi"><span className="lbl">兑换了</span><b>{d.stats.created} 件</b></div><div className="card kpi"><span className="lbl">做好了</span><b>{d.stats.finished} 件</b></div>
        <div className="card kpi"><span className="lbl">发出积分</span><b>{d.stats.granted} 分</b></div><div className="card kpi"><span className="lbl">等着交给学生</span><b>{d.todo.pickup} 件</b></div>
      </div>
      <Link to="/a/data" className="link" style={{ alignSelf: 'flex-start' }}>看完整数据 <Icon n="chev" s={18} /></Link>
    </>
  );
}

// ---- 开店清单：按真实数据打勾，每一步都能直接点过去做 ----
const SETUP_META: Record<string, [string, string, string, string, string?]> = {
  classes: ['users', '建一个班', '比如「周六篆刻班」。老师和学生都按班来管', '/a/accounts?tab=classes'],
  teachers: ['user', '加老师，并分到班里', '老师用账号登录，第一次登录会让他自己改密码', '/a/accounts?tab=people'],
  students: ['users', '加学生', '学生不用登录。可以从 Excel 复制名单，一次导入', '/a/accounts?tab=people'],
  handles: ['cube', '让把手库至少有 1 个把手', '去 MakerWorld 下载模型 → 上传文件，检查通过会自动上架', '/a/catalog?tab=models'],
  fonts: ['type', '上传刻印章用的字体', '没有字体也能兑换把手，只是不能刻印章底座', '/a/catalog?tab=fonts', '可以晚点做'],
};
function SetupChecklist({ s }: { s: { steps: { id: string; done: boolean; count: number }[]; done: number; total: number } }) {
  const ob = useOnboarding(); const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const all = s.done === s.total;
  if (all && ob.seen('a-setup-done')) return null;
  if (!all && ob.seen('a-setup-hide') && !open) return <button className="card row" style={{ padding: '12px 16px', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }} onClick={() => setOpen(true)}><Icon n="list" /><b style={{ flex: 1, fontSize: 16 }}>开店清单还差 {s.total - s.done} 步</b><span className="link">打开</span></button>;
  const next = s.steps.find((x) => !x.done);
  return (
    <section className="card col" data-testid="setup" style={{ padding: '18px 22px', gap: 10, borderColor: all ? '#BFE6B2' : '#F3D98C', background: all ? '#F4FBF1' : '#FFFCF2' }}>
      <div className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div className="col" style={{ gap: 2 }}><h2 style={{ fontSize: 22, fontWeight: 900 }}>{all ? '开店准备都做好了！' : `开店清单 · 还差 ${s.total - s.done} 步`}</h2>
          <span className="note" style={{ fontSize: 15 }}>{all ? '老师现在就能登分、帮学生兑换了。' : '照着做完，老师就能登分、帮学生兑换。做完的会自动打勾。'}</span></div>
        <button className="link" style={{ color: '#6E6E6E' }} onClick={() => { ob.mark(all ? 'a-setup-done' : 'a-setup-hide'); setOpen(false); }}>{all ? '收起，不再显示' : '先收起'}</button>
      </div>
      <div className="bar" style={{ height: 12 }} role="progressbar" aria-valuenow={s.done} aria-valuemax={s.total} aria-label="开店进度"><i style={{ width: `${(s.done / s.total) * 100}%`, background: '#58CC02' }} /></div>
      {!all && <div className="col" style={{ gap: 0 }}>{s.steps.map((x, i) => { const [icon, title, hint, to, opt] = SETUP_META[x.id] ?? ['check', x.id, '', '/a']; const isNext = next?.id === x.id; return (
        <div key={x.id} className="setup-row" style={{ opacity: x.done ? 0.6 : 1 }}>
          <span style={{ width: 40, height: 40, borderRadius: 12, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', background: x.done ? '#58CC02' : isNext ? '#FFF0D5' : '#F1EEE9', color: x.done ? '#fff' : isNext ? '#C77A0E' : '#6E6E6E' }}>{x.done ? <Icon n="check" s={22} w={3.4} /> : <b style={{ fontSize: 17 }}>{i + 1}</b>}</span>
          <div className="col" style={{ flex: 1, gap: 2 }}><b style={{ fontSize: 17, textDecoration: x.done ? 'line-through' : undefined }}><Icon n={icon} s={18} /> {title}{opt && !x.done ? <span className="pill p-gray" style={{ marginLeft: 8, fontSize: 12, height: 22 }}>{opt}</span> : null}</b><span className="note" style={{ fontSize: 14 }}>{x.done ? `已完成${x.count > 1 ? ` · ${x.count} 个` : ''}` : hint}</span></div>
          {!x.done && <button className={`btn ${isNext ? 'btn-g' : 'btn-w'} btn-sm`} style={{ minWidth: 96 }} onClick={() => nav(to)}>去做</button>}
        </div>); })}</div>}
    </section>
  );
}

// ---------------- 数据（A-10）：概况 / 上课 / 兑换 / 商城 ----------------
export function Data() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') ?? 'overview';
  return (
    <>
      <Head title="数据中心" tour="admin-data" />
      <Tabs value={tab} onChange={(v) => setSp({ tab: v })} names={[['overview', '概况'], ['classes', '上课'], ['redeem', '兑换'], ['shop', '商城']]} />
      {tab === 'classes' ? <ClassesData /> : tab === 'redeem' ? <RedeemData /> : tab === 'shop' ? <ShopData /> : <Overview />}
    </>
  );
}

const fmtDay = (d?: string | null) => (d ? `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日` : '—');
const fmtTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '—');
const fmtGap = (n?: number | null) => (n == null ? '—' : n < 1 ? '当天' : `${Math.round(n)} 天`);
const Sel = ({ label, value, onChange, children }: any) => <label className="col" style={{ gap: 4 }}><span className="lbl">{label}</span><select className="input" style={{ height: 46, background: '#fff', minWidth: 150 }} value={value} onChange={(e) => onChange(e.target.value)}>{children}</select></label>;
const Kpis = ({ items }: { items: [string, string, string?][] }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(190px, 100%), 1fr))', gap: 16 }}>
    {items.map(([a, b, c]) => <div key={a} className="card kpi"><span className="lbl">{a}</span><b>{b}</b>{c && <span className="note" style={{ fontSize: 13 }}>{c}</span>}</div>)}
  </div>
);
/** 按分钟取整：查询键在同一分钟内不变（否则每次渲染键都变，会一直重新加载） */
const rangeFrom = (r: string) => new Date(Math.floor(Date.now() / 60_000) * 60_000 - Number(r) * 86400_000).toISOString();
function useDebounced<T>(v: T, ms = 300) { const [d, setD] = useState(v); useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]); return d; }

function Overview() {
  const [range, setRange] = useState('30'), [cls, setCls] = useState(''), [stu, setStu] = useState(''), [pr, setPr] = useState('');
  const classes = useQuery({ queryKey: ['classes'], queryFn: () => api<{ items: any[] }>('/classes') });
  const students = useQuery({ queryKey: ['students', cls], queryFn: () => api<{ items: any[] }>(`/students${cls ? `?classId=${cls}` : ''}`) });
  const from = useMemo(() => rangeFrom(range), [range]);
  const params = new URLSearchParams({ from, ...(cls ? { classId: cls } : {}), ...(stu ? { studentId: stu } : {}), ...(pr ? { printerId: pr } : {}) });
  const q = useQuery({ queryKey: ['report', params.toString()], queryFn: () => api<any>(`/admin/reports/summary?${params}`) });
  const max = Math.max(1, ...(q.data?.daily ?? []).map((d: any) => d.n));
  return (
    <>
      <div className="card row" style={{ padding: '14px 16px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Sel label="时间" value={range} onChange={setRange}><option value="7">近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option></Sel>
        <Sel label="班级" value={cls} onChange={(v: string) => { setCls(v); setStu(''); }}><option value="">全部班级</option>{classes.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Sel>
        <Sel label="学生" value={stu} onChange={setStu}><option value="">全部学生</option>{students.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Sel>
        <a className="btn btn-w btn-sm" style={{ marginLeft: 'auto' }} href={`/api/v1/admin/reports/export?${params}`}><Icon n="download" />导出兑换记录</a>
      </div>
      {!q.data ? <Loading /> : <>
        <Kpis items={[['兑换', `${q.data.kpi.tasks} 件`], ['做好', `${q.data.kpi.finished} 件`], ['出问题', `${q.data.kpi.problems} 件`], ['发出积分', `${q.data.kpi.granted} 分`], ['用掉积分', `${q.data.kpi.spent} 分`]]} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 18 }}>
          <section className="card col" style={{ padding: 22 }}><h2 className="sec">每天兑换多少件</h2>
            {q.data.daily.length === 0 ? <p className="note">这段时间没有数据</p> : <div className="row" style={{ alignItems: 'flex-end', height: 170, gap: 5, borderBottom: '2px solid #E6E3DE' }} role="img" aria-label="每日兑换件数柱状图">
              {q.data.daily.map((d: any) => <span key={d.day} title={`${d.day}：${d.n} 件`} style={{ flex: 1, height: `${(d.n / max) * 100}%`, minHeight: 4, borderRadius: '6px 6px 0 0', background: '#7CC4EE' }} />)}</div>}</section>
          <section className="card col" style={{ padding: 22 }}><h2 className="sec">热门把手</h2>
            {q.data.hot.length === 0 ? <p className="note">还没有</p> : q.data.hot.map((h: any, i: number) => <div key={h.title} className="col" style={{ gap: 6 }}><div className="spread" style={{ fontWeight: 800 }}><span>{i + 1}. {shortTitle(h.title)}</span><span>{h.n}</span></div><div className="bar" style={{ height: 12 }}><i style={{ width: `${(h.n / q.data.hot[0].n) * 100}%`, background: i === 0 ? '#D23B32' : '#F29A1F' }} /></div></div>)}</section>
        </div></>}
    </>
  );
}

// ---- 上课：每个学生上次 / 这次 / 间隔 ----
function ClassesData() {
  const [sp] = useSearchParams();
  const [cls, setCls] = useState(''), [view, setView] = useState(sp.get('view') ?? 'all'), [kw, setKw] = useState(''), [open, setOpen] = useState<string | null>(null), [days, setDays] = useState(30);
  const classes = useQuery({ queryKey: ['classes'], queryFn: () => api<{ items: any[] }>('/classes') });
  const q = useQuery({ queryKey: ['an-students', cls], queryFn: () => api<any>(`/admin/analytics/students${cls ? `?classId=${cls}` : ''}`) });
  const lessons = useQuery({ queryKey: ['lesson-metrics', days, cls], queryFn: () => api<any>(`/admin/analytics/lessons?days=${days}${cls ? `&classId=${encodeURIComponent(cls)}` : ''}`) });
  const teacherEfficiency = useQuery({ queryKey: ['teacher-efficiency', days], queryFn: () => api<any>(`/admin/analytics/teacher-efficiency?days=${days}`) });
  if (!q.data) return <Loading />;
  const d = q.data, s = d.summary;
  const k = kw.trim().toLowerCase();
  const rows = (d.items as any[]).filter((r) => (view === 'absent' ? r.absent : view === 'never' ? !r.lastDay : true) && (!k || `${r.name}${r.login}`.toLowerCase().includes(k)));
  return (
    <>
      <section className="card col" style={{ padding: 18, gap: 12 }} aria-labelledby="lesson-metrics-title">
        <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}><div><h2 id="lesson-metrics-title" className="sec">真实课堂与消课</h2><p className="note">只统计已结束的 V2 课堂；请假、取消、未确认和未来课程不会算作缺课。</p></div><label className="col" style={{ gap: 4 }}>统计范围<select className="input" value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={7}>近 7 天</option><option value={30}>近 30 天</option><option value={90}>近 90 天</option></select></label></div>
        {lessons.isLoading ? <Loading /> : lessons.isError ? <p className="err" role="alert">真实课堂数据暂时无法读取。</p> : lessons.data && <>
          <Kpis items={[
            ['已结束课堂', `${lessons.data.counts.completedSessions} 节`],
            ['实际到课', `${lessons.data.rates.attended} 人次`, `${lessons.data.counts.present} 正常 · ${lessons.data.counts.makeup} 补课`],
            ['到课率', lessons.data.rates.attendanceRate == null ? '暂无数据' : `${Math.round(lessons.data.rates.attendanceRate * 100)}%`, `分母 ${lessons.data.rates.attendanceDenominator} 人次（排除请假）`],
            ['到课后消课覆盖', lessons.data.rates.creditCoverageRate == null ? '暂无数据' : `${Math.round(lessons.data.rates.creditCoverageRate * 100)}%`, `${lessons.data.counts.consumedCredits} 到课已扣 · ${lessons.data.counts.noValidCredits} 无有效课时 · ${lessons.data.counts.policyBilledNonAttendanceCredits} 请假/缺课按政策扣课`],
            ['待核对课时结果', `${lessons.data.counts.pendingCreditOutcomes} 人次`],
          ]} />
          <p className="note">{lessons.data.definitions.creditCoverageRate} 时间范围：近 {days} 天 · {lessons.data.window.timezone}。这些指标描述记录完整度与课堂事实，不代表教师质量。</p>
          {lessons.data.counts.pendingCreditOutcomes > 0 && <p className="err" role="status">有到课记录尚无扣课结果，请检查课时账本。</p>}
        </>}
        <div style={{ borderTop: '1px solid #eee', paddingTop: 12 }}><h3 className="sec">老师课堂操作</h3>
          {teacherEfficiency.isLoading ? <Loading /> : teacherEfficiency.isError ? <p className="err" role="alert">课堂操作数据暂时无法读取。</p> : teacherEfficiency.data && <>
            <Kpis items={[
              ['课堂流程开始', `${teacherEfficiency.data.metrics.startedFlows} 次`],
              ['完成记录', `${teacherEfficiency.data.metrics.completedFlows} 次`, teacherEfficiency.data.metrics.completionRate == null ? '暂无数据' : `完成 ${Math.round(teacherEfficiency.data.metrics.completionRate * 100)}%`],
              ['中位用时', teacherEfficiency.data.metrics.medianDurationSeconds == null ? '暂无数据' : `${teacherEfficiency.data.metrics.medianDurationSeconds} 秒`],
              ['曾遇失败', `${teacherEfficiency.data.metrics.failedFlows} 次`],
            ]} />
            <p className="note">{teacherEfficiency.data.note}</p>
          </>}
        </div>
      </section>
      <p className="note" style={{ fontSize: 15 }}>历史参考：「上课」按 V1.2 积分流水推算：学生当天被老师加过或扣过分就记一次；撤回的不算。它不是 V2 实际到课或消课数据。</p>
      <Kpis items={[
        ['学生', `${s.students} 人`],
        ['近 30 天来过', `${s.active30} 人`, `共上课 ${s.sessions30} 次`],
        ['两次上课一般隔', s.medianGap == null ? '—' : `${Math.round(s.medianGap)} 天`, '中位数'],
        [`超过 ${d.absentAlertDays} 天没来`, `${s.absent} 人`],
        ['从没登过分', `${s.never} 人`],
        ['近 30 天来过且兑换过', `${s.redeemedActive30} 人`, s.active30 ? `占来过的 ${Math.round((s.redeemedActive30 / s.active30) * 100)}%` : undefined],
      ]} />
      <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Tabs value={view} onChange={setView} names={[['all', '全部'], ['absent', `太久没来 · ${s.absent}`], ['never', `从没来过 · ${s.never}`]]} />
        <Sel label="班级" value={cls} onChange={setCls}><option value="">全部班级</option>{classes.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Sel>
        <div style={{ position: 'relative', flex: 1, minWidth: 200 }}><label htmlFor="ck" className="sr">找学生</label><input id="ck" className="input" placeholder="找学生" value={kw} onChange={(e) => setKw(e.target.value)} style={{ background: '#fff', height: 46 }} /></div>
        <a className="btn btn-w btn-sm" href="/api/v1/admin/analytics/export?type=classes"><Icon n="download" />导出全部上课记录</a>
      </div>
      <div className="card" data-tour="admin-profiles" style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>学生</th><th>班级</th><th>这次上课</th><th>上次上课</th><th>间隔</th><th>平均间隔</th><th>近 30 天</th><th>多久没来</th><th>兑换</th><th>可用积分</th><th /></tr></thead><tbody>
        {rows.map((r) => <tr key={r.id}>
          <td><span className="row" style={{ fontSize: 17 }}><Avatar name={r.name} s={32} />{r.name}</span></td><td className="muted">{r.classes ?? '—'}</td>
          <td>{r.lastAt ? fmtTime(r.lastAt) : '—'}</td><td className="muted">{r.prevAt ? fmtTime(r.prevAt) : '—'}</td>
          <td>{r.lastGap == null ? '—' : fmtGap(r.lastGap)}</td><td className="muted">{r.avgGap == null ? '—' : `${r.avgGap} 天`}</td>
          <td>{r.sessions30} 次</td>
          <td>{r.daysSince == null ? <span className="pill p-gray">从没来过</span> : r.absent ? <span className="pill p-red">{Math.round(r.daysSince)} 天</span> : r.daysSince < 1 ? '今天来过' : `${Math.round(r.daysSince)} 天`}</td>
          <td>{r.redemptions} 次{r.lastRedeemAt ? <span className="note" style={{ fontSize: 13 }}> · 上次 {fmtTime(r.lastRedeemAt)}</span> : null}</td>
          <td><Coin s={14} />{r.available}</td>
          <td><button className="btn btn-w btn-sm" onClick={() => setOpen(r.id)}>看记录</button></td></tr>)}
      </tbody></table>{!rows.length && <p className="note" style={{ padding: 16 }}>没有符合的学生</p>}</div>
      {open && <StudentTimeline id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

export function StudentTimeline({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['profile-student', id], queryFn: () => api<any>(`/admin/profiles/students/${id}`) });
  const [timelineOffset, setTimelineOffset] = useState(0);
  const [editingDetails, setEditingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [details, setDetails] = useState({ grade: '', guardianName: '', guardianPhone: '', reason: '信息核对' });
  const saveDetails = useMutation({
    mutationFn: () => api(`/admin/profiles/students/${id}/details`, { method: 'PATCH', body: {
      grade: details.grade.trim() || null, guardianName: details.guardianName.trim() || null,
      guardianPhone: details.guardianPhone.trim() || null, reason: details.reason,
    } }),
    onSuccess: () => { setEditingDetails(false); setDetailsError(''); qc.invalidateQueries({ queryKey: ['profile-student', id] }); },
    onError: (error: any) => setDetailsError(error.message || '资料保存失败，请重试。'),
  });
  const timeline = useQuery({ queryKey: ['profile-student-timeline', id, timelineOffset], queryFn: () => api<any>(`/admin/profiles/students/${id}/timeline?limit=50&offset=${timelineOffset}`) });
  const attendanceLabel: Record<string, string> = { UNCONFIRMED: '待确认', PRESENT: '到课', EXCUSED: '请假', ABSENT: '缺课', MAKEUP: '补课', CANCELLED: '取消' };
  return <Modal label="学生动态档案" onClose={onClose}>
    {q.isLoading ? <Loading /> : q.isError ? <div className="card" role="alert" style={{ padding: 16, color: '#B42A22' }}>学生档案暂时无法读取，请稍后重试。</div> : q.data ? <>
      <div className="spread" style={{ alignItems: 'start', gap: 12 }}><h2 style={{ fontSize: 24, fontWeight: 900, minWidth: 0 }}>{q.data.student.name}<span className="note" style={{ fontSize: 15, marginLeft: 8 }}>{q.data.student.login} · {q.data.classes.map((c: any) => c.name).join('、') || '未加入班级'}</span></h2><button type="button" className="iconbtn" aria-label="关闭学生动态档案" onClick={onClose}>×</button></div>
      <section className="card col" style={{ padding: 14, gap: 10, margin: '10px 0' }}>
        <div className="spread" style={{ flexWrap: 'wrap' }}><b className="big">基础资料</b><button className="btn btn-w btn-sm" onClick={() => { setDetails({ grade: q.data.student.grade ?? '', guardianName: q.data.student.guardianName ?? '', guardianPhone: q.data.student.guardianPhone ?? '', reason: '信息核对' }); setDetailsError(''); setEditingDetails(!editingDetails); }}>编辑基础资料</button></div>
        {!editingDetails ? <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}><span className="pill p-gray">年级：{q.data.student.grade || '未记录'}</span><span className="pill p-gray">监护人：{q.data.student.guardianName || '未记录'}</span><span className="pill p-gray">联系电话：{q.data.student.guardianPhone || '未记录'}</span></div> : <form className="col" style={{ gap: 10 }} onSubmit={(event) => { event.preventDefault(); saveDetails.mutate(); }}>
          <div className="row" style={{ flexWrap: 'wrap', alignItems: 'end' }}><label className="col" style={{ gap: 4, flex: '1 1 130px' }}>年级<input className="input" maxLength={20} value={details.grade} onChange={(event) => setDetails({ ...details, grade: event.target.value })} /></label><label className="col" style={{ gap: 4, flex: '1 1 180px' }}>监护人姓名<input className="input" maxLength={60} value={details.guardianName} onChange={(event) => setDetails({ ...details, guardianName: event.target.value })} /></label><label className="col" style={{ gap: 4, flex: '1 1 180px' }}>监护人电话<input className="input" type="tel" maxLength={40} value={details.guardianPhone} onChange={(event) => setDetails({ ...details, guardianPhone: event.target.value })} /></label><label className="col" style={{ gap: 4 }}>修改原因<select className="input" value={details.reason} onChange={(event) => setDetails({ ...details, reason: event.target.value })}>{['信息核对', '年级更新', '联系信息更正', '隐私删除', '其他'].map((reason) => <option key={reason}>{reason}</option>)}</select></label></div>
          <p className="note">清空监护人电话会删除已保存的号码。现有资料未记录的字段不会自动补造。</p>{detailsError && <p className="err" role="alert">{detailsError}</p>}<div className="row"><button className="btn btn-r btn-sm" type="submit" disabled={saveDetails.isPending}>{saveDetails.isPending ? '保存中…' : '保存资料'}</button><button className="btn btn-w btn-sm" type="button" onClick={() => setEditingDetails(false)}>取消</button></div>
        </form>}
      </section>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, margin: '12px 0' }}><span className="pill p-sky">近 7 天到课 {q.data.attendanceSummary.last7Days}</span><span className="pill p-sky">近 30 天到课 {q.data.attendanceSummary.last30Days}</span><span className="pill p-bam">课时余额 {q.data.packages.reduce((n: number, p: any) => n + p.balance, 0)}</span><span className="pill p-bam">可用积分 {q.data.points.available}</span>{q.data.attendanceSummary.nextSession && <span className="pill p-green">下次上课 {fmtTime(q.data.attendanceSummary.nextSession.startsAt)}</span>}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 16, maxHeight: '62vh', overflowY: 'auto', paddingRight: 4 }}>
        <section className="col" style={{ gap: 8 }}><b className="big">报名与课包</b>{q.data.packages.map((p: any) => <div key={p.id} className="card col" style={{ padding: '10px 12px', gap: 3 }}><div className="spread"><b>{p.name}</b><span className="pill p-sky">{p.status}</span></div><span className="note">剩余 {p.balance} 节 · 购买 {p.purchasedCredits} 节 · 赠送 {p.giftedCredits} 节</span><span className="note">{p.paidAmountCents == null ? '未记录付款金额' : `实付 ${(p.paidAmountCents / 100).toFixed(2)} 元`} · 有效期至 {p.expiresAt ? fmtTime(p.expiresAt) : '未设置'}</span></div>)}{!q.data.packages.length && <p className="note">未记录课包</p>}{q.data.enrollments.map((e: any) => <div key={e.id} className="note">报名 · {e.courseType} · {fmtTime(e.enrolledAt)}{e.note ? ` · ${e.note}` : ''}</div>)}</section>
        <section className="col" style={{ gap: 8 }}><b className="big">到课记录 · {q.data.attendanceSummary.totalRecorded} 次已确认</b>{q.data.attendance.filter((a: any) => a.sessionStatus === 'COMPLETED').slice(0, 40).map((a: any) => <div key={a.sessionId} className="card row" style={{ padding: '9px 12px', justifyContent: 'space-between' }}><span>{fmtTime(a.startsAt)} · {a.className ?? '个人课程'}</span><span className={`pill ${a.status === 'PRESENT' || a.status === 'MAKEUP' ? 'p-green' : a.status === 'ABSENT' ? 'p-red' : 'p-bam'}`}>{attendanceLabel[a.status] ?? a.status}</span></div>)}{!q.data.attendance.length && <p className="note">没有独立到课记录</p>}</section>
        <section className="col" style={{ gap: 8 }}><b className="big">积分流水</b>{q.data.points.ledger.slice(0, 40).map((p: any) => <div key={p.id} className="card row" style={{ padding: '9px 12px', justifyContent: 'space-between' }}><span>{fmtTime(p.at)} · {p.reason || p.kind}</span><b>{p.amount > 0 ? '+' : ''}{p.amount}</b></div>)}{!q.data.points.ledger.length && <p className="note">还没有积分流水</p>}</section>
        <section className="col" style={{ gap: 8 }}><b className="big">作品心愿 · {q.data.wishlist.length} 件</b>{q.data.wishlist.map((w: any) => <div key={w.id} className="card spread" style={{ padding: '9px 12px' }}><span>{w.title}{w.isGoal ? ' · 当前目标' : ''}</span><span className={`pill ${w.modelStatus === 'LISTED' ? 'p-green' : 'p-gray'}`}>{w.modelStatus === 'LISTED' ? '可兑换' : '暂不可兑换'}</span></div>)}{!q.data.wishlist.length && <p className="note">还没有收藏或心愿目标</p>}</section>
        <section className="col" style={{ gap: 8 }}><b className="big">兑换与交付 · {q.data.orders.length} 笔</b>{q.data.orders.slice(0, 40).map((r: any) => <div key={r.id} className="card col" style={{ padding: '10px 12px', gap: 2 }}><div className="spread"><b>{fmtTime(r.at)}</b><span className="coin"><Coin s={14} />{r.points}</span></div><span style={{ fontSize: 14 }}>{r.item}</span><span className="note" style={{ fontSize: 13 }}>{r.status}{r.pickedUpAt ? ` · 已于 ${fmtTime(r.pickedUpAt)} 交付` : ''}</span></div>)}{!q.data.orders.length && <p className="note">还没有兑换记录</p>}</section>
        <section className="col" style={{ gap: 8, gridColumn: '1 / -1' }}><b className="big">个人时间线 · 共 {timeline.data?.total ?? '…'} 条</b>
          {timeline.isLoading ? <p className="note">正在读取记录…</p> : timeline.isError ? <p className="err" role="alert">时间线暂时无法读取，请重试。</p> : timeline.data?.items.map((e: any) => <div key={`${e.type}-${e.referenceId}-${e.at}`} className="spread card" style={{ padding: '8px 12px', gap: 12 }}><span>{e.label}</span><span className="note" style={{ flex: 1 }}>{e.detail}</span><time className="note">{fmtTime(e.at)}</time></div>)}
          {!timeline.isLoading && !timeline.isError && !timeline.data?.total && <p className="note">暂无可追溯的业务记录</p>}
          {!!timeline.data?.total && <div className="row" style={{ justifyContent: 'space-between', marginTop: 4 }}><button className="btn btn-w btn-sm" disabled={!timeline.data.hasPrevious || timeline.isFetching} onClick={() => setTimelineOffset(Math.max(0, timelineOffset - 50))}>上一页</button><span className="note">第 {Math.floor(timelineOffset / 50) + 1} / {Math.max(1, Math.ceil(timeline.data.total / 50))} 页</span><button className="btn btn-w btn-sm" disabled={!timeline.data.hasMore || timeline.isFetching} onClick={() => setTimelineOffset(timelineOffset + 50)}>下一页</button></div>}
        </section>
      </div>
    </> : null}
  </Modal>;
}

// ---- 兑换：每一次兑换时间、间隔 ----
function RedeemData() {
  const [range, setRange] = useState('30');
  const from = rangeFrom(range);
  const q = useQuery({ queryKey: ['an-redeem', range], queryFn: () => api<any>(`/admin/analytics/redemptions?from=${encodeURIComponent(from)}`) });
  if (!q.data) return <Loading />;
  const s = q.data.summary; const hours: number[] = q.data.byHour; const hmax = Math.max(1, ...hours);
  return (
    <>
      <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Sel label="时间" value={range} onChange={setRange}><option value="7">近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option><option value="365">近一年</option></Sel>
        <a className="btn btn-w btn-sm" style={{ marginLeft: 'auto' }} href={`/api/v1/admin/analytics/export?type=redemptions&from=${encodeURIComponent(from)}`}><Icon n="download" />导出兑换记录</a>
      </div>
      <Kpis items={[
        ['兑换', `${s.count} 次`, `${s.students} 个学生 · ${s.points} 分`],
        ['第一次兑换', `${s.firstTime} 人`],
        ['两次兑换一般隔', s.medianGap == null ? '—' : fmtGap(s.medianGap), '中位数'],
        ['上课当天就换', s.count ? `${Math.round((s.sameDayAsClass / s.count) * 100)}%` : '—', `${s.sameDayAsClass} 次`],
        ['平均攒几节课换一次', s.avgClassesSincePrev == null ? '—' : `${s.avgClassesSincePrev} 节`],
      ]} />
      <section className="card col" style={{ padding: 22 }}><h2 className="sec">一天里什么时候兑换</h2>
        <div className="row" style={{ alignItems: 'flex-end', height: 120, gap: 4, borderBottom: '2px solid #E6E3DE' }} role="img" aria-label="按小时的兑换次数">
          {hours.map((n, h) => <span key={h} title={`${h} 点：${n} 次`} style={{ flex: 1, height: `${(n / hmax) * 100}%`, minHeight: n ? 4 : 1, borderRadius: '4px 4px 0 0', background: n ? '#F29A1F' : '#EFEDE9' }} />)}</div>
        <div className="spread note" style={{ fontSize: 13 }}><span>0 点</span><span>12 点</span><span>23 点</span></div></section>
      <div className="card" style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>兑换时间</th><th>学生</th><th>物品</th><th>积分</th><th>离上次兑换</th><th>攒了几节课</th><th>上课后几天</th><th>经手</th></tr></thead><tbody>
        {q.data.items.map((r: any) => <tr key={r.id}><td>{fmtTime(r.at)}</td><td style={{ fontSize: 17 }}>{r.student}</td><td>{r.item}</td><td><Coin s={14} />{r.points}</td>
          <td>{r.first ? <span className="pill p-sky">第一次</span> : fmtGap(r.gapDays)}</td><td>{r.classesSincePrev} 节</td><td className="muted">{r.daysAfterClass == null ? '—' : r.daysAfterClass === 0 ? '当天' : `${r.daysAfterClass} 天`}</td><td className="muted">{r.by ?? '—'}</td></tr>)}
      </tbody></table>{!q.data.items.length && <p className="note" style={{ padding: 16 }}>这段时间没有兑换</p>}</div>
    </>
  );
}

// ---- 商城：漏斗、标签效果、搜索词 ----
function ShopData() {
  const [range, setRange] = useState('30');
  const from = rangeFrom(range);
  const q = useQuery({ queryKey: ['an-shop', range], queryFn: () => api<any>(`/admin/analytics/shop?from=${encodeURIComponent(from)}`) });
  if (!q.data) return <Loading />;
  const f: any[] = q.data.funnel; const top = Math.max(1, f[0].n);
  const tagName: Record<string, string> = { classmates: '同班换过', hot: '本月热门', popular: '本月换过', none: '没有角标' };
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
  return (
    <>
      <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Sel label="时间" value={range} onChange={setRange}><option value="7">近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option></Sel>
        <a className="btn btn-w btn-sm" style={{ marginLeft: 'auto' }} href={`/api/v1/admin/analytics/export?type=events&from=${encodeURIComponent(from)}`}><Icon n="download" />导出埋点明细</a>
      </div>
      <section className="card col" style={{ padding: 22, gap: 12 }}><h2 className="sec">从打开商城到兑换（按次）</h2>
        {f.map((s, i) => <div key={s.id} className="col" style={{ gap: 4 }}>
          <div className="spread" style={{ fontWeight: 800 }}><span>{s.label}</span><span>{s.n} 次{i > 0 ? <span className="note" style={{ fontSize: 13 }}> · 上一步的 {pct(s.n, f[i - 1].n)}</span> : null}</span></div>
          <div className="bar" style={{ height: 14 }}><i style={{ width: `${(s.n / top) * 100}%`, background: i === f.length - 1 ? '#3FA02F' : '#7CC4EE' }} /></div></div>)}
        <p className="note" style={{ fontSize: 13 }}>同期实际兑换 {q.data.tasks} 件（含管理员下单、埋点没记上的）</p></section>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 18 }}>
        <section className="card col" style={{ padding: 22 }}><h2 className="sec">学生心愿与后续兑换</h2>
          <div className="spread"><span>本期收藏记录</span><b>{q.data.wishlist.selections}</b></div>
          <div className="spread"><span>涉及学生</span><b>{q.data.wishlist.students}</b></div>
          <div className="spread"><span>收藏后兑换同一作品</span><b>{q.data.wishlist.redeemedAfterSelection} · {pct(q.data.wishlist.redeemedAfterSelection, q.data.wishlist.selections)}</b></div>
          <div className="spread"><span>当前有效收藏 / 心愿目标</span><b>{q.data.wishlist.activeFavorites} / {q.data.wishlist.currentGoals}</b></div>
          <p className="note" style={{ fontSize: 13 }}>{q.data.wishlist.selections < 10 ? '样本不足，当前只展示观察数量。' : '按本期收藏记录之后、所选时间范围内的同学生同作品兑换统计。'} 兑换行为不代表到课改善，也不能证明心愿导致了兑换。</p>
        </section>
        <section className="card col" style={{ padding: 22 }}><h2 className="sec">角标有没有用</h2>
          <table className="tbl"><thead><tr><th>把手上的角标</th><th>被点开</th><th>最后兑换</th><th>转化</th><th>平均位置</th></tr></thead><tbody>
            {q.data.tags.map((t: any) => <tr key={t.tag}><td>{tagName[t.tag] ?? t.tag}</td><td>{t.picks}</td><td>{t.redeemed}</td><td>{pct(t.redeemed, t.picks)}</td><td className="muted">第 {t.avgPos ? Math.round(t.avgPos) : '—'} 个</td></tr>)}
          </tbody></table>{!q.data.tags.length && <p className="note">还没有数据</p>}</section>
        <section className="card col" style={{ padding: 22 }}><h2 className="sec">搜了什么</h2>
          {q.data.searches.map((s: any) => <div key={s.q} className="spread" style={{ fontWeight: 800 }}><span>「{s.q}」{s.minResults === 0 && <span className="pill p-gold" style={{ marginLeft: 6 }}>没找到，可以考虑上架</span>}</span><span>{s.n} 次</span></div>)}
          {!q.data.searches.length && <p className="note">还没有人搜过</p>}</section>
        <section className="card col" style={{ padding: 22 }}><h2 className="sec">点开最多 vs 换得最多</h2>
          <table className="tbl"><thead><tr><th>把手</th><th>点开</th><th>兑换</th></tr></thead><tbody>
            {q.data.models.filter((m: any) => m.picks || m.redeemed).map((m: any) => <tr key={m.id}><td className="clamp2" style={{ textAlign: 'left' }}>{shortTitle(m.title)}</td><td>{m.picks}</td><td>{m.redeemed}</td></tr>)}
          </tbody></table></section>
        <section className="card col" style={{ padding: 22 }}><h2 className="sec">怎么挑的</h2>
          {q.data.filters.map((x: any) => <div key={`${x.kind}${x.value}`} className="spread"><span>{({ grade: '年级', category: '分类', sort: '排序' } as any)[x.kind] ?? x.kind}：{({ LOW: '1-2年级', HIGH: '4-6年级', ALL: '全部', hot: '大家都在换', rating: '评分高' } as any)[x.value] ?? x.value}</span><b>{x.n}</b></div>)}
          {q.data.bases.map((x: any) => <div key={x.choice} className="spread"><span>底座：{({ none: '不要底座', old: '用以前的', new: '刻新印章' } as any)[x.choice] ?? x.choice}</span><b>{x.n}</b></div>)}
          {!q.data.filters.length && !q.data.bases.length && <p className="note">还没有数据</p>}</section>
      </div>
    </>
  );
}

// ---------------- 打印（A-06 / A-08）----------------
export function Print() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') ?? 'ready';
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['dispatch', tab], queryFn: () => api<any>(`/admin/dispatch?tab=${tab}`), refetchInterval: 15_000 });
  const [start, setStart] = useState<any>(null), [toast, setToast] = useState<{ m: string; ok: boolean } | null>(null), [resolve, setResolve] = useState<any>(null), [pick, setPick] = useState<any>(null);
  const c = q.data?.counts ?? {};
  const recheck = useMutation({ mutationFn: () => q.refetch() });
  const cancelReq = useMutation({ mutationFn: (p: { id: string; decision: string }) => api(`/admin/tasks/${p.id}/cancel-request`, { body: { decision: p.decision } }), onSuccess: (_, p) => { setToast({ m: p.decision === 'stop' ? '已发出停止，停下后在这里退分' : '会继续打完，已告诉学生', ok: true }); qc.invalidateQueries(); } });
  return (
    <>
      <Head title="打印" tour="admin-print" />
      <Tabs value={tab} onChange={(v) => setSp({ tab: v })} names={[['ready', `等着开始 ${c.ready ?? ''}`], ['printing', `正在打印 ${c.printing ?? ''}`], ['problem', `有问题 ${c.problem ?? ''}`], ['done', `等着取 ${c.done ?? ''}`], ['all', '全部']]} />
      {q.isLoading ? <Loading /> : !q.data.items.length ? <Empty text={tab === 'problem' ? '没有问题，很好！' : '这里现在是空的'} /> : (
        <div className="col" style={{ gap: 14 }}>{q.data.items.map((t: any) => (
          <div key={t.id} className="card row" style={{ padding: '16px 18px', flexWrap: 'wrap', gap: 16 }}>
            <div style={{ width: 68 }}><HandleImg coverKey={t.handle.coverKey} title={t.handle.title} /></div>
            {t.proofKey && <img src={fileUrl(t.proofKey)} alt="印章校样" style={{ width: 60, height: 60, objectFit: 'contain' }} />}
            <div className="col" style={{ flex: 1, minWidth: 220, gap: 4 }}>
              <b style={{ fontSize: 19 }}>{t.studentName} · {itemName(t)}{t.quantity > 1 ? ` × ${t.quantity}` : ''}</b>
              <span className="note row" style={{ gap: 8 }}><span style={{ width: 16, height: 16, borderRadius: '50%', background: colorById(t.handle.color)?.hex }} />{colorById(t.handle.color)?.name}{t.base && <>{' + '}<span style={{ width: 16, height: 16, borderRadius: '50%', background: colorById(t.base.color)?.hex }} />{colorById(t.base.color)?.name}</>}<span>· {t.taskNo}</span></span>
              {t.failureText && <span className="err">{t.failureText}</span>}
              {t.issues?.map((i: any) => <span key={i.id} className="note" style={{ color: '#B42A22' }}>{i.reporter}说：{i.description ?? '有问题'}</span>)}
              {t.cancelRequested && ['STARTING', 'PRINTING', 'PAUSED'].includes(t.status) && <span className="err">老师申请取消（正在打印）</span>}
            </div>
            {t.status === 'READY' && t.suggestion?.ok && <><button className="link" style={{ color: '#2B6E1C' }} onClick={() => setPick(t)}>用 {t.suggestion.printerName}</button><button data-coach={t.id === q.data.items.find((x: any) => x.status === 'READY' && x.suggestion?.ok)?.id ? 'start-print' : undefined} className="btn btn-g" onClick={() => setStart({ task: t, printerId: t.suggestion.printerId, printerName: t.suggestion.printerName })}><Icon n="play" s={20} />开始打印</button></>}
            {t.status === 'READY' && t.suggestion && !t.suggestion.ok && <><span className="pill p-amber" style={{ height: 36, fontSize: 15 }}><Icon n="alert" s={16} w={2.8} />{t.suggestion.problem?.detail ?? t.suggestion.problem?.label}</span><button className="btn btn-w" onClick={() => recheck.mutate()}>{t.suggestion.problem?.fix ?? '再看一下'}</button></>}
            {t.status === 'READY' && !t.suggestion && <span className="note">还没有打印机</span>}
            {['QUEUED', 'PREPARING'].includes(t.status) && <span className="pill p-wis">正在准备打印文件</span>}
            {['STARTING', 'PRINTING', 'PAUSED'].includes(t.status) && <div className="col" style={{ minWidth: 200, gap: 6 }}><AdminPill s={t.status} /><div className="bar sky"><i style={{ width: `${t.progress}%` }} /></div><span className="note">{t.progress}%{t.remainingMin != null ? ` · 还要 ${t.remainingMin} 分钟` : ''}</span>
              {t.cancelRequested && <div className="row"><button className="btn btn-r btn-sm" onClick={() => cancelReq.mutate({ id: t.id, decision: 'stop' })}>停下来</button><button className="btn btn-w btn-sm" onClick={() => cancelReq.mutate({ id: t.id, decision: 'continue' })}>继续打完</button></div>}</div>}
            {tab === 'problem' && (t.status === 'EXCEPTION' || t.issues?.length > 0) && <button className="btn btn-b" onClick={() => setResolve(t)}>处理</button>}
            {['done', 'all'].includes(tab) && <AdminPill s={t.status as TaskStatus} />}
          </div>))}</div>
      )}
      <Coach id="a-print" enabled={tab === 'ready' && !!q.data?.items.some((x: any) => x.status === 'READY' && x.suggestion?.ok)} finishText="会开始打印了！" steps={[
        { target: 'start-print', title: '点「开始打印」', text: '系统已经挑好了空闲、料颜色对得上的打印机；想换就点左边的「用 XX」。确认前走过去看一眼平台是空的。', done: !!start },
      ]} />
      {start && <StartDialog s={start} onClose={() => setStart(null)} onDone={(ok, m) => { setStart(null); setToast({ m, ok }); qc.invalidateQueries(); }} />}
      {pick && <PickPrinter t={pick} printers={q.data.printers} onClose={() => setPick(null)} onPick={(p: any) => { setPick(null); setStart({ task: pick, printerId: p.id, printerName: p.name }); }} />}
      {resolve && <Resolve t={resolve} onClose={() => setResolve(null)} onDone={(m) => { setResolve(null); setToast({ m, ok: true }); qc.invalidateQueries(); }} />}
      {toast && <Toast msg={toast.m} ok={toast.ok} onDone={() => setToast(null)} />}
    </>
  );
}

function PickPrinter({ t, printers, onClose, onPick }: any) {
  const [checks, setChecks] = useState<Record<string, any>>({});
  useEffect(() => { printers.forEach((p: any) => api('/admin/dispatch/check', { body: { taskId: t.id, printerId: p.id }, idem: false }).then((r: any) => setChecks((x) => ({ ...x, [p.id]: r.checks })))); }, [t.id, printers]);
  return <Modal label="换一台打印机" onClose={onClose}>
    <h2 style={{ fontSize: 24, fontWeight: 900 }}>换一台打印机</h2>
    {printers.map((p: any) => { const cs = checks[p.id]; const bad = cs?.find((c: any) => !c.ok); return (
      <button key={p.id} className="choice" disabled={!cs || !!bad} onClick={() => onPick(p)} style={{ opacity: bad ? 0.6 : 1 }}><Icon n="printer" /><span style={{ flex: 1 }}>{p.name}<br /><span className="note" style={{ fontSize: 14 }}>{!cs ? '正在检查…' : bad ? (bad.detail ?? bad.label + '：没通过') : '可以用'}</span></span></button>); })}
  </Modal>;
}

function StartDialog({ s, onClose, onDone }: { s: any; onClose: () => void; onDone: (ok: boolean, m: string) => void }) {
  const [open, setOpen] = useState(false);
  const checks = useQuery({ queryKey: ['check', s.task.id, s.printerId], queryFn: () => api<any>('/admin/dispatch/check', { body: { taskId: s.task.id, printerId: s.printerId }, idem: false }) });
  const go = useMutation({ mutationFn: () => api('/admin/dispatch/start', { body: { taskId: s.task.id, printerId: s.printerId, bedClearConfirmed: true } }), onSuccess: () => onDone(true, `${s.printerName} 开始打印了`), onError: (e: any) => onDone(false, e.message) });
  const all = checks.data?.checks ?? []; const bad = all.find((c: any) => !c.ok);
  return (
    <Modal label="开始打印前确认" onClose={onClose}>
      <h2 style={{ fontSize: 26, fontWeight: 900 }}>{s.printerName} 的平台空了吗？</h2>
      <div className="paper" style={{ borderRadius: 16, height: 140, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg style={{ width: 260, height: 120 }} viewBox="0 0 260 120" role="img" aria-label="示意：空的打印平台"><rect x="10" y="10" width="240" height="100" rx="10" fill="#fff" stroke="#CFCAC2" strokeWidth="4" /><rect x="30" y="70" width="200" height="22" rx="4" fill="#3C3C3C" /><path d="M60 30h140" stroke="#CFCAC2" strokeWidth="6" strokeLinecap="round" /><rect x="118" y="24" width="24" height="26" rx="4" fill="#9A948A" /></svg>
      </div>
      <p className="big" style={{ lineHeight: 1.5 }}>走过去看一眼：上一件作品已经拿走，平台上没有残渣，再开始。</p>
      {!checks.data ? <Loading text="正在检查打印机" /> : bad ? <div className="err">{bad.label}：{bad.detail ?? '没通过'}。{bad.fix}</div> :
        <button className="link" style={{ color: '#2B6E1C', alignSelf: 'flex-start' }} onClick={() => setOpen(!open)} aria-expanded={open}><Icon n="check" s={20} w={3} />打印机、料、文件都检查过了{open ? '' : '（点开看）'}</button>}
      {open && <div className="col" style={{ gap: 4 }}>{all.map((c: any) => <div key={c.id} className="row note" style={{ color: c.ok ? '#2B6E1C' : '#B42A22' }}><Icon n={c.ok ? 'check' : 'x'} s={18} w={3} />{c.label}{c.detail ? `：${c.detail}` : ''}</div>)}</div>}
      <div className="row"><button className="btn btn-g" style={{ flex: 2 }} disabled={!checks.data || !!bad || go.isPending} onClick={() => go.mutate()}>{go.isPending ? '正在发送…' : '空了，开始打印'}</button><button className="btn btn-w" style={{ flex: 1 }} onClick={onClose}>还没有</button></div>
    </Modal>
  );
}

export function Resolve({ t, onClose, onDone }: { t: any; onClose: () => void; onDone: (m: string) => void }) {
  const machine = t.status === 'EXCEPTION' && ['NOZZLE_CLOG', 'PRINT_FAILED', 'START_TIMEOUT', 'START_REJECTED', 'PREPARE_TIMEOUT'].includes(t.failureCode);
  const [action, setAction] = useState<'reprint' | 'refund' | 'close'>(machine || t.issues?.length ? 'reprint' : 'refund'), [note, setNote] = useState(''), [err, setErr] = useState<string | null>(null);
  const go = useMutation({ mutationFn: () => api(`/admin/tasks/${t.id}/resolve`, { body: { action, note: note || undefined } }), onSuccess: () => onDone(action === 'reprint' ? '已重新排队打印' : action === 'refund' ? '积分退回去了' : '已结束'), onError: (e: any) => setErr(e.message) });
  const opts: [typeof action, string, string, string][] = [
    ['reprint', '重新打印', '不再扣分，直接排队', 'printer'],
    ['refund', '退回积分', t.captured ? `${t.pointsTotal} 分退给${t.studentName}` : `预留的 ${t.pointsTotal} 分退给${t.studentName}`, 'coins'],
    ['close', '就这样结束', t.captured ? '不退分，要写原因' : '还没扣分，预留会退回；要写原因', 'x'],
  ];
  const btnText = action === 'reprint' ? '重新打印' : action === 'refund' ? `退 ${t.pointsTotal} 分给${t.studentName}` : '就这样结束';
  return (
    <Modal label="处理问题" onClose={onClose}>
      <h2 style={{ fontSize: 24, fontWeight: 900 }}>{t.studentName}的{itemName(t)}</h2>
      <p className="note">{t.failureText ?? (t.issues?.[0] ? `${t.issues[0].reporter}说：${t.issues[0].description ?? '有问题'}` : '')}</p>
      <b className="big">怎么处理？</b>
      {opts.map(([k, title, sub, icon]) => <button key={k} className={`choice${action === k ? ' on' : ''}`} aria-pressed={action === k} onClick={() => setAction(k)} style={{ padding: 16, fontSize: 18 }}><Icon n={icon} s={26} /><span className="col" style={{ flex: 1, gap: 2 }}><span>{title}{k === (machine || t.issues?.length ? 'reprint' : 'refund') && <span className="pill p-bam" style={{ marginLeft: 8 }}>推荐</span>}</span><span className="note" style={{ fontSize: 15 }}>{sub}</span></span></button>)}
      <div className="field"><label htmlFor="rn">给老师留句话{action === 'close' ? '' : '（可以不填）'}</label><input id="rn" className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></div>
      {err && <p className="err">{err}</p>}
      <button className="btn btn-g" disabled={go.isPending || (action === 'close' && !note.trim())} onClick={() => go.mutate()}>{btnText}</button>
    </Modal>
  );
}

// ---------------- 发成品（A-09）：学生不登录，按名字找到成品当面交给他 ----------------
export function Pickup() {
  const qc = useQueryClient();
  const scope = inPracticeMode() ? 'practice' : 'live';
  const [kw, setKw] = useState(''), [sel, setSel] = useState<string[]>([]), [ok, setOk] = useState<string | null>(null), [err, setErr] = useState<string | null>(null);
  const taskQueryKey = scope === 'practice' ? ['tasks', 'ready', 'practice'] : ['tasks', 'ready'];
  const list = useQuery({ queryKey: taskQueryKey, queryFn: () => api<{ items: any[] }>('/tasks?status=COMPLETED') });
  const k = kw.trim().toLowerCase();
  const items = (list.data?.items ?? []).filter((t) => !k || `${t.studentName}${t.studentLogin ?? ''}${t.studentClasses ?? ''}`.toLowerCase().includes(k));
  const chosen = (list.data?.items ?? []).filter((t) => sel.includes(t.id));
  const names = [...new Set(chosen.map((t) => t.studentName))];
  const needPin = chosen.some((t) => t.base);
  const confirm = useMutation({
    mutationFn: () => api('/pickups/confirm', { body: { taskIds: sel } }),
    onSuccess: () => { setOk(`已交给${names.join('、')}`); setSel([]); qc.invalidateQueries({ queryKey: taskQueryKey }); },
    onError: (e: any) => setErr(e.message),
  });
  const toggle = (id: string) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  return (
    <>
      <Head title="发成品" tour="admin-pickup" sub="学生来了，点他的名字，当面交给他" />
      <div style={{ position: 'relative', maxWidth: 520 }}><label htmlFor="pq" className="sr">找学生</label><input id="pq" className="input" autoFocus placeholder="输入名字、学号或班级" value={kw} onChange={(e) => setKw(e.target.value)} style={{ paddingLeft: 48, background: '#fff', height: 60, fontSize: 20 }} /><span style={{ position: 'absolute', left: 14, top: 18, color: '#6E6E6E' }}><Icon n="search" /></span></div>
      {list.isLoading ? <Loading /> : !items.length ? <Empty text={k ? '没找到这个学生的成品' : '现在没有要发的成品'} /> :
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 14 }}>
          {items.map((t) => { const on = sel.includes(t.id); return (
            <button key={t.id} className={`choice${on ? ' on' : ''}`} aria-pressed={on} onClick={() => toggle(t.id)} style={{ padding: 14, alignItems: 'center' }}>
              <Avatar name={t.studentName} s={52} />
              <span className="col" style={{ flex: 1, gap: 2, textAlign: 'left' }}><b style={{ fontSize: 20 }}>{t.studentName}</b><span className="note" style={{ fontSize: 15 }}>{itemName(t)} · {t.quantity} 套 · {timeAgo(t.finishedAt)}做好</span></span>
              <span style={{ width: 64 }}><HandleImg coverKey={t.handle?.coverKey} title={t.handle?.title ?? ''} /></span>
              {t.proofKey && <img src={fileUrl(t.proofKey)} alt="印章校样" style={{ width: 52, height: 52, objectFit: 'contain' }} />}
            </button>); })}
        </div>}
      {sel.length > 0 && <div className="card col a-fade" style={{ padding: 18, gap: 12, position: 'sticky', bottom: 16, borderColor: '#BFE6B2', maxWidth: 720 }}>
        {needPin && <div className="row" style={{ padding: '12px 14px', borderRadius: 14, background: '#FFF0D5', color: '#9A5200', fontWeight: 800 }}><Icon n="wrench" />交之前装好横销和卡簧（小零件别单独给孩子）</div>}
        <div className="row pickup-actions"><button className="btn btn-g" style={{ flex: 2, minHeight: 60, fontSize: 20 }} disabled={confirm.isPending} onClick={() => confirm.mutate()}>交给{names.join('、')}（{sel.length} 件）</button><button className="btn btn-w" style={{ flex: 1 }} onClick={() => setSel([])}>重选</button></div>
      </div>}
      {ok && <Toast msg={ok} onDone={() => setOk(null)} />}
      {err && <Toast msg={err} ok={false} onDone={() => setErr(null)} />}
    </>
  );
}

// ---------------- 积分（A-05）：谁、什么时候、为什么加减了分 ----------------
export function Points() {
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const sid = sp.get('s');
  const [range, setRange] = useState(sid ? '365' : '1'), [kw, setKw] = useState(''), [kind, setKind] = useState(''), [cls, setCls] = useState('');
  const from = rangeFrom(range); const dkw = useDebounced(kw.trim());
  const classes = useQuery({ queryKey: ['classes'], queryFn: () => api<{ items: any[] }>('/classes') });
  const params = new URLSearchParams({ from, ...(dkw ? { q: dkw } : {}), ...(kind ? { kind } : {}), ...(cls ? { classId: cls } : {}), ...(sid ? { studentId: sid } : {}) });
  const q = useQuery({ queryKey: ['points', params.toString()], queryFn: () => api<{ items: any[] }>(`/points/ledger?${params}`) });
  const [undo, setUndo] = useState<any>(null), [toast, setToast] = useState<{ m: string; ok: boolean } | null>(null);
  const rev = useMutation({ mutationFn: (id: string) => api('/points/reversals', { body: { ledgerId: id } }), onSuccess: () => { setUndo(null); setToast({ m: '已撤回', ok: true }); qc.invalidateQueries(); }, onError: (e: any) => { setUndo(null); setToast({ m: e.message, ok: false }); } });
  const items = q.data?.items ?? [];
  const add = items.filter((l) => l.amount > 0 && ['GRANT', 'REVERSAL'].includes(l.kind)).reduce((n, l) => n + l.amount, 0);
  const minus = items.filter((l) => l.amount < 0 && ['DEDUCT', 'REVERSAL'].includes(l.kind)).reduce((n, l) => n - l.amount, 0);
  const spent = items.filter((l) => ['CAPTURE', 'REFUND'].includes(l.kind)).reduce((n, l) => n - l.amount, 0);
  const sName = sid ? items[0]?.studentName : null;
  return (
    <>
      <Head title="积分" tour="admin-points" actions={<Link to={`/a/points/grant${sid ? `?s=${sid}` : ''}`} className="btn btn-g"><Icon n="plus" w={3} />给学生登分</Link>} />
      {sid && <div className="row"><span className="pill p-sky" style={{ height: 40, fontSize: 16 }}>只看{sName ?? '这个学生'}</span><button className="link" onClick={() => { sp.delete('s'); setSp(sp); setRange('1'); }}>看全部学生</button></div>}
      <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-end', gap: 10 }}>
        <Tabs value={range} onChange={setRange} names={[['1', '今天'], ['7', '这周'], ['30', '这个月'], ['365', '一年内']]} />
        <Tabs value={kind} onChange={setKind} names={[['', '全部'], ['grant', '老师登分'], ['spend', '兑换和退分']]} />
        {!sid && <Sel label="班级" value={cls} onChange={setCls}><option value="">全部班级</option>{classes.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Sel>}
        {!sid && <div style={{ position: 'relative', flex: 1, minWidth: 220 }}><label htmlFor="lq" className="sr">找学生</label><input id="lq" className="input" placeholder="找学生：名字、学号、拼音首字母" value={kw} onChange={(e) => setKw(e.target.value)} style={{ paddingLeft: 46, background: '#fff', height: 46 }} /><span style={{ position: 'absolute', left: 14, top: 11, color: '#6E6E6E' }}><Icon n="search" /></span></div>}
      </div>
      {!!items.length && <Kpis items={[['老师加了', `${add} 分`], ['扣掉 / 撤回', `${minus} 分`], ['兑换用掉', `${spent} 分`], ['记录', `${items.length} 条`]]} />}
      {q.isLoading ? <Loading /> : !items.length ? <Empty text="这段时间没有积分变动" /> :
        <div className="card" style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>学生</th><th>什么事</th><th>谁</th><th>多少</th><th>时间</th><th /></tr></thead><tbody>
          {items.map((l) => <tr key={l.id} style={{ opacity: l.reversed ? 0.55 : 1 }}><td style={{ fontSize: 17 }}><Link className="link" to={`/a/students?id=${l.studentId}`} style={{ color: '#3C3C3C' }}>{l.studentName}</Link></td><td>{KIND_LABEL[l.kind]}{cleanReason(l.kind, l.reason) ? `：${cleanReason(l.kind, l.reason)}` : ''}</td><td>{l.actorName ?? '系统'}</td><td><b style={{ fontSize: 18, color: l.amount >= 0 ? '#2B6E1C' : '#B42A22' }}>{l.amount > 0 ? '+' : '−'}{Math.abs(l.amount)}</b></td><td className="muted">{timeAgo(l.createdAt)}</td>
            <td>{['GRANT', 'DEDUCT'].includes(l.kind) && !l.reversed && <button className="btn btn-w btn-sm" style={{ minHeight: 40 }} onClick={() => setUndo(l)}>撤回</button>}{l.reversed ? <span className="note">已撤回</span> : null}</td></tr>)}
        </tbody></table></div>}
      <p className="note">发错了？点「撤回」，系统会自动补一条反向记录（原记录保留）。老师也能撤回自己当天登的分。</p>
      {undo && <Modal label="撤回" onClose={() => setUndo(null)}><h2 style={{ fontSize: 22, fontWeight: 900 }}>撤回给{undo.studentName}的 {undo.amount > 0 ? '+' : '−'}{Math.abs(undo.amount)}？</h2><div className="row"><button className="btn btn-r" style={{ flex: 2 }} onClick={() => rev.mutate(undo.id)}>撤回</button><button className="btn btn-w" style={{ flex: 1 }} onClick={() => setUndo(null)}>算了</button></div></Modal>}
      {toast && <Toast msg={toast.m} ok={toast.ok} onDone={() => setToast(null)} />}
    </>
  );
}

// ---------------- 学生：每个学生现在多少分、上次什么时候来、换过几次 ----------------
export function Students() {
  const [sp, setSp] = useSearchParams();
  const open = sp.get('id');
  const [cls, setCls] = useState(''), [kw, setKw] = useState(''), [view, setView] = useState('all'), [sort, setSort] = useState('name');
  const classes = useQuery({ queryKey: ['classes'], queryFn: () => api<{ items: any[] }>('/classes') });
  const q = useQuery({ queryKey: ['an-students', cls], queryFn: () => api<any>(`/admin/analytics/students${cls ? `?classId=${cls}` : ''}`) });
  const k = kw.trim().toLowerCase();
  const all = (q.data?.items ?? []) as any[];
  const py = useQuery({ queryKey: ['students', 'py', cls], queryFn: () => api<{ items: any[] }>(`/students${cls ? `?classId=${cls}` : ''}`) });
  const pyOf = new Map((py.data?.items ?? []).map((x: any) => [x.id, x.py ?? '']));
  let rows = all.filter((r) => (view === 'absent' ? r.absent : view === 'never' ? !r.lastDay : view === 'rich' ? r.available > 0 : true)
    && (!k || `${r.name}${r.login}`.toLowerCase().includes(k) || String(pyOf.get(r.id) ?? '').startsWith(k)));
  rows = [...rows].sort(sort === 'points' ? (a, b) => b.available - a.available : sort === 'last' ? (a, b) => (a.daysSince ?? 1e9) - (b.daysSince ?? 1e9) : (a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  const close = () => { sp.delete('id'); setSp(sp); };
  return (
    <>
      <Head title="学生" sub={q.data ? `${q.data.summary.students} 个学生，点名字看积分记录和兑换` : undefined}
        actions={<><Link to="/a/accounts?tab=people" className="btn btn-w btn-sm"><Icon n="plus" w={3} />加学生 / 导入</Link><Link to="/a/points/grant" className="btn btn-g btn-sm"><Icon n="coins" />登分</Link></>} />
      <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-end', gap: 10 }}>
        <div style={{ position: 'relative', flex: 1, minWidth: 240 }}><label htmlFor="stq" className="sr">找学生</label><input id="stq" className="input" autoFocus placeholder="名字、学号或拼音首字母" value={kw} onChange={(e) => setKw(e.target.value)} style={{ paddingLeft: 48, background: '#fff', height: 52, fontSize: 18 }} /><span style={{ position: 'absolute', left: 14, top: 14, color: '#6E6E6E' }}><Icon n="search" /></span></div>
        <Sel label="班级" value={cls} onChange={setCls}><option value="">全部班级</option>{classes.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Sel>
        <Sel label="排序" value={sort} onChange={setSort}><option value="name">按名字</option><option value="points">积分多的在前</option><option value="last">最近来过的在前</option></Sel>
      </div>
      {q.data && <Tabs value={view} onChange={setView} names={[['all', `全部 · ${all.length}`], ['rich', `有积分 · ${all.filter((r) => r.available > 0).length}`], ['absent', `太久没来 · ${q.data.summary.absent}`], ['never', `从没来过 · ${q.data.summary.never}`]]} />}
      {q.isLoading ? <Loading /> : !rows.length ? <Empty text={k ? '没找到这个学生' : '这里没有学生'} action={!all.length ? <Link to="/a/accounts?tab=people" className="btn btn-g">去加学生</Link> : undefined} /> :
        <div className="card" style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>学生</th><th>班级</th><th>能用积分</th><th>上次上课</th><th>近 30 天</th><th>兑换</th><th /></tr></thead><tbody>
          {rows.map((r) => <tr key={r.id} style={{ cursor: 'pointer', background: open === r.id ? '#E0F2FD' : undefined }} onClick={() => setSp({ id: r.id })}>
            <td><span className="row" style={{ fontSize: 17 }}><Avatar name={r.name} s={34} /><span className="col" style={{ gap: 0 }}><b>{r.name}</b><span className="note" style={{ fontSize: 12 }}>{r.login}</span></span></span></td>
            <td className="muted">{r.classes ?? '—'}</td>
            <td><span className="coin" style={{ fontSize: 18 }}><Coin s={16} />{r.available}</span></td>
            <td>{r.daysSince == null ? <span className="pill p-gray">从没来过</span> : r.absent ? <span className="pill p-red">{Math.round(r.daysSince)} 天前</span> : r.daysSince < 1 ? '今天' : `${Math.round(r.daysSince)} 天前`}</td>
            <td>{r.sessions30} 次</td>
            <td>{r.redemptions} 次</td>
            <td><button className="btn btn-w btn-sm" onClick={(e) => { e.stopPropagation(); setSp({ id: r.id }); }}>看</button></td></tr>)}
        </tbody></table></div>}
      {open && <Modal label="学生档案" onClose={close}><StudentProfile id={open} base="/a" /><button className="btn btn-w" onClick={close}>关上</button></Modal>}
    </>
  );
}

// ---------------- 模型和价格（A-03 / A-04）----------------
export function Catalog() {
  const [sp, setSp] = useSearchParams();
  const practice = inPracticeMode(), tab = practice ? (sp.get('tab') === 'models' ? 'models' : 'price') : sp.get('tab') ?? 'models';
  return (
    <>
      <Head title="模型和价格" tour="admin-catalog" />
      <Tabs value={tab} onChange={(v) => setSp({ tab: v })} names={[['models', '把手（模型）'], ['points', '把手积分'], ['price', '计价规则'], ['fonts', '字体']]} />
      {tab === 'price' ? <PricingTab /> : tab === 'points' ? <HandlePoints /> : tab === 'models' ? <ModelsTab /> : <FontsTab />}
    </>
  );
}

function PricingTab() {
  const qc = useQueryClient();
  const practice = inPracticeMode(), key = practice ? ['pricing', 'practice'] : ['pricing'];
  const q = useQuery({ queryKey: key, queryFn: () => api<{ version: number; rule: PricingRule; examples: any }>('/pricing') });
  const [rule, setRule] = useState<PricingRule | null>(null), [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (q.data && !rule) setRule(q.data.rule); }, [q.data, rule]);
  const prev = useQuery({ queryKey: ['pricing-preview', JSON.stringify(rule)], queryFn: () => api<any>('/admin/pricing/preview', { body: rule, idem: false }), enabled: !!rule });
  const save = useMutation({ mutationFn: () => api('/admin/pricing', { method: 'PUT', body: rule }), onSuccess: () => { setToast('保存好了，之后的兑换按新价格算'); qc.invalidateQueries(); } });
  if (!rule) return <Loading />;
  const ex = prev.data?.after;
  const Row = ({ name, value, unit, onChange, example }: any) => (
    <div className="row" style={{ minHeight: 64, borderBottom: '2px solid #F1EEE9', flexWrap: 'wrap', gap: 16 }}>
      <b style={{ fontSize: 18, flex: 1, minWidth: 160 }}>{name}</b>
      <input className="input" type="number" min={0} step="0.5" value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={name} style={{ width: 110, height: 48, textAlign: 'right', fontSize: 19, background: '#fff' }} />
      <span className="note" style={{ width: 70 }}>{unit}</span>
      <span className="pill p-gold" style={{ height: 36, fontSize: 15, minWidth: 240 }}>{example}</span>
    </div>
  );
  const big = rule.base.sizeSurcharge.find((s) => s.maxSideMm > 45);
  return (
    <>
      <div className="card" style={{ padding: '10px 24px' }}>
        <Row name="把手起步" value={rule.handle.basePoints} unit="分" onChange={(v: number) => setRule({ ...rule, handle: { basePoints: v } })} example={ex?.handles?.[0] ? `举例：${shortTitle(ex.handles[0].title)} = ${ex.handles[0].points} 分` : '每个把手可单独定价'} />
        <Row name="印章底座起步" value={rule.base.basePoints} unit="分" onChange={(v: number) => setRule({ ...rule, base: { ...rule.base, basePoints: v } })} example={ex ? `举例：${ex.bases[0].label} = ${ex.bases[0].points} 分` : ''} />
        <Row name="普通料（PLA）" value={rule.materialPointsPerGram.PLA} unit="分 / 克" onChange={(v: number) => setRule({ ...rule, materialPointsPerGram: { ...rule.materialPointsPerGram, PLA: v } })} example={ex?.handles?.[1] ? `举例：${shortTitle(ex.handles[1].title)} = ${ex.handles[1].points} 分` : ''} />
        <Row name="耐用料（PETG）" value={rule.materialPointsPerGram.PETG} unit="分 / 克" onChange={(v: number) => setRule({ ...rule, materialPointsPerGram: { ...rule.materialPointsPerGram, PETG: v } })} example="暂时只在店内使用" />
        {big && <Row name="大号底座（4.5 厘米以上）" value={big.points} unit="分" onChange={(v: number) => setRule({ ...rule, base: { ...rule.base, sizeSurcharge: rule.base.sizeSurcharge.map((s) => (s === big ? { ...s, points: v } : s)) } })} example={ex ? `举例：${ex.bases[1].label} = ${ex.bases[1].points} 分` : ''} />}
      </div>
      <div className="row"><button className="btn btn-g" disabled={save.isPending} onClick={() => save.mutate()}>保存</button><p className="note" style={{ fontSize: 16 }}>改了以后，之后的兑换按新价格算；已经提交的不变。每个把手的单独价格在「把手」里改。</p></div>
      {toast && <Toast msg={toast} onDone={() => setToast(null)} />}
    </>
  );
}

// ---- 把手积分：一张表改完所有把手要多少分（单个改 / 多选批量改）----
type Bulk = { mode: 'set' | 'percent' | 'rule'; value: number };
function HandlePoints() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['models', 'all'], queryFn: () => api<{ items: Model[] }>('/models?all=1') });
  const [view, setView] = useState('LISTED'), [grade, setGrade] = useState<'LOW' | 'HIGH' | 'ALL'>('ALL'), [kw, setKw] = useState(''), [shown, setShown] = useState(100);
  const [edits, setEdits] = useState<Record<string, string>>({}), [sel, setSel] = useState<string[]>([]), [saved, setSaved] = useState<string | null>(null);
  const [bulk, setBulk] = useState<Bulk | null>(null), [setTo, setSetTo] = useState(''), [pct, setPct] = useState(''), [toast, setToast] = useState<{ m: string; ok: boolean } | null>(null);
  const all = q.data?.items ?? [];
  const groups: [string, string, (m: Model) => boolean][] = [
    ['LISTED', '在把手库里', (m) => m.status === 'LISTED'],
    ['FILE', '有文件的（含未上架）', (m) => m.status !== 'NEEDS_FILE'],
    ['ALL', '全部', () => true],
  ];
  const k = kw.trim().toLowerCase();
  const items = all.filter(groups.find((g) => g[0] === view)![2]).filter((m) => gradeMatches(m.gradeBand, grade))
    .filter((m) => !k || m.title.toLowerCase().includes(k));
  const one = useMutation({
    // 等列表刷新完再清掉输入框里的改动，避免数字闪回旧值
    mutationFn: async (p: { id: string; points: number | null }) => { await api(`/admin/models/${p.id}`, { method: 'PATCH', body: { points: p.points } }); await qc.refetchQueries({ queryKey: ['models', 'all'] }); },
    onSuccess: (_, p) => { setEdits((e) => { const n = { ...e }; delete n[p.id]; return n; }); setSaved(p.id); qc.invalidateQueries({ queryKey: ['models'], refetchType: 'none' }); setTimeout(() => setSaved((x) => (x === p.id ? null : x)), 1800); },
    onError: (e: any) => setToast({ m: e.message, ok: false }),
  });
  const saveOne = (m: Model) => { const v = edits[m.id]; if (v == null) return; const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 5000) return setToast({ m: '积分要是 1 到 5000 的整数', ok: false }); if (n === m.price && m.customPrice) return; one.mutate({ id: m.id, points: n }); };
  const visIds = items.slice(0, shown).map((m) => m.id);
  const allOn = visIds.length > 0 && visIds.every((id) => sel.includes(id));
  return (
    <>
      <div className="card col" style={{ padding: 16, gap: 4, background: '#F3FAFE', borderColor: '#BFE3F7' }}>
        <b style={{ fontSize: 17, color: '#0B66A0' }}>在格子里直接改分数，按回车或点「保存」就生效</b>
        <span className="note" style={{ fontSize: 14 }}>没单独定过的按「计价规则」自动算（克重 × 每克积分 + 起步分）。改了只影响之后的兑换，已经下单的不变。要一次改很多个，就勾选后用下面的批量按钮。</span>
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
        <Tabs value={view} onChange={(v) => { setView(v); setSel([]); }} names={groups.map(([g, l, f]) => [g, `${l} · ${all.filter(f).length}`] as [string, string])} />
        <Tabs value={grade} onChange={(v) => { setGrade(v as any); setSel([]); }} names={[['ALL', '全部年级'], ['LOW', '1-2年级'], ['HIGH', '4-6年级']]} />
        <div style={{ position: 'relative', flex: 1, minWidth: 220 }}><label htmlFor="pq2" className="sr">搜把手</label><input id="pq2" className="input" placeholder="搜名字" value={kw} onChange={(e) => setKw(e.target.value)} style={{ paddingLeft: 48, background: '#fff', height: 46 }} /><span style={{ position: 'absolute', left: 14, top: 11, color: '#6E6E6E' }}><Icon n="search" /></span></div>
      </div>
      {q.isLoading ? <Loading /> : !items.length ? <Empty text={view === 'LISTED' ? '把手库里还没有把手。先到「把手（模型）」补文件上架' : '没有符合的把手'} /> :
        <div className="card" style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr>
          <th style={{ width: 40 }} data-coach="hp-check"><input type="checkbox" aria-label="全选这一页" checked={allOn} onChange={() => setSel(allOn ? sel.filter((id) => !visIds.includes(id)) : [...new Set([...sel, ...visIds])])} style={{ width: 20, height: 20 }} /></th>
          <th>把手</th><th>年级</th><th>重量</th><th>近 30 天换了</th><th>现在要</th><th>改成</th><th /></tr></thead><tbody>
          {items.slice(0, shown).map((m, mi) => { const e = edits[m.id]; const dirty = e != null && e !== String(m.price); return (
            <tr key={m.id} style={{ background: sel.includes(m.id) ? '#F3FAFE' : undefined }}>
              <td><input type="checkbox" aria-label={`选择${m.title}`} checked={sel.includes(m.id)} onChange={() => setSel(sel.includes(m.id) ? sel.filter((x) => x !== m.id) : [...sel, m.id])} style={{ width: 20, height: 20 }} /></td>
              <td><span className="row" style={{ gap: 10 }}><span style={{ width: 40 }}><HandleImg coverKey={m.coverKey} title={m.title} /></span><span className="col" style={{ gap: 0, maxWidth: 300 }}><b className="clamp2" style={{ whiteSpace: 'normal' }} title={m.title}>{shortTitle(m.title)}</b>{m.status !== 'LISTED' && <span className="note" style={{ fontSize: 12 }}>{MODEL_STATUS[m.status][1]}</span>}</span></span></td>
              <td className="muted">{gradeLabel(m.gradeBand)}</td>
              <td className="muted">{m.estGrams ? `${m.estGrams} 克` : '—'}</td>
              <td className="muted">{m.popular30 ? `${m.popular30} 次` : '—'}</td>
              <td><span className="coin" style={{ fontSize: 17 }}><Coin s={15} />{m.price}</span> <span className={`pill ${m.customPrice ? 'p-wis' : 'p-gray'}`} style={{ fontSize: 12, height: 24, padding: '0 8px' }}>{m.customPrice ? '自己定的' : '自动算'}</span></td>
              <td data-coach={mi === 0 ? 'hp-input' : undefined}><input className="input" inputMode="numeric" aria-label={`${m.title}的积分`} value={e ?? String(m.price)} onChange={(ev) => setEdits({ ...edits, [m.id]: ev.target.value.replace(/\D/g, '').slice(0, 4) })}
                onKeyDown={(ev) => { if (ev.key === 'Enter') saveOne(m); if (ev.key === 'Escape') setEdits((x) => { const n = { ...x }; delete n[m.id]; return n; }); }}
                style={{ width: 96, height: 42, textAlign: 'right', fontSize: 18, fontWeight: 900, background: dirty ? '#FFF9E8' : '#fff', borderColor: dirty ? '#F3D98C' : undefined }} /></td>
              <td style={{ minWidth: 150 }}>{dirty ? <button className="btn btn-g btn-sm" style={{ minHeight: 40 }} disabled={one.isPending} onClick={() => saveOne(m)}>保存</button>
                : saved === m.id ? <span style={{ color: '#2B6E1C', fontWeight: 900 }}><Icon n="check" s={18} w={3} />改好了</span>
                : m.customPrice ? <button className="link" style={{ fontSize: 14 }} onClick={() => one.mutate({ id: m.id, points: null })}>恢复自动算</button> : null}</td>
            </tr>); })}
        </tbody></table></div>}
      {items.length > shown && <button className="btn btn-w" style={{ alignSelf: 'center' }} onClick={() => setShown(shown + 100)}>再显示 {Math.min(100, items.length - shown)} 个（还有 {items.length - shown} 个）</button>}
      {sel.length > 0 && <div className="card row a-fade" style={{ padding: '14px 18px', gap: 12, position: 'sticky', bottom: 16, flexWrap: 'wrap', borderColor: '#7CC4EE', boxShadow: '0 8px 24px rgba(0,0,0,.12)' }}>
        <b style={{ fontSize: 18 }}>已选 {sel.length} 个</b>
        <span className="row" style={{ gap: 6 }}>统一设为<input className="input" inputMode="numeric" aria-label="统一设为多少分" value={setTo} onChange={(e) => setSetTo(e.target.value.replace(/\D/g, '').slice(0, 4))} style={{ width: 80, height: 42, textAlign: 'right', background: '#fff' }} />分<button className="btn btn-b btn-sm" disabled={!setTo} onClick={() => setBulk({ mode: 'set', value: Number(setTo) })}>预览</button></span>
        <span className="row" style={{ gap: 6 }}>都涨/降<input className="input" aria-label="涨跌百分比" placeholder="如 10 或 -20" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^\d-]/g, '').slice(0, 4))} style={{ width: 110, height: 42, textAlign: 'right', background: '#fff' }} />%<button className="btn btn-b btn-sm" disabled={!pct || pct === '-'} onClick={() => setBulk({ mode: 'percent', value: Number(pct) })}>预览</button></span>
        <button className="btn btn-w btn-sm" onClick={() => setBulk({ mode: 'rule', value: 0 })}>恢复自动算</button>
        <button className="link" style={{ marginLeft: 'auto' }} onClick={() => setSel([])}>不选了</button>
      </div>}
      <Coach id="a-hp" enabled={items.length > 0} finishText="会改把手积分了！" steps={[
        { target: 'hp-input', title: '在格子里改分数，按回车保存', text: '改了只影响之后的兑换，已经下单的不变。', done: saved != null || sel.length > 0 },
        { target: 'hp-check', title: '要一次改很多个？先勾选', text: '勾选后，底部会出现「统一设为」「都涨/降 %」「恢复自动算」，先预览再确定。', done: sel.length > 0 },
      ]} />
      {bulk && <BulkPreview ids={sel} bulk={bulk} onClose={() => setBulk(null)} onDone={async (n) => { await qc.refetchQueries({ queryKey: ['models', 'all'] }); setBulk(null); setSel([]); setSetTo(''); setPct(''); setToast({ m: `改好了 ${n} 个把手的积分`, ok: true }); }} />}
      {toast && <Toast msg={toast.m} ok={toast.ok} onDone={() => setToast(null)} />}
    </>
  );
}

function BulkPreview({ ids, bulk, onClose, onDone }: { ids: string[]; bulk: Bulk; onClose: () => void; onDone: (n: number) => void | Promise<void> }) {
  const prev = useQuery({ queryKey: ['bulk-preview', ids.join(','), bulk.mode, bulk.value], queryFn: () => api<{ rows: { id: string; title: string; from: number; to: number }[] }>('/admin/models/bulk-price', { body: { ids, ...bulk }, idem: false }), retry: false });
  const go = useMutation({ mutationFn: () => api<{ rows: any[] }>('/admin/models/bulk-price', { body: { ids, ...bulk, commit: true } }), onSuccess: (r) => onDone(r.rows.length) });
  const rows = prev.data?.rows ?? [];
  const changed = rows.filter((r) => r.from !== r.to);
  const title = bulk.mode === 'set' ? `${ids.length} 个把手都设为 ${bulk.value} 分` : bulk.mode === 'percent' ? `${ids.length} 个把手都${bulk.value >= 0 ? '涨' : '降'} ${Math.abs(bulk.value)}%` : `${ids.length} 个把手恢复按规则自动算`;
  return (
    <Modal label="批量改积分" onClose={onClose}>
      <h2 style={{ fontSize: 22, fontWeight: 900 }}>{title}</h2>
      {prev.isLoading ? <Loading text="正在算" /> : prev.error ? <p className="err">{(prev.error as any).message}</p> : <>
        <p className="note">{changed.length} 个会变，{rows.length - changed.length} 个不变。只影响之后的兑换。</p>
        <div className="card" style={{ maxHeight: 320, overflowY: 'auto' }}><table className="tbl"><thead><tr><th>把手</th><th>现在</th><th>改成</th></tr></thead><tbody>
          {changed.slice(0, 200).map((r) => <tr key={r.id}><td className="clamp2" style={{ whiteSpace: 'normal', maxWidth: 280 }}>{shortTitle(r.title)}</td><td className="muted">{r.from}</td><td><b style={{ color: r.to > r.from ? '#B42A22' : '#2B6E1C' }}>{r.to}</b></td></tr>)}
        </tbody></table></div>
        {go.error && <p className="err">{(go.error as any).message}</p>}
        <div className="row"><button className="btn btn-g" style={{ flex: 2 }} disabled={go.isPending} onClick={() => go.mutate()}>{go.isPending ? '正在保存…' : '确定这样改'}</button><button className="btn btn-w" style={{ flex: 1 }} onClick={onClose}>算了</button></div>
      </>}
    </Modal>
  );
}

const MODEL_STATUS: Record<string, [string, string]> = {
  NEEDS_FILE: ['p-gold', '缺文件'], VALIDATING: ['p-wis', '正在检查'], READY: ['p-sky', '检查通过，未上架'], LISTED: ['p-bam', '在把手库里'],
  UNLISTED: ['p-gray', '已下架'], INVALID: ['p-red', '没通过检查'], DRAFT: ['p-gray', '草稿'],
};
const MODEL_PAGE = 60;

function ModelsTab() {
  const qc = useQueryClient();
  const practice = inPracticeMode(), queryKey = practice ? ['models', 'practice', 'all'] : ['models', 'all'], queryRoot = practice ? ['models', 'practice'] : ['models'];
  const manual = useToday(!practice).data?.printMode !== 'AUTO';
  const q = useQuery({ queryKey, queryFn: () => api<{ items: Model[] }>('/models?all=1'), refetchInterval: (qq) => (qq.state.data?.items.some((m) => m.status === 'VALIDATING') ? 4000 : false) });
  const [view, setView] = useState(practice ? 'ALL' : 'NEEDS_FILE'), [grade, setGrade] = useState<'LOW' | 'HIGH' | 'ALL'>('ALL'), [kw, setKw] = useState(''), [shown, setShown] = useState(MODEL_PAGE);
  const [add, setAdd] = useState(false), [edit, setEdit] = useState<Model | null>(null), [upload, setUpload] = useState<Model | null>(null), [toast, setToast] = useState<{ m: string; ok: boolean } | null>(null);
  const act = useMutation({ mutationFn: (p: { id: string; a: string }) => api(`/admin/models/${p.id}/${p.a}`, { method: 'POST' }), onSuccess: () => qc.invalidateQueries({ queryKey: queryRoot }), onError: (e: any) => setToast({ m: e.message, ok: false }) });
  const all = q.data?.items ?? [];
  const groups: [string, string, (m: Model) => boolean][] = [
    ['NEEDS_FILE', '缺文件', (m) => m.status === 'NEEDS_FILE'],
    ['WORK', '检查中 / 没通过 / 未上架', (m) => ['VALIDATING', 'INVALID', 'READY', 'UNLISTED', 'DRAFT'].includes(m.status)],
    ['LISTED', '在把手库里', (m) => m.status === 'LISTED'],
    ['ALL', '全部', () => true],
  ];
  const inView = all.filter(groups.find((g) => g[0] === view)![2]).filter((m) => gradeMatches(m.gradeBand, grade) && (grade === 'ALL' || m.gradeBand === grade || m.gradeBand === 'BOTH'));
  const k = kw.trim().toLowerCase();
  const items = k ? inView.filter((m) => m.title.toLowerCase().includes(k) || (m.sourceAuthor ?? '').toLowerCase().includes(k)) : inView;
  const reset = () => setShown(MODEL_PAGE);
  return (
    <>
      <div className="card col" style={{ padding: 18, gap: 8, background: '#FFF6D6', borderColor: '#F3D98C' }}>
        <b style={{ fontSize: 18, color: '#8A5D00' }}>怎么把模型放进把手库</b>
        <span className="big" style={{ fontSize: 16, color: '#8A5D00' }}>① 点「去 MakerWorld 下载」，下载 STL 或 3MF，顺手存一张模型照片　② 回来点「上传文件」，选文件和照片　③ {manual ? '上传好就直接放进把手库，老师马上能选（积分在「把手积分」里改）' : '系统自动装上卡扣，检查通过后自动放进把手库'}</span>
        <span className="note" style={{ fontSize: 14 }}>模型版权归原作者。请按 MakerWorld 上每个模型的授权使用；不允许商用或二次分发的，只在店内给学生做。</span>
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
        <Tabs value={view} onChange={(v) => { setView(v); reset(); }} names={groups.map(([k2, l, f]) => [k2, `${l} · ${all.filter(f).length}`] as [string, string])} />
        {!practice && <button className="btn btn-w btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setAdd(true)}><Icon n="plus" w={3} />加一个清单外的把手</button>}
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
        <Tabs value={grade} onChange={(v) => { setGrade(v as any); reset(); }} names={[['ALL', '全部年级'], ['LOW', '1-2年级'], ['HIGH', '4-6年级']]} />
        <div style={{ position: 'relative', flex: 1, minWidth: 240 }}><label htmlFor="mq" className="sr">搜模型</label><input id="mq" className="input" placeholder="搜名字或作者" value={kw} onChange={(e) => { setKw(e.target.value); reset(); }} style={{ paddingLeft: 48, background: '#fff', height: 48 }} /><span style={{ position: 'absolute', left: 14, top: 12, color: '#6E6E6E' }}><Icon n="search" /></span></div>
      </div>
      {q.isLoading ? <Loading /> : items.length === 0 ? <Empty text={view === 'NEEDS_FILE' ? '没有缺文件的模型了' : '这里没有模型'} /> : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 16 }}>
        {items.slice(0, shown).map((m) => (
          <div key={m.id} className="card col" style={{ padding: 14, gap: 8 }}>
            <HandleImg coverKey={m.coverKey} title={m.title} />
            <b className="clamp2" style={{ fontSize: 17 }} title={m.title}>{shortTitle(m.title)}</b>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}><span className={`pill ${MODEL_STATUS[m.status][0]}`}>{MODEL_STATUS[m.status][1]}</span><span className="pill p-gray">{gradeLabel(m.gradeBand)}</span><span className="pill p-gray">{m.category}</span></div>
            {m.sourceAuthor && <span className="note" style={{ fontSize: 14 }}>作者 {m.sourceAuthor}{m.sourceRating ? ` · ${m.sourceRating.toFixed(2)} 分` : ''}</span>}
            {m.status === 'INVALID' && <span className="err" style={{ fontSize: 14 }}>{m.invalidReason}</span>}
            {m.status === 'VALIDATING' && m.autoList && <span className="note" style={{ fontSize: 14 }}>通过后自动上架</span>}
            {m.estSeconds ? <span className="note" style={{ fontSize: 14 }}>约 {Math.round(m.estSeconds / 60)} 分钟 · {m.estGrams} 克 · <Coin s={14} />{m.price} 分</span> : null}
            <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 'auto' }}>
              {m.sourceUrl && ['NEEDS_FILE', 'INVALID'].includes(m.status) && <a className="btn btn-w btn-sm" href={m.sourceUrl} target="_blank" rel="noopener noreferrer"><Icon n="download" />去 MakerWorld 下载</a>}
              {!practice && m.status !== 'VALIDATING' && m.status !== 'LISTED' && <button className="btn btn-b btn-sm" onClick={() => setUpload(m)}><Icon n="upload" />{m.status === 'NEEDS_FILE' ? '上传文件' : '换文件'}</button>}
              {['READY', 'UNLISTED'].includes(m.status) && <button className="btn btn-g btn-sm" onClick={() => act.mutate({ id: m.id, a: 'list' })}>放到把手库</button>}
              {m.status === 'LISTED' && <button className="btn btn-w btn-sm" onClick={() => act.mutate({ id: m.id, a: 'unlist' })}>下架</button>}
              {m.status === 'INVALID' && m.sourceUrl == null && <button className="btn btn-w btn-sm" onClick={() => act.mutate({ id: m.id, a: 'validate' })}>再检查一次</button>}
              <button className="btn btn-w btn-sm" onClick={() => setEdit(m)}>改</button>
            </div>
          </div>))}
      </div>}
      {items.length > shown && <button className="btn btn-w" style={{ alignSelf: 'center' }} onClick={() => setShown(shown + MODEL_PAGE)}>再显示 {Math.min(MODEL_PAGE, items.length - shown)} 个（还有 {items.length - shown} 个）</button>}
      {add && <AddModel onClose={() => setAdd(false)} onDone={() => { setAdd(false); setToast({ m: manual ? '上传好了，有照片的已经放进把手库' : '上传好了，正在检查（约 1 分钟）', ok: true }); qc.invalidateQueries({ queryKey: ['models'] }); }} />}
      {upload && <UploadModelFile m={upload} manual={manual} onClose={() => setUpload(null)} onDone={(auto) => { setUpload(null); setToast({ m: manual ? (auto ? '上传好了，已经放进把手库' : '上传好了，点「放到把手库」就能让老师选') : auto ? '上传好了，检查通过后自动上架（约 1 分钟）' : '上传好了，正在检查（约 1 分钟）', ok: true }); qc.invalidateQueries({ queryKey: ['models'] }); }} />}
      {edit && <EditModel m={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); qc.invalidateQueries({ queryKey: ['models'] }); }} />}
      {toast && <Toast msg={toast.m} ok={toast.ok} onDone={() => setToast(null)} />}
    </>
  );
}

function UploadModelFile({ m, onClose, onDone, manual }: { m: Model; onClose: () => void; onDone: (autoList: boolean) => void; manual?: boolean }) {
  const [file, setFile] = useState<File | null>(null), [cover, setCover] = useState<File | null>(null), [auto, setAuto] = useState(true), [err, setErr] = useState<string | null>(null);
  const needCover = auto && !m.coverKey && !cover;
  const go = useMutation({
    mutationFn: () => { const f = new FormData(); f.set('file', file!); if (cover) f.set('cover', cover); f.set('autoList', auto ? '1' : '0'); return api(`/admin/models/${m.id}/file`, { form: f }); },
    onSuccess: () => onDone(auto), onError: (e: any) => setErr(e.message),
  });
  return (
    <Modal label="上传模型文件" onClose={onClose}>
      <h2 style={{ fontSize: 22, fontWeight: 900 }}>{shortTitle(m.title)}</h2>
      {m.sourceUrl && <a className="link" href={m.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ alignSelf: 'flex-start' }}><Icon n="download" />还没下载？去 MakerWorld 下载</a>}
      <div className="field"><label htmlFor="uf">造型文件（STL 或 3MF；多零件的选「把手」那一个，底部要是平的）</label><input id="uf" type="file" accept=".stl,.3mf" className="input" style={{ height: 'auto', padding: 12 }} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
      <div className="field"><label htmlFor="uc">照片（老师挑把手时看的）{m.coverKey ? '，已经有了可以不选' : ''}</label><input id="uc" type="file" accept="image/png,image/jpeg,image/webp" className="input" style={{ height: 'auto', padding: 12 }} onChange={(e) => setCover(e.target.files?.[0] ?? null)} /></div>
      <label className="row" style={{ gap: 10, fontWeight: 800 }}><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} style={{ width: 22, height: 22 }} />{manual ? '上传好就放进把手库' : '检查通过后自动放进把手库'}</label>
      {needCover && file && <p className="err">要自动上架的话，请同时选一张照片</p>}
      {err && <p className="err">{err}</p>}
      <button className="btn btn-g" disabled={!file || needCover || go.isPending} onClick={() => go.mutate()}>{go.isPending ? '正在上传…' : manual ? '上传' : '上传并检查'}</button>
      <p className="note" style={{ fontSize: 14 }}>{manual ? '文件原样保存，平台技术员制作时会处理卡扣。' : '系统会把 QD18 卡扣装到模型底部。底部太小、不是平的或模型不封闭，会提示「没通过检查」，可以换个文件再试。'}</p>
    </Modal>
  );
}

function AddModel({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null), [cover, setCover] = useState<File | null>(null), [title, setTitle] = useState(''), [cat, setCat] = useState<string>('动物'), [grade, setGrade] = useState('BOTH'), [lic, setLic] = useState(''), [err, setErr] = useState<string | null>(null);
  const go = useMutation({
    mutationFn: () => { const f = new FormData(); f.set('file', file!); if (cover) f.set('cover', cover); f.set('title', title); f.set('category', cat); f.set('gradeBand', grade); f.set('licenseNote', lic); return api('/admin/models', { form: f }); },
    onSuccess: onDone, onError: (e: any) => setErr(e.message),
  });
  return (
    <Modal label="加一个把手" onClose={onClose}>
      <h2 style={{ fontSize: 24, fontWeight: 900 }}>加一个清单外的把手</h2>
      <div className="field"><label htmlFor="mf">造型文件（STL 或 3MF，底部要是平的）</label><input id="mf" type="file" accept=".stl,.3mf" className="input" style={{ height: 'auto', padding: 12 }} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
      <div className="field"><label htmlFor="mc">照片（老师挑把手时看的）</label><input id="mc" type="file" accept="image/png,image/jpeg,image/webp" className="input" style={{ height: 'auto', padding: 12 }} onChange={(e) => setCover(e.target.files?.[0] ?? null)} /></div>
      <div className="field"><label htmlFor="mt">叫什么</label><input id="mt" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} placeholder="比如：小熊" /></div>
      <div className="col" style={{ gap: 8 }}><span className="lbl">放在哪一类</span><div className="row" style={{ flexWrap: 'wrap' }}>{MODEL_CATEGORIES.map((c) => <button key={c} className={`chip${cat === c ? ' on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div></div>
      <div className="col" style={{ gap: 8 }}><span className="lbl">适合几年级</span><div className="row" style={{ flexWrap: 'wrap' }}>{GRADE_BANDS.map((g) => <button key={g.id} className={`chip${grade === g.id ? ' on' : ''}`} onClick={() => setGrade(g.id)}>{g.label}</button>)}</div></div>
      <div className="field"><label htmlFor="ml">哪来的（必填，防止侵权）</label><input id="ml" className="input" value={lic} onChange={(e) => setLic(e.target.value)} placeholder="比如：本店原创设计" maxLength={100} /></div>
      {err && <p className="err">{err}</p>}
      <button className="btn btn-g" disabled={!file || !title || !lic || go.isPending} onClick={() => go.mutate()}>{go.isPending ? '正在上传…' : '上传并检查'}</button>
    </Modal>
  );
}

function EditModel({ m, onClose, onDone }: { m: Model; onClose: () => void; onDone: () => void }) {
  const practice = inPracticeMode();
  const [title, setTitle] = useState(m.title), [cat, setCat] = useState(m.category), [grade, setGrade] = useState<string>(m.gradeBand), [custom, setCustom] = useState<boolean>(m.customPrice), [points, setPoints] = useState<number>(m.price), [cover, setCover] = useState<File | null>(null), [err, setErr] = useState<string | null>(null);
  const go = useMutation({
    mutationFn: async () => { if (cover) { const f = new FormData(); f.set('cover', cover); await api(`/admin/models/${m.id}/cover`, { form: f }); } return api(`/admin/models/${m.id}`, { method: 'PATCH', body: { title, category: cat, gradeBand: grade, points: custom ? points : null } }); },
    onSuccess: onDone, onError: (e: any) => setErr(e.message),
  });
  return (
    <Modal label="改把手" onClose={onClose}>
      <h2 style={{ fontSize: 22, fontWeight: 900 }}>改「{shortTitle(m.title)}」</h2>
      <div className="field"><label htmlFor="et">叫什么（老师挑的时候看到的名字）</label><input id="et" className="input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} /></div>
      <div className="col" style={{ gap: 8 }}><span className="lbl">分类</span><div className="row" style={{ flexWrap: 'wrap' }}>{MODEL_CATEGORIES.map((c) => <button key={c} className={`chip${cat === c ? ' on' : ''}`} onClick={() => setCat(c)}>{c}</button>)}</div></div>
      <div className="col" style={{ gap: 8 }}><span className="lbl">适合几年级</span><div className="row" style={{ flexWrap: 'wrap' }}>{GRADE_BANDS.map((g) => <button key={g.id} className={`chip${grade === g.id ? ' on' : ''}`} onClick={() => setGrade(g.id)}>{g.label}</button>)}</div></div>
      <div className="col" style={{ gap: 8 }}><span className="lbl">要多少分</span>
        <div className="grid2"><button className={`choice${!custom ? ' on' : ''}`} onClick={() => setCustom(false)}>按规则自动算</button><button className={`choice${custom ? ' on' : ''}`} onClick={() => setCustom(true)}>自己定</button></div>
        {custom && <input className="input" type="number" min={1} value={points} onChange={(e) => setPoints(Number(e.target.value))} aria-label="积分" />}</div>
      {!practice && <div className="field"><label htmlFor="ec">换照片（可以不换）</label><input id="ec" type="file" accept="image/*" className="input" style={{ height: 'auto', padding: 12 }} onChange={(e) => setCover(e.target.files?.[0] ?? null)} /></div>}
      {m.sourceUrl && <a className="link" href={m.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ alignSelf: 'flex-start' }}>MakerWorld 原页面</a>}
      {err && <p className="err">{err}</p>}
      <button className="btn btn-g" disabled={go.isPending} onClick={() => go.mutate()}>保存</button>
    </Modal>
  );
}

function FontsTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['fonts'], queryFn: () => api<{ items: any[] }>('/fonts') });
  const [file, setFile] = useState<File | null>(null), [name, setName] = useState(''), [tag, setTag] = useState('篆'), [lic, setLic] = useState(''), [err, setErr] = useState<string | null>(null);
  const go = useMutation({ mutationFn: () => { const f = new FormData(); f.set('file', file!); f.set('name', name); f.set('styleTag', tag); f.set('licenseNote', lic); return api('/admin/fonts', { form: f }); }, onSuccess: () => { setFile(null); setName(''); setLic(''); qc.invalidateQueries({ queryKey: ['fonts'] }); }, onError: (e: any) => setErr(e.message) });
  return (
    <>
      <p className="note" style={{ fontSize: 16 }}>学生设计印章底座时用的字体。只上传已经取得授权的字体；每种「样子」会自动用对应类型的字体。</p>
      <div className="card" style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>字体</th><th>类型</th><th>授权</th></tr></thead><tbody>
        {q.data?.items.map((f) => <tr key={f.id}><td>{f.name}</td><td>{f.styleTag}</td><td>{f.licenseNote}</td></tr>)}</tbody></table>{q.data && !q.data.items.length && <p className="note" style={{ padding: 16 }}>还没有字体，学生暂时只能做把手</p>}</div>
      <div className="card col" style={{ padding: 20, maxWidth: 560 }}>
        <b className="big">加一个字体</b>
        <input type="file" accept=".ttf,.otf,.ttc,.woff,.woff2" className="input" style={{ height: 'auto', padding: 12 }} onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="字体文件" />
        <input className="input" placeholder="字体名字" value={name} onChange={(e) => setName(e.target.value)} aria-label="字体名字" />
        <div className="row" style={{ flexWrap: 'wrap' }}>{['篆', '隶', '楷', '行', '宋', '黑'].map((t) => <button key={t} className={`chip${tag === t ? ' on' : ''}`} onClick={() => setTag(t)}>{t}书</button>)}</div>
        <input className="input" placeholder="授权说明（必填）" value={lic} onChange={(e) => setLic(e.target.value)} aria-label="授权说明" />
        {err && <p className="err">{err}</p>}
        <button className="btn btn-g" disabled={!file || !name || !lic || go.isPending} onClick={() => go.mutate()}>上传</button>
      </div>
    </>
  );
}

// ---------------- 打印机（A-07）----------------
export function Printers() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['printers'], queryFn: () => api<any>('/admin/printers'), refetchInterval: 10_000 });
  const [add, setAdd] = useState(false), [detail, setDetail] = useState<any>(null), [toast, setToast] = useState<{ m: string; ok: boolean } | null>(null), [token, setToken] = useState<string | null>(null), [confirm, setConfirm] = useState<any>(null);
  const act = useMutation({ mutationFn: (p: { id: string; a: string }) => api(`/admin/printers/${p.id}/${p.a}`, { method: 'POST', body: {} }), onSuccess: () => { setConfirm(null); qc.invalidateQueries(); }, onError: (e: any) => { setConfirm(null); setToast({ m: e.message, ok: false }); } });
  const gw = useMutation({ mutationFn: () => api<{ token: string }>('/admin/gateways', { body: { name: '门店网关' } }), onSuccess: (r) => { setToken(r.token); qc.invalidateQueries({ queryKey: ['printers'] }); } });
  const cls: Record<string, string> = { IDLE: 'p-bam', PRINTING: 'p-skyx', RESERVED: 'p-sky', PAUSED: 'p-amber', NEEDS_BED_CLEAR: 'p-amber', ERROR: 'p-red', MAINTENANCE: 'p-gray', OFFLINE: 'p-gray' };
  return (
    <>
      <Head title="打印机" tour="admin-printers" actions={<button className="btn btn-w btn-sm" onClick={() => setAdd(true)}><Icon n="plus" w={3} />加一台</button>} />
      {q.isLoading ? <Loading /> : <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 18 }}>
          {q.data.items.map((p: any) => (
            <div key={p.id} className="card col" style={{ padding: 22, gap: 14 }}>
              <div className="spread"><button className="link" style={{ fontSize: 21, color: '#3C3C3C' }} onClick={() => setDetail(p)}>{p.name}</button><span className={`pill ${cls[p.status]}`} style={{ height: 40, fontSize: 18 }}>{PRINTER_LABEL[p.status as PrinterStatus]}</span></div>
              <p className="big">{p.job ? `${p.job.label}${p.job.remainingMin != null ? ` · 还要 ${p.job.remainingMin} 分钟` : ''}` : p.needsBedClear ? `「${p.lastJobLabel ?? '上一件'}」做好了。拿走成品、清理平台后点下面` : p.maintenance ? (p.maintenanceNote ?? '在修') : p.status === 'OFFLINE' ? '连不上：检查打印机电源和网络' : p.status === 'ERROR' ? '出故障了，到打印机屏幕上看一下' : '可以打印'}</p>
              {p.job && <div className="bar sky"><i style={{ width: `${p.job.progress}%` }} /></div>}
              <div className="row" style={{ flexWrap: 'wrap' }}>
                {p.job && p.status === 'PRINTING' && <button className="btn btn-w btn-sm" onClick={() => setConfirm({ p, a: 'pause', t: `暂停 ${p.name}？` })}><Icon n="pause" />暂停</button>}
                {p.job && p.status === 'PAUSED' && <button className="btn btn-b btn-sm" onClick={() => act.mutate({ id: p.id, a: 'resume' })}><Icon n="play" />继续</button>}
                {p.job && <button className="btn btn-wr btn-sm" onClick={() => setConfirm({ p, a: 'stop', t: `停止 ${p.name} 上的打印？停下后在「打印 · 有问题」里处理退分` })}><Icon n="stop" />停止</button>}
                {p.needsBedClear && !p.job && <button className="btn btn-g" style={{ flex: 1 }} onClick={() => act.mutate({ id: p.id, a: 'bed-clear' })}>平台已清理好</button>}
                {p.maintenance && <button className="btn btn-b btn-sm" onClick={() => act.mutate({ id: p.id, a: 'available' })}>修好了</button>}
              </div>
            </div>))}
          {q.data.items.length === 0 && <Empty text="还没有打印机，先点「加一台」" />}
        </div>
        <section className="card col" style={{ padding: 20 }}>
          <div className="spread"><b className="big">门店网关</b><span className={`pill ${q.data.gatewayOnline ? 'p-bam' : 'p-red'}`}><Icon n="wifi" s={16} w={2.8} />{q.data.gatewayOnline ? '在线' : '没连上'}</span></div>
          {q.data.gateways.filter((g: any) => !g.revokedAt).map((g: any) => <span key={g.id} className="note">{g.name} · 版本 {g.version || '未知'} · 最近联系 {timeAgo(g.lastSeenAt) || '从未'}</span>)}
          <button className="btn btn-w btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => gw.mutate()}>生成网关令牌（安装新网关用）</button>
        </section>
      </>}
      {add && <AddPrinter gateways={q.data.gateways.filter((g: any) => !g.revokedAt)} onClose={() => setAdd(false)} onDone={() => { setAdd(false); setToast({ m: '加好了，网关正在连接', ok: true }); qc.invalidateQueries(); }} />}
      {detail && <Modal label="打印机详情" onClose={() => setDetail(null)}>
        <h2 style={{ fontSize: 24, fontWeight: 900 }}>{detail.name}</h2>
        <div className="col note" style={{ gap: 4 }}><span>型号：{detail.model} · 序列号：{detail.serial}</span><span>IP：{detail.lanIp} · {detail.driver === 'SIMULATED' ? '模拟打印机' : '局域网直连'}{detail.telemetry.firmware ? ` · 固件 ${detail.telemetry.firmware}` : ''}</span>
          <span>温度：喷头 {detail.telemetry.nozzle ?? '-'}° · 热床 {detail.telemetry.bed ?? '-'}°</span><span>最近上报：{timeAgo(detail.lastTelemetryAt) || '没有'}</span></div>
        <b>料盘</b><div className="row" style={{ flexWrap: 'wrap' }}>{detail.telemetry.ams.map((a: any) => <span key={a.slot} className="col" style={{ alignItems: 'center', gap: 2, fontSize: 13, fontWeight: 800 }}><span style={{ width: 32, height: 32, borderRadius: '50%', background: a.hex, border: '2px solid #E6E3DE' }} />{a.material}</span>)}{!detail.telemetry.ams.length && <span className="note">没有料盘信息</span>}</div>
        {detail.telemetry.hms.length > 0 && <div className="err">{detail.telemetry.hms.map((h: any) => h.text ?? h.code).join('；')}</div>}
        <div className="row">{!detail.maintenance && !detail.job && <button className="btn btn-w btn-sm" onClick={() => { act.mutate({ id: detail.id, a: 'maintenance' }); setDetail(null); }}><Icon n="wrench" />设为在修</button>}</div>
        <PrinterDiagnostics printerId={detail.id} />
        <PrinterFileManager printerId={detail.id} />
      </Modal>}
      {confirm && <Modal label="确认" onClose={() => setConfirm(null)}><h2 style={{ fontSize: 22, fontWeight: 900 }}>{confirm.t}</h2><div className="row"><button className="btn btn-r" style={{ flex: 2 }} onClick={() => act.mutate({ id: confirm.p.id, a: confirm.a })}>确定</button><button className="btn btn-w" style={{ flex: 1 }} onClick={() => setConfirm(null)}>算了</button></div></Modal>}
      {token && <Modal label="网关令牌" onClose={() => setToken(null)}><h2 style={{ fontSize: 22, fontWeight: 900 }}>网关令牌（只显示这一次）</h2><code style={{ wordBreak: 'break-all', background: '#F8F6F2', padding: 12, borderRadius: 12 }}>{token}</code><p className="note">写到网关电脑的 /etc/taiyue-gateway/token，然后重启网关服务。</p><button className="btn btn-g" onClick={() => setToken(null)}>记下了</button></Modal>}
      {toast && <Toast msg={toast.m} ok={toast.ok} onDone={() => setToast(null)} />}
    </>
  );
}

function PrinterDiagnostics({ printerId }: { printerId: string }) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['printer-diagnostics', printerId], queryFn: () => api<any>(`/tech/devices/${encodeURIComponent(printerId)}/diagnostics`), refetchInterval: (q) => ['QUEUED', 'RUNNING'].includes(q.state.data?.tests?.[0]?.status) ? 1500 : false });
  const run = useMutation({ mutationFn: () => api<any>(`/tech/devices/${encodeURIComponent(printerId)}/diagnostics`, { method: 'POST', body: {} }), onSuccess: () => qc.invalidateQueries({ queryKey: ['printer-diagnostics', printerId] }) });
  const latest = query.data?.tests?.[0];
  const checks = [['network', '网络'], ['tls', 'TLS 证书'], ['identity', '设备身份'], ['mqttAuth', 'MQTT 认证'], ['subscribe', '遥测订阅'], ['telemetry', '实时遥测'], ['ftps', 'FTPS 只读连接']] as const;
  const busy = ['QUEUED', 'RUNNING'].includes(latest?.status);
  const canRun = !!query.data?.gateway?.online && !!query.data?.printer?.configured;
  return <section className="card col" style={{ padding: 16, gap: 10 }}>
    <div className="spread"><b>连接诊断</b><button className="btn btn-b btn-sm" disabled={run.isPending || busy || !canRun} onClick={() => run.mutate()}>{busy ? '正在检测…' : '运行只读检测'}</button></div>
    <span className="note">网关：{query.data?.gateway?.online ? '在线' : '未连接'} · 最近设备遥测：{timeAgo(query.data?.printer?.lastTelemetryAt) || '没有'}</span>
    {!query.data?.printer?.configured && <span className="note">需要先补齐序列号、局域网地址和访问码。</span>}
    {latest ? <><div className="grid2">{checks.map(([key, label]) => <div className="spread" key={key}><span>{label}</span><b>{latest[key] === 'PASS' ? '通过' : latest[key] === 'FAIL' ? '未通过' : '未检测'}</b></div>)}</div><span className="note">诊断状态：{latest.status}{latest.errorCode ? ` · ${latest.errorCode}` : ''}{latest.completedAt ? ` · ${timeAgo(latest.completedAt)}` : ''}</span></> : <span className="note">尚无诊断记录。检测会验证网络、证书身份、MQTT 遥测和 FTPS 只读连接，不会发送打印命令。</span>}
    {run.isError && <span className="err">{(run.error as Error).message}</span>}
  </section>;
}

function PrinterFileManager({ printerId }: { printerId: string }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null), [onsiteConfirmed, setOnsiteConfirmed] = useState(false);
  const queryKey = ['printer-files', printerId];
  const query = useQuery({ queryKey, queryFn: () => api<any>(`/tech/devices/${encodeURIComponent(printerId)}/files`),
    refetchInterval: (q) => q.state.data?.operations?.some((operation: any) => ['QUEUED', 'RUNNING'].includes(operation.status)) ? 1500 : false });
  const refresh = () => qc.invalidateQueries({ queryKey });
  const list = useMutation({ mutationFn: () => api<any>(`/tech/devices/${encodeURIComponent(printerId)}/files/list`, { method: 'POST', body: {} }), onSuccess: refresh });
  const upload = useMutation({ mutationFn: () => {
    if (!file) throw new Error('请选择切片文件');
    const form = new FormData(); form.set('file', file); form.set('onsiteConfirmed', onsiteConfirmed ? 'true' : 'false');
    return api<any>(`/tech/devices/${encodeURIComponent(printerId)}/files/upload`, { method: 'POST', form, idempotencyKey: crypto.randomUUID() });
  }, onSuccess: () => { setFile(null); setOnsiteConfirmed(false); refresh(); }, onError: refresh });
  const active = query.data?.operations?.some((operation: any) => ['QUEUED', 'RUNNING', 'UNKNOWN'].includes(operation.status));
  const latestList = query.data?.operations?.find((operation: any) => operation.kind === 'LIST' && operation.status === 'DONE');
  const deviceFiles = latestList?.result?.files ?? [];
  const error = list.error ?? upload.error;
  return <section className="card col" style={{ padding: 16, gap: 10 }}>
    <div className="spread"><b>设备文件</b><button className="btn btn-b btn-sm" disabled={list.isPending || !query.data?.canList || active} onClick={() => list.mutate()}>{list.isPending ? '正在读取…' : '读取设备文件'}</button></div>
    <span className="note">FTPS：{query.data?.ftps?.result === 'PASS' ? '已通过' : query.data?.ftps?.result === 'FAIL' ? '未通过' : '未检测'} · {query.data?.ftps?.checkedAt ? timeAgo(query.data.ftps.checkedAt) : '无检测记录'}</span>
    {!query.data?.canList && <span className="note">{query.data?.blockedReason ?? '需要网关在线、设备遥测正常，并在 5 分钟内通过 FTPS 只读连接诊断。'}</span>}
    {active && <span className="note">有文件操作尚未完成或结果待核对，当前不会重复发送。</span>}
    {deviceFiles.length > 0 ? <div className="col" style={{ gap: 6, maxHeight: 180, overflow: 'auto' }}>{deviceFiles.map((item: any, index: number) => <div className="spread" key={`${item.name}-${index}`}><span style={{ overflowWrap: 'anywhere' }}>{item.name}{item.type === 'directory' ? ' /' : ''}</span><span className="note">{item.size == null ? '' : `${(item.size / 1024 / 1024).toFixed(1)} MB`}</span></div>)}</div> : latestList ? <span className="note">设备文件列表为空。</span> : <span className="note">读取操作会连接设备 FTPS，仅列出文件，不会启动打印。</span>}
    <div className="col" style={{ borderTop: '1px solid #E8E4DF', paddingTop: 12, gap: 9 }}>
      <b>上传切片文件</b>
      <span className="note">只接受不超过 24 MiB 的 P2S .gcode.3mf。服务端会检查切片信息和机型；上传需要设备空闲、近期 FTPS 检查通过，并由现场技术员确认。</span>
      <input type="file" accept=".gcode.3mf,application/vnd.ms-package.3dmanufacturing-3dmodel+zip" className="input" style={{ height: 'auto', padding: 10 }} onChange={(event) => setFile(event.target.files?.[0] ?? null)} aria-label="选择 P2S 切片文件" />
      {file && <span className="note">{file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB</span>}
      <label className="row" style={{ alignItems: 'flex-start', gap: 8 }}><input type="checkbox" checked={onsiteConfirmed} onChange={(event) => setOnsiteConfirmed(event.target.checked)} /><span>我在打印机旁，已确认设备空闲，并授权本次上传。</span></label>
      {error && <span className="err">{(error as Error).message}</span>}
      {upload.data?.status && <span className="note">上传任务：{upload.data.status}{upload.data.fileName ? ` · ${upload.data.fileName}` : ''}</span>}
      <button className="btn btn-g" disabled={!file || file.size > 24 * 1024 * 1024 || !onsiteConfirmed || !query.data?.canUpload || active || upload.isPending}
        onClick={() => upload.mutate()}>{upload.isPending ? '正在校验并提交…' : '校验并上传到设备'}</button>
      {query.data?.canList && !query.data?.canUpload && <span className="note">{query.data?.blockedReason ?? '设备当前不空闲，不能上传。'}</span>}
    </div>
    <PrinterTrialPanel printerId={printerId} files={deviceFiles} />
    {query.data?.operations?.length > 0 && <div className="col" style={{ borderTop: '1px solid #E8E4DF', paddingTop: 10, gap: 5 }}><b>最近操作</b>
      {query.data.operations.slice(0, 5).map((operation: any) => <span key={operation.id} className="note">{operation.kind === 'LIST' ? '读取列表' : '上传文件'} · {operation.status}{operation.fileName ? ` · ${operation.fileName}` : ''}{operation.errorCode ? ` · ${operation.errorCode}` : ''}</span>)}
    </div>}
  </section>;
}

function PrinterTrialPanel({ printerId, files }: { printerId: string; files: any[] }) {
  const qc = useQueryClient();
  const [fileName, setFileName] = useState(''), [plateId, setPlateId] = useState(''), [reason, setReason] = useState('');
  const [onsite, setOnsite] = useState(false), [bedCleared, setBedCleared] = useState(false), [fileConfirmed, setFileConfirmed] = useState(false);
  const [controlReason, setControlReason] = useState(''), [controlConfirmed, setControlConfirmed] = useState(false), [speedLevel, setSpeedLevel] = useState(2);
  const [acceptanceNotes, setAcceptanceNotes] = useState(''), [qualityAccepted, setQualityAccepted] = useState(false), [acceptanceConfirmed, setAcceptanceConfirmed] = useState(false), [acceptanceBedCleared, setAcceptanceBedCleared] = useState(false);
  const queryKey = ['printer-native-operations', printerId];
  const operationsQuery = useQuery({ queryKey, queryFn: () => api<any>(`/tech/devices/${encodeURIComponent(printerId)}/native-operations`), refetchInterval: (q) => q.state.data?.operations?.some((op: any) => ['QUEUED','SENT','ACKED','PRINTING','PAUSED','UNKNOWN'].includes(op.status)) ? 1500 : false });
  const safeFiles = files.filter((item) => item.type === 'file' && item.name?.toLowerCase().endsWith('.gcode.3mf') && item.printMetadata?.kind === 'SLICED');
  const selectedFile = safeFiles.find((item) => item.name === fileName);
  const plates = Array.isArray(selectedFile?.printMetadata?.plates) ? selectedFile.printMetadata.plates : [];
  const preflight = useQuery({ queryKey: ['printer-trial-preflight', printerId, fileName, plateId], enabled: !!fileName && plateId !== '', queryFn: () => api<any>(`/tech/devices/${encodeURIComponent(printerId)}/trial-preflight`, { method: 'POST', body: { fileName, plateId: Number(plateId) } }) });
  const refresh = () => { qc.invalidateQueries({ queryKey }); qc.invalidateQueries({ queryKey: ['printer-files', printerId] }); };
  const start = useMutation({ mutationFn: () => api<any>(`/tech/devices/${encodeURIComponent(printerId)}/trial-start`, { method: 'POST', body: { fileName, plateId: Number(plateId), reason, onsiteConfirmed: onsite, bedCleared, testFileConfirmed: fileConfirmed }, idempotencyKey: crypto.randomUUID() }), onSuccess: refresh, onError: refresh });
  const trial = operationsQuery.data?.operations?.find((op: any) => op.kind === 'TRIAL_START' && ['QUEUED','SENT','ACKED','PRINTING','PAUSED','UNKNOWN'].includes(op.status));
  const completedTrial = operationsQuery.data?.operations?.find((op: any) => op.kind === 'TRIAL_START' && op.status === 'COMPLETED' && op.telemetryConfirmedAt);
  const control = useMutation({ mutationFn: (action: 'pause'|'resume'|'stop'|'speed') => api<any>(`/tech/devices/${encodeURIComponent(printerId)}/native-operations/${encodeURIComponent(trial.id)}/control`, { method: 'POST', body: { action, ...(action === 'speed' ? { level: speedLevel } : {}), onsiteConfirmed: controlConfirmed, reason: controlReason }, idempotencyKey: crypto.randomUUID() }), onSuccess: () => { setControlConfirmed(false); setControlReason(''); refresh(); }, onError: refresh });
  const accept = useMutation({ mutationFn: () => api<any>(`/tech/devices/${encodeURIComponent(printerId)}/trial-acceptance`, { method: 'POST', body: { operationId: completedTrial.id, onsiteConfirmed: acceptanceConfirmed, qualityAccepted, bedCleared: acceptanceBedCleared, notes: acceptanceNotes } }), onSuccess: () => { setAcceptanceConfirmed(false); setQualityAccepted(false); setAcceptanceBedCleared(false); refresh(); }, onError: refresh });
  const checks = preflight.data?.checks ?? [];
  return <div className="col" style={{ borderTop: '1px solid #E8E4DF', paddingTop: 12, gap: 10 }}>
    <b>监督试印与 PRINT_READY 验收</b>
    <span className="note">这是现场监督的短时试印流程，最多 10 分钟、10 克；不会创建正式订单或扣积分。仅能使用已校验且最近 FTPS 列表确认存在的文件。</span>
    <div className="field"><label htmlFor={`trial-file-${printerId}`}>试印文件</label><select id={`trial-file-${printerId}`} className="input" value={fileName} onChange={(event) => { setFileName(event.target.value); setPlateId(''); }}><option value="">选择已验证的 .gcode.3mf 文件</option>{safeFiles.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}</select></div>
    {fileName && <div className="field"><label htmlFor={`trial-plate-${printerId}`}>Plate</label><select id={`trial-plate-${printerId}`} className="input" value={plateId} onChange={(event) => setPlateId(event.target.value)}><option value="">选择 Plate</option>{plates.map((plate: any) => <option key={plate.id} value={String(plate.id)}>{plate.name ?? `Plate ${plate.id}`}</option>)}</select></div>}
    {checks.length > 0 && <div className="col" style={{ gap: 5 }}><b>预检 {preflight.data?.ready ? '通过' : '未通过'}</b>{checks.map((item: any) => <span className="note" key={item.id}>{item.ok ? '✓' : '•'} {item.detail}</span>)}</div>}
    <div className="field"><label htmlFor={`trial-reason-${printerId}`}>试印目的</label><input id={`trial-reason-${printerId}`} className="input" value={reason} maxLength={160} onChange={(event) => setReason(event.target.value)} placeholder="例如：验证新喷嘴配置" /></div>
    <label className="row" style={{ alignItems: 'flex-start', gap: 8 }}><input type="checkbox" checked={onsite} onChange={(event) => setOnsite(event.target.checked)} /><span>我在打印机旁并负责全程监督。</span></label>
    <label className="row" style={{ alignItems: 'flex-start', gap: 8 }}><input type="checkbox" checked={bedCleared} onChange={(event) => setBedCleared(event.target.checked)} /><span>我已清理打印床并确认设备周围安全。</span></label>
    <label className="row" style={{ alignItems: 'flex-start', gap: 8 }}><input type="checkbox" checked={fileConfirmed} onChange={(event) => setFileConfirmed(event.target.checked)} /><span>我已核对选中的文件和 Plate，授权开始监督试印。</span></label>
    {(start.error || preflight.error) && <span className="err">{((start.error ?? preflight.error) as Error).message}</span>}
    <button className="btn btn-g" disabled={!preflight.data?.ready || !reason.trim() || !onsite || !bedCleared || !fileConfirmed || start.isPending || !!trial}
      onClick={() => start.mutate()}>{start.isPending ? '正在提交…' : trial ? `试印状态：${trial.status}` : '开始监督试印'}</button>
    {trial && ['PRINTING','PAUSED'].includes(trial.status) && <div className="col" style={{ gap: 8 }}><b>设备控制 · {trial.status}</b>
      <div className="field"><label htmlFor={`control-reason-${printerId}`}>操作原因</label><input id={`control-reason-${printerId}`} className="input" value={controlReason} maxLength={160} onChange={(event) => setControlReason(event.target.value)} placeholder="填写现场判断" /></div>
      <label className="row" style={{ alignItems: 'flex-start', gap: 8 }}><input type="checkbox" checked={controlConfirmed} onChange={(event) => setControlConfirmed(event.target.checked)} /><span>我在设备旁并授权本次操作。</span></label>
      {control.error && <span className="err">{(control.error as Error).message}</span>}
      {trial.status === 'PRINTING' && <div className="row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}><div className="field" style={{ flex: '1 1 180px' }}><label htmlFor={`trial-speed-${printerId}`}>打印速度</label><select id={`trial-speed-${printerId}`} className="input" value={speedLevel} onChange={(event) => setSpeedLevel(Number(event.target.value))}><option value={1}>静音</option><option value={2}>标准</option><option value={3}>运动</option><option value={4}>狂暴</option></select></div><button className="btn btn-w btn-sm" disabled={!controlConfirmed || !controlReason.trim() || control.isPending} onClick={() => control.mutate('speed')}>应用速度档位</button></div>}
      <span className="note">速度调整只作用于这次监督试印，需要现场确认；正式订单不通过此入口控制。</span>
      <div className="row" style={{ flexWrap: 'wrap' }}>{trial.status === 'PRINTING' && <button className="btn btn-w btn-sm" disabled={!controlConfirmed || !controlReason.trim() || control.isPending} onClick={() => control.mutate('pause')}>暂停</button>}{trial.status === 'PAUSED' && <button className="btn btn-w btn-sm" disabled={!controlConfirmed || !controlReason.trim() || control.isPending} onClick={() => control.mutate('resume')}>继续</button>}<button className="btn btn-r btn-sm" disabled={!controlConfirmed || !controlReason.trim() || control.isPending} onClick={() => control.mutate('stop')}>停止试印</button></div>
    </div>}
    {completedTrial && operationsQuery.data?.activationLevel === 'CONNECTED' && <div className="col" style={{ gap: 8 }}><b>现场成品验收</b><div className="field"><label htmlFor={`acceptance-notes-${printerId}`}>验收记录</label><input id={`acceptance-notes-${printerId}`} className="input" value={acceptanceNotes} maxLength={300} onChange={(event) => setAcceptanceNotes(event.target.value)} placeholder="记录成品外观和设备状态" /></div>
      <label className="row" style={{ alignItems: 'flex-start', gap: 8 }}><input type="checkbox" checked={acceptanceConfirmed} onChange={(event) => setAcceptanceConfirmed(event.target.checked)} /><span>我已在现场检查试印成品。</span></label>
      <label className="row" style={{ alignItems: 'flex-start', gap: 8 }}><input type="checkbox" checked={qualityAccepted} onChange={(event) => setQualityAccepted(event.target.checked)} /><span>成品质量符合试印验收要求。</span></label>
      <label className="row" style={{ alignItems: 'flex-start', gap: 8 }}><input type="checkbox" checked={acceptanceBedCleared} onChange={(event) => setAcceptanceBedCleared(event.target.checked)} /><span>我已清理打印床。</span></label>
      {accept.error && <span className="err">{(accept.error as Error).message}</span>}
      <button className="btn btn-b" disabled={!acceptanceNotes.trim() || !acceptanceConfirmed || !qualityAccepted || !acceptanceBedCleared || accept.isPending} onClick={() => accept.mutate()}>记录验收并设为 PRINT_READY</button>
    </div>}
    {operationsQuery.data?.operations?.slice(0, 5).map((op: any) => <span className="note" key={op.id}>试印 / {({ TRIAL_START: '开始', PAUSE: '暂停', RESUME: '继续', STOP: '停止', SPEED: '速度调整' } as Record<string, string>)[op.kind] ?? op.kind} · {op.status}{op.errorCode ? ` · ${op.errorCode}` : ''}</span>)}
  </div>;
}

function AddPrinter({ gateways, onClose, onDone }: { gateways: { id: string; name: string }[]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ name: '', serial: '', lanIp: '', accessCode: '', driver: 'LAN', gatewayId: gateways[0]?.id ?? '' }), [err, setErr] = useState<string | null>(null);
  const go = useMutation({ mutationFn: () => api('/admin/printers', { body: f }), onSuccess: onDone, onError: (e: any) => setErr(e.message) });
  const field = (k: keyof typeof f, label: string, ph = '', type = 'text') => <div className="field"><label htmlFor={`p-${k}`}>{label}</label><input id={`p-${k}`} type={type} className="input" value={f[k]} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>;
  return (
    <Modal label="加一台打印机" onClose={onClose}>
      <h2 style={{ fontSize: 24, fontWeight: 900 }}>加一台打印机</h2>
      <p className="note">{f.driver === 'SIMULATED' ? '模拟打印机只用于软件验收和演示，不会连接或启动真实设备。' : '先在打印机屏幕上打开「局域网模式」和「开发者模式」，在同一页能看到 IP 和 8 位访问码。'}</p>
      <div className="field"><label htmlFor="p-gatewayId">所属网关</label><select id="p-gatewayId" className="input" value={f.gatewayId} onChange={(e) => setF({ ...f, gatewayId: e.target.value })}><option value="">请选择网关</option>{gateways.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>{!gateways.length && <span className="note">请先生成网关令牌，再添加打印机。</span>}</div>
      {field('name', '名字', 'P2S-01')}{field('serial', '序列号', f.driver === 'SIMULATED' ? 'SIM-LOCAL-01' : '在打印机「设置 → 设备」里')}{field('lanIp', 'IP 地址', f.driver === 'SIMULATED' ? '127.0.0.1' : '192.168.1.40')}{f.driver === 'LAN' && field('accessCode', '访问码', '8 位', 'password')}
      <div className="row"><button className={`chip${f.driver === 'LAN' ? ' on' : ''}`} onClick={() => setF({ ...f, driver: 'LAN' })}>真打印机</button><button className={`chip${f.driver === 'SIMULATED' ? ' on' : ''}`} onClick={() => setF({ ...f, driver: 'SIMULATED' })}>模拟打印机（演示用）</button></div>
      {err && <p className="err">{err}</p>}
      <button className="btn btn-g" disabled={!f.name || !f.serial || !f.lanIp || !f.gatewayId || go.isPending} onClick={() => go.mutate()}>加好了</button>
    </Modal>
  );
}

// ---------------- 账号和设置（A-02）----------------
export function Accounts() {
  const practice = inPracticeMode();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') ?? 'people';
  return (
    <>
      <Head title="账号和设置" />
      <Tabs value={tab} onChange={(v) => setSp({ tab: v })} names={practice ? [['people', '练习名单'], ['classes', '班级']] : [['people', '账号'], ['classes', '班级'], ['settings', '设置'], ['audit', '操作记录']]} />
      {tab === 'people' ? <People /> : tab === 'classes' ? <Classes /> : tab === 'settings' ? <SettingsTab /> : <Audit />}
    </>
  );
}

function People() {
  const practice = inPracticeMode();
  const scope = practice ? 'practice' : 'live';
  const qc = useQueryClient();
  const [q, setQ] = useState(''), [role, setRole] = useState(''), [toast, setToast] = useState<string | null>(null), [edit, setEdit] = useState<any>(null), [profile, setProfile] = useState<any>(null), [add, setAdd] = useState(false), [imp, setImp] = useState(false), [secret, setSecret] = useState<{ title: string; rows: { name: string; login: string; pwd: string }[] } | null>(null);
  const list = useQuery({ queryKey: ['accounts', scope, q, role], queryFn: () => api<{ items: any[] }>(`/admin/accounts?${new URLSearchParams({ ...(q ? { q } : {}), ...(role ? { role } : {}) })}`) });
  const classes = useQuery({ queryKey: ['classes', scope], queryFn: () => api<{ items: any[] }>('/classes') });
  const roleName: Record<string, [string, string]> = { STUDENT: ['p-sky', '学生'], TEACHER: ['p-wis', '老师'], ADMIN: ['p-red', '管理员'] };
  return (
    <>
      <div className="row" data-tour="admin-people" style={{ flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: 260 }}><label htmlFor="aq" className="sr">找人</label><input id="aq" className="input" placeholder="输入名字或学号找人" value={q} onChange={(e) => setQ(e.target.value)} style={{ paddingLeft: 48, background: '#fff' }} /><span style={{ position: 'absolute', left: 14, top: 14, color: '#6E6E6E' }}><Icon n="search" /></span></div>
        {(practice ? [['', '全部'], ['STUDENT', '学生'], ['TEACHER', '老师'], ['DISABLED', '已停用']] : [['', '全部'], ['STUDENT', '学生'], ['TEACHER', '老师'], ['ADMIN', '管理员'], ['DISABLED', '已停用']]).map(([k, l]) => <button key={k} className={`chip${role === k ? ' on' : ''}`} onClick={() => setRole(k)}>{l}</button>)}
        <button className="btn btn-w btn-sm" onClick={() => setImp(true)}><Icon n="upload" />{practice ? '练习导入学生' : '从表格导入学生'}</button><button className="btn btn-g btn-sm" onClick={() => setAdd(true)}><Icon n="plus" w={3} />{practice ? '加练习成员' : '加一个人'}</button>
      </div>
      <div className="card" data-tour="admin-teacher-profile" style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>名字</th><th>账号</th><th>身份</th><th>班级</th><th>最近登录</th><th /></tr></thead><tbody>
        {list.data?.items.map((u) => <tr key={u.id}><td><span className="row" style={{ fontSize: 17 }}><Avatar name={u.name} s={36} />{u.name}</span></td><td>{u.login}</td><td>{u.status === 'DISABLED' ? <span className="pill p-gray">已停用</span> : <span className={`pill ${roleName[u.role][0]}`}>{roleName[u.role][1]}</span>}</td><td>{u.classes ?? '—'}</td><td className="muted">{practice ? '仅练习名单' : u.role === 'STUDENT' ? '学生不用登录' : u.lastLoginAt ? timeAgo(u.lastLoginAt) : u.mustChange ? '还没登录过' : '—'}</td><td>{u.role === 'TEACHER' && <button className="btn btn-w btn-sm" style={{ marginRight: 6 }} onClick={() => setProfile(u)}>看档案</button>}<button className="btn btn-w btn-sm" onClick={() => setEdit(u)}>管理</button></td></tr>)}
      </tbody></table></div>
      <div className="row" style={{ padding: '12px 16px', borderRadius: 14, background: practice ? '#EAF6FC' : '#FFF0D5', color: practice ? '#1D6386' : '#9A5200', fontWeight: 800, fontSize: 14 }}><Icon n="alert" />{practice ? '名单只存在当前浏览器内存，不会创建真实账号或登录凭证。' : '修改身份或停用后，这个人所有登录会立即失效；系统至少保留一名管理员'}</div>
      {add && <AddPerson practice={practice} classes={classes.data?.items ?? []} onClose={() => setAdd(false)} onDone={(r) => { setAdd(false); if (r.pwd) setSecret({ title: '账号建好了', rows: [{ ...r, pwd: r.pwd }] }); else setToast(practice ? `${r.name}已加入练习名单，没有创建真实账号。` : `${r.name}加好了（学生不用登录）`); qc.invalidateQueries({ queryKey: ['accounts', scope] }); qc.invalidateQueries({ queryKey: ['classes', scope] }); }} />}
      {imp && <Import practice={practice} onClose={() => setImp(false)} onDone={(n) => { setImp(false); setToast(practice ? `已导入 ${n} 名虚构学生，只保存在练习名单。` : `导入了 ${n} 个学生（学生不用登录）`); qc.invalidateQueries({ queryKey: ['accounts', scope] }); qc.invalidateQueries({ queryKey: ['classes', scope] }); }} />}
      {edit && <EditPerson practice={practice} u={edit} classes={classes.data?.items ?? []} onClose={() => setEdit(null)} onReset={(pwd) => { setSecret({ title: '密码重置好了', rows: [{ name: edit.name, login: edit.login, pwd }] }); setEdit(null); }} onDone={() => { setEdit(null); qc.invalidateQueries({ queryKey: ['accounts', scope] }); qc.invalidateQueries({ queryKey: ['classes', scope] }); }} />}
      {profile && <TeacherProfile teacher={profile} onClose={() => setProfile(null)} />}
      {toast && <Toast msg={toast} onDone={() => setToast(null)} />}
      {secret && <Modal label="临时密码" onClose={() => setSecret(null)}>
        <h2 style={{ fontSize: 22, fontWeight: 900 }}>{secret.title}</h2><p className="note">临时密码只显示这一次。第一次登录会让他们自己改一个新密码。（学生不用登录，没有密码）</p>
        <div className="card" style={{ overflowX: 'auto', maxHeight: 320 }}><table className="tbl"><thead><tr><th>名字</th><th>账号</th><th>临时密码</th></tr></thead><tbody>{secret.rows.map((r) => <tr key={r.login}><td>{r.name}</td><td>{r.login}</td><td><code style={{ fontSize: 17 }}>{r.pwd}</code></td></tr>)}</tbody></table></div>
        <div className="row"><button className="btn btn-w" onClick={() => { const csv = '名字,账号,临时密码\n' + secret.rows.map((r) => `${r.name},${r.login},${r.pwd}`).join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = '临时密码.csv'; a.click(); }}><Icon n="download" />下载表格</button><button className="btn btn-g" style={{ flex: 1 }} onClick={() => setSecret(null)}>记下了</button></div>
      </Modal>}
    </>
  );
}

function TeacherProfile({ teacher, onClose }: { teacher: any; onClose: () => void }) {
  const scope = inPracticeMode() ? 'practice' : 'live';
  const q = useQuery({ queryKey: ['profile-teacher', scope, teacher.id], queryFn: () => api<any>(`/admin/profiles/teachers/${teacher.id}`) });
  return <Modal label="教师动态档案" onClose={onClose}>
    <div className="spread" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}><h2 style={{ flex: 1, minWidth: 180, fontSize: 24, fontWeight: 900 }}>{q.data?.teacher.name ?? '教师动态档案'}{q.data?.teacher && <span className="note" style={{ display: 'block', fontSize: 15, marginTop: 4 }}>{q.data.teacher.login} · {q.data.teacher.status === 'ACTIVE' ? '在职账号' : '已停用'}</span>}</h2><button type="button" className="btn btn-w btn-sm" aria-label="关闭教师动态档案" onClick={onClose}>关闭</button></div>
    {q.isLoading ? <Loading /> : q.isError ? <div className="card" role="alert" style={{ padding: 16, color: '#B42A22' }}>教师档案暂时无法读取，请稍后重试。</div> : q.data ? <>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, margin: '12px 0' }}><span className="pill p-sky">当前负责班级 {q.data.classes.length}</span><span className="pill p-wis">有课堂操作记录 {q.data.teachingActions.length} 节</span><span className="pill p-bam">积分操作 {q.data.points.length} 笔</span></div>
      <div className="col" style={{ gap: 16, maxHeight: '62vh', overflowY: 'auto' }}>
        <section className="col" style={{ gap: 8 }}><b className="big">当前班级</b><div className="row" style={{ flexWrap: 'wrap' }}>{q.data.classes.map((c: any) => <span key={c.id} className="pill p-sky">{c.name}</span>)}{!q.data.classes.length && <span className="note">当前未分配班级</span>}</div></section>
        <section className="col" style={{ gap: 8 }}><b className="big">历史班级关系</b>{q.data.history.map((h: any, i: number) => <div key={`${h.classId}-${h.fromAt}-${i}`} className="spread card" style={{ flexWrap: 'wrap', padding: '9px 12px' }}><span>{h.className}</span><span className="note">{fmtTime(h.fromAt)} — {h.untilAt ? fmtTime(h.untilAt) : '至今'} · {h.source === 'V2' ? '系统记录' : '历史补录'}</span></div>)}{!q.data.history.length && <span className="note">暂无可核实的历史关系记录</span>}</section>
        <section className="col" style={{ gap: 8 }}><b className="big">课堂操作 · {q.data.teachingActions.length} 节</b>{q.data.teachingActions.slice(0, 80).map((a: any) => <div key={a.sessionId} className="spread card" style={{ padding: '9px 12px' }}><span>{a.className ?? '个人课程'} · {a.studentsChanged} 位学生</span><time className="note">{fmtTime(a.lessonAt)}</time></div>)}{!q.data.teachingActions.length && <span className="note">暂无课堂操作记录</span>}</section>
        <section className="col" style={{ gap: 8 }}><b className="big">积分操作</b>{q.data.points.slice(0, 80).map((p: any) => <div key={p.id} className="spread card" style={{ padding: '9px 12px' }}><span>{p.reason || p.kind} · {p.amount > 0 ? '+' : ''}{p.amount}</span><time className="note">{fmtTime(p.at)}</time></div>)}{!q.data.points.length && <span className="note">暂无积分操作记录</span>}</section>
        <section className="col" style={{ gap: 8 }}><b className="big">协助兑换与成品交付</b>{q.data.helpedOrders.slice(0, 80).map((o: any) => <div key={o.id} className="spread card" style={{ padding: '9px 12px' }}><span>{o.role} · {o.item} · {o.status}</span><time className="note">{fmtTime(o.at)}</time></div>)}{!q.data.helpedOrders.length && <span className="note">暂无相关记录</span>}</section>
      </div>
    </> : null}
  </Modal>;
}

function ClassPicker({ classes, value, onChange }: { classes: any[]; value: string[]; onChange: (v: string[]) => void }) {
  return <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>{classes.map((c) => { const on = value.includes(c.id); return <button key={c.id} className={`chip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== c.id) : [...value, c.id])}>{c.name}</button>; })}{!classes.length && <span className="note">还没有班级，先到「班级」里加一个</span>}</div>;
}

function AddPerson({ classes, onClose, onDone, practice = false }: { classes: any[]; onClose: () => void; onDone: (r: { name: string; login: string; pwd: string | null }) => void; practice?: boolean }) {
  const [f, setF] = useState({ login: '', displayName: '', role: 'STUDENT', classIds: [] as string[] }), [err, setErr] = useState<string | null>(null);
  const go = useMutation({ mutationFn: () => api<{ tempPassword: string | null }>('/admin/accounts', { body: f }), onSuccess: (r) => onDone({ name: f.displayName, login: f.login, pwd: r.tempPassword }), onError: (e: any) => setErr(e.message) });
  return (
    <Modal label="加一个人" onClose={onClose}>
      <h2 style={{ fontSize: 24, fontWeight: 900 }}>加一个人</h2>
      <div className="row">{(practice ? [['STUDENT', '虚构学生'], ['TEACHER', '虚构老师']] : [['STUDENT', '学生'], ['TEACHER', '老师'], ['ADMIN', '管理员']]).map(([k, l]) => <button key={k} className={`chip${f.role === k ? ' on' : ''}`} onClick={() => setF({ ...f, role: k, classIds: k === 'ADMIN' ? [] : f.classIds })}>{l}</button>)}</div>
      <div className="field"><label htmlFor="pn">名字</label><input id="pn" className="input" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></div>
      <div className="field"><label htmlFor="pl">{f.role === 'STUDENT' ? '学号' : '工号 / 账号'}（字母、数字）</label><input id="pl" className="input" value={f.login} onChange={(e) => setF({ ...f, login: e.target.value.trim() })} /></div>
      {f.role !== 'ADMIN' && <div className="col" style={{ gap: 8 }}><span className="lbl">{f.role === 'TEACHER' ? '教哪些班' : '在哪个班'}</span><ClassPicker classes={classes} value={f.classIds} onChange={(v) => setF({ ...f, classIds: v })} /></div>}
      {f.role === 'STUDENT' && <p className="note">学生不用登录，只用来记积分；兑换模型由老师代办</p>}
      {err && <p className="err">{err}</p>}
      <button className="btn btn-g" disabled={!f.login || !f.displayName || go.isPending} onClick={() => go.mutate()}>{f.role === 'STUDENT' ? '加好学生' : '建好账号'}</button>
    </Modal>
  );
}

function EditPerson({ u, classes, onClose, onDone, onReset, practice = false }: { u: any; classes: any[]; onClose: () => void; onDone: () => void; onReset: (pwd: string) => void; practice?: boolean }) {
  const [role, setRole] = useState(u.role), [cls, setCls] = useState<string[]>(u.classIds), [err, setErr] = useState<string | null>(null);
  const save = useMutation({ mutationFn: (body: any) => api(`/admin/accounts/${u.id}`, { method: 'PATCH', body }), onSuccess: onDone, onError: (e: any) => setErr(e.message) });
  const reset = useMutation({ mutationFn: () => api<{ tempPassword: string }>(`/admin/accounts/${u.id}/reset-password`, { method: 'POST' }), onSuccess: (r) => onReset(r.tempPassword), onError: (e: any) => setErr(e.message) });
  return (
    <Modal label="管理账号" onClose={onClose}>
      <h2 style={{ fontSize: 24, fontWeight: 900 }}>{u.name}（{u.login}）</h2>
      {practice && <p className="note" role="status">这是练习成员。保存只会更改当前浏览器里的虚构名单，不改真实权限或账号。</p>}
      <div className="col" style={{ gap: 8 }}><span className="lbl">身份</span><div className="row">{(practice ? [['STUDENT', '学生'], ['TEACHER', '老师']] : [['STUDENT', '学生'], ['TEACHER', '老师'], ['ADMIN', '管理员']]).map(([k, l]) => <button key={k} className={`chip${role === k ? ' on' : ''}`} onClick={() => setRole(k)}>{l}</button>)}</div></div>
      {role !== 'ADMIN' && <div className="col" style={{ gap: 8 }}><span className="lbl">班级</span><ClassPicker classes={classes} value={cls} onChange={setCls} /></div>}
      {err && <p className="err">{err}</p>}
      <button className="btn btn-g" disabled={save.isPending} onClick={() => save.mutate({ role: role !== u.role ? role : undefined, classIds: cls })}>保存</button>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {!practice && u.role !== 'STUDENT' && role !== 'STUDENT' && <button className="btn btn-w btn-sm" onClick={() => reset.mutate()}>{u.role === 'STUDENT' ? '设一个登录密码' : '重置密码'}</button>}
        {u.role === 'STUDENT' && role !== 'STUDENT' && <span className="note">改成老师后保存，再回来点「重置密码」拿登录密码</span>}
        {u.status === 'ACTIVE' ? <button className="btn btn-wr btn-sm" onClick={() => save.mutate({ status: 'DISABLED' })}>停用</button> : <button className="btn btn-b btn-sm" onClick={() => save.mutate({ status: 'ACTIVE' })}>恢复</button>}
      </div>
    </Modal>
  );
}

function Import({ onClose, onDone, practice = false }: { onClose: () => void; onDone: (n: number) => void; practice?: boolean }) {
  const [csv, setCsv] = useState(''), [rows, setRows] = useState<any[] | null>(null), [err, setErr] = useState<string | null>(null);
  const check = useMutation({ mutationFn: () => api<{ rows: any[]; ok: boolean }>('/admin/accounts/import', { body: { csv }, idem: false }), onSuccess: (r) => { setErr(null); setRows(r.rows); }, onError: (e: any) => { setRows(null); setErr(e.message); } });
  const commit = useMutation({ mutationFn: () => api<{ created: any[] }>('/admin/accounts/import', { body: { csv, commit: true } }), onSuccess: (r) => onDone(r.created.length), onError: (e: any) => setErr(e.message) });
  const bad = rows?.some((r) => r.error);
  return (
    <Modal label={practice ? '练习导入学生' : '从表格导入学生'} onClose={onClose}>
      <h2 style={{ fontSize: 24, fontWeight: 900 }}>{practice ? '练习导入学生' : '从表格导入学生'}</h2>
      {practice && <p className="note" role="status">练习导入只写入当前浏览器内存中的虚构名单，不会创建真实学生账号；刷新后会清空。</p>}
      <p className="note">每行一个学生：学号，姓名，班级（班级可以不填）。支持 Excel 复制粘贴或 CSV 文件，每次最多 100 人；导入前会检查重复学号、班级和格式。</p>
      <input type="file" accept=".csv,.txt" className="input" style={{ height: 'auto', padding: 12 }} aria-label="选择 CSV 文件" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setCsv(await f.text()); setRows(null); setErr(null); } }} />
      <textarea className="input" rows={6} value={csv} onChange={(e) => { setCsv(e.target.value); setRows(null); setErr(null); }} placeholder={'S2026001,林小悦,周六篆刻班\nS2026002,李想,周六篆刻班'} aria-label="学生名单" />
      {rows && <><p className="note" role="status">已检查 {rows.length} 条；{rows.filter((r) => r.error).length ? `有 ${rows.filter((r) => r.error).length} 条需要修正。` : '全部可以导入。'}</p><div className="card" style={{ overflowX: 'auto', maxHeight: 260 }}><table className="tbl"><tbody>{rows.map((r) => <tr key={r.line}><td>{r.line}</td><td>{r.login}</td><td>{r.name}</td><td>{r.className}</td><td>{r.error ? <span className="err">{r.error}</span> : <span style={{ color: '#2B6E1C' }}>可以导入</span>}</td></tr>)}</tbody></table></div></>}
      {err && <p className="err">{err}</p>}
      {!rows || bad ? <button className="btn btn-b" disabled={!csv.trim() || check.isPending} onClick={() => check.mutate()}>{bad ? '改好了，再检查一次' : '先检查一下'}</button> : <button className="btn btn-g" disabled={commit.isPending} onClick={() => commit.mutate()}>{practice ? `加入练习名单 ${rows.length} 人` : `导入 ${rows.length} 个学生`}</button>}
    </Modal>
  );
}

function Classes() {
  const scope = inPracticeMode() ? 'practice' : 'live';
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['classes', scope], queryFn: () => api<{ items: any[] }>('/classes') });
  const [name, setName] = useState('');
  const add = useMutation({ mutationFn: () => api('/admin/classes', { body: { name } }), onSuccess: () => { setName(''); qc.invalidateQueries({ queryKey: ['classes', scope] }); } });
  return (
    <>
      <div className="row" data-tour="admin-classes" style={{ maxWidth: 560 }}><input className="input" placeholder="新班级名字，比如：周六篆刻班" value={name} onChange={(e) => setName(e.target.value)} aria-label="班级名字" style={{ background: '#fff' }} /><button className="btn btn-g" disabled={!name.trim()} onClick={() => add.mutate()}>加班级</button></div>
      <div className="card" style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>班级</th><th>学生</th><th>老师</th></tr></thead><tbody>{q.data?.items.map((c) => <tr key={c.id}><td style={{ fontSize: 17 }}>{c.name}</td><td>{c.students} 人</td><td>{c.teachers ?? '还没有老师'}</td></tr>)}</tbody></table></div>
      <p className="note">学生和老师的班级在「账号」里点「管理」修改</p>
    </>
  );
}

function SettingsTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api<any>('/admin/settings') });
  const [s, setS] = useState<any>(null), [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (q.data && !s) setS(q.data); }, [q.data, s]);
  const save = useMutation({ mutationFn: () => api('/admin/settings', { method: 'PUT', body: { absentAlertDays: Number(s.absentAlertDays), teacherDailyGrantLimit: Number(s.teacherDailyGrantLimit), pickupLocation: s.pickupLocation, pickupHours: s.pickupHours } }), onSuccess: () => { setToast('保存好了'); qc.invalidateQueries({ queryKey: ['settings'] }); qc.invalidateQueries({ queryKey: ['today'] }); qc.invalidateQueries({ queryKey: ['setup'] }); } });
  if (!s) return <Loading />;
  const set = (k: string, v: any) => setS({ ...s, [k]: v });
  return (
    <div className="card col" data-tour="admin-settings" style={{ padding: 24, maxWidth: 720, gap: 18 }}>
      <label className="row">每个老师每天最多发 <input className="input" type="number" value={s.teacherDailyGrantLimit} onChange={(e) => set('teacherDailyGrantLimit', e.target.value)} style={{ width: 140 }} aria-label="老师每日上限" /> 分</label>
      <label className="row">学生超过 <input className="input" type="number" min={3} max={120} value={s.absentAlertDays} onChange={(e) => set('absentAlertDays', e.target.value)} style={{ width: 110 }} aria-label="多久没来提醒" /> 天没上课（没被登分），在「今天」提醒</label>
      <section className="col" style={{ gap: 10, borderTop: '1px solid var(--line)', paddingTop: 16 }} aria-labelledby="lesson-credit-policy-title">
        <b id="lesson-credit-policy-title">请假、缺课和补课的课时规则</b>
        <p className="note" style={{ margin: 0 }}>实际到课始终扣 1 节。以下规则只影响之后结束的课堂；修改设置不会追溯扣除历史课时。</p>
        <label className="row"><input type="checkbox" checked={Boolean(s.chargeMakeupLessonCredits)} onChange={(e) => set('chargeMakeupLessonCredits', e.target.checked)} /> 补课到课扣 1 节（默认开启）</label>
        <label className="row"><input type="checkbox" checked={Boolean(s.chargeExcusedLessonCredits)} onChange={(e) => set('chargeExcusedLessonCredits', e.target.checked)} /> 请假扣 1 节（默认关闭）</label>
        <label className="row"><input type="checkbox" checked={Boolean(s.chargeAbsentLessonCredits)} onChange={(e) => set('chargeAbsentLessonCredits', e.target.checked)} /> 缺课扣 1 节（默认关闭）</label>
      </section>
      <div className="field"><label htmlFor="pl2">成品放在哪</label><input id="pl2" className="input" value={s.pickupLocation} onChange={(e) => set('pickupLocation', e.target.value)} /></div>
      <div className="field"><label htmlFor="ph2">什么时候可以发</label><input id="ph2" className="input" value={s.pickupHours} onChange={(e) => set('pickupHours', e.target.value)} /></div>
      <button className="btn btn-g" style={{ alignSelf: 'flex-start' }} onClick={() => save.mutate()}>保存</button>
      {toast && <Toast msg={toast} onDone={() => setToast(null)} />}
    </div>
  );
}

function Audit() {
  const q = useQuery({ queryKey: ['audit'], queryFn: () => api<{ items: any[] }>('/admin/audit') });
  return <div className="card" data-tour="admin-audit" style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>时间</th><th>谁</th><th>做了什么</th><th>对象</th></tr></thead><tbody>{q.data?.items.map((a, i) => <tr key={i}><td className="muted">{timeAgo(a.createdAt)}</td><td>{a.actor ?? '系统'}</td><td>{a.action}</td><td className="muted">{a.entityType} {a.entityId?.slice(-6) ?? ''}</td></tr>)}</tbody></table></div>;
}

export { COLORS, humanFailure, useMemo };
export { Orders } from './orders';
export { Audit };
