import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SEAL_STYLES, SealDesign, MODEL_CATEGORIES, buildDesign, validateDesign, gradeMatches } from '@taiyue/shared';
import { api, ApiErr, inPracticeMode, resetPracticeClassroom } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { Avatar, BrandBar, Coin, CoinFly, Confetti, Empty, Feedback, FriendlyPill, HandleImg, Icon, Loading, Modal, SealPreview, Steps, Stepper, Swatches, Tabbar, Topbar, fontStack, timeAgo } from '../../components/ui';
import { TaskView, itemName } from '../shared/TaskDetail';
import { Model, useFonts, useModels, pickFont, shortTitle, socialTag } from '../shared/catalog';
import { track, newFlowId } from '../../lib/track';
import { StudentProfile, useProfile } from '../shared/StudentProfile';
import { Coach, SlideArt, Welcome } from '../../components/onboarding';

export const TEACHER_TABS = [
  // 发成品不单独占位：做好了会在「今天」最上面提醒，点进去就发
  { to: '/t', icon: 'home', label: '今天', end: true }, { to: '/t/classroom', icon: 'clock', label: '上课' }, { to: '/t/points', icon: 'coins', label: '登分' },
  { to: '/t/print', icon: 'cube', label: '兑换' }, { to: '/t/students', icon: 'users', label: '学生' },
];

interface Student { id: string; login: string; name: string; py: string; available: number; classes: string | null }
const useClasses = (scope = 'live') => useQuery({ queryKey: ['classes', scope], queryFn: () => api<{ items: { id: string; name: string; students: number }[] }>('/classes') });
const useStudents = (classId: string | null, q: string, scope = 'live') => useQuery({ queryKey: ['students', scope, classId, q], queryFn: () => api<{ items: Student[] }>(`/students?${new URLSearchParams({ ...(classId ? { classId } : {}), ...(q ? { q } : {}) })}`) });

export function TeacherHome() {
  const me = useMe();
  const tasks = useQuery({ queryKey: ['tasks', 'class'], queryFn: () => api<{ items: (TaskView & { studentName: string })[] }>('/tasks?limit=100') });
  const all = tasks.data?.items ?? [];
  const ready = all.filter((t) => t.friendly === 'ready');
  const oops = all.filter((t) => t.friendly === 'oops');
  const active = all.filter((t) => ['print', 'queue', 'wait'].includes(t.friendly)).slice(0, 6);
  const hour = new Date().getHours();
  const nav = useNavigate();
  const lessons = useQuery({ queryKey: ['teacher-sessions-today', 'live'], queryFn: () => api<{ sessions: LessonSession[] }>('/teacher/sessions/today'), refetchInterval: 60_000 });
  const nextLesson = (lessons.data?.sessions ?? []).find((s) => s.status !== 'COMPLETED');
  const noClass = !me.classes.some((c) => c.role === 'TEACHER');
  return (
    <div className="ty phone">
      <Welcome id="t-welcome" finish={{ primary: '带我登一次分（30 秒）', secondary: '我自己看看' }} onFinish={(go) => go && nav('/t/points')} slides={[
        { art: <SlideArt bg="#fff" fg="#D23B32" />, title: `欢迎，${me.displayName}老师！`, text: <>在这里只做三件事。<br />学生<b>不用登录</b>，都由你来点。</> },
        { art: <SlideArt icon="coins" bg="#E3F6DC" fg="#3E9F2B" />, title: '① 登分', text: <>学生表现好：点头像 → 点分数 → 点原因，<br />分就到账了。点错了能马上撤回。</> },
        { art: <SlideArt icon="cube" bg="#E0F2FD" fg="#1A8FD6" />, title: '② 帮学生兑换', text: <>学生攒够分来找你：挑把手 → 要不要刻印章 → 确认。<br />提交就<b>马上扣分</b>；还没开始做之前可以取消，分会退回。</> },
        { art: <SlideArt icon="gift" bg="#FFF0D5" fg="#C77A0E" />, title: '③ 发成品', text: <>做好了会提醒你。学生来了，<br />在「发成品」点他的名字，当面交给他。</> },
      ]} />
      <BrandBar right={<><Link to="/t/help" className="iconbtn" aria-label="帮助和新手引导"><Icon n="help" s={24} /></Link><Link to="/t/me" className="pill p-sky" style={{ height: 36, fontSize: 15, textDecoration: 'none' }}>{me.displayName}</Link></>} />
      <main className="page" style={{ gap: 14 }} data-tour="teacher-workbench">
        <h1 style={{ fontSize: 26, fontWeight: 900 }}>{me.displayName}老师，{hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好'}</h1>
        {noClass && <div className="card col" style={{ padding: 16, gap: 6, background: '#FFF6D6', borderColor: '#F3D98C' }}><b style={{ fontSize: 18, color: '#8A5D00' }}>你还没有分到班级</b><span style={{ fontSize: 15, fontWeight: 700, color: '#8A5D00' }}>请管理员在「账号和设置 → 账号」里点你的名字，把你加到班里。加好后回到这页就能看到学生。</span></div>}
        {ready.length > 0 && <h2 className="sec">需要你做的</h2>}
        {ready.length > 0 && <Link to="/t/handout" className="card todo" style={{ textDecoration: 'none', color: '#3C3C3C', borderColor: '#F6D49A' }}><span className="n" style={{ background: '#FFF0D5', color: '#9A5200' }}>{ready.length}</span><b style={{ flex: 1, fontSize: 18 }}>件成品等着发给学生</b><span className="btn btn-sm" style={{ background: '#F29A1F', color: '#3C2600', boxShadow: '0 4px 0 #C77A0E' }}>去发</span></Link>}
        <div className="grid2" style={{ marginTop: 4 }}>
          <Link to="/t/points" className="btn btn-g" style={{ minHeight: 96, flexDirection: 'column', gap: 6, fontSize: 19 }}><Icon n="coins" s={32} />登分</Link>
          <Link to="/t/print" className="btn btn-b" style={{ minHeight: 96, flexDirection: 'column', gap: 6, fontSize: 19 }}><Icon n="cube" s={32} />帮学生兑换</Link>
        </div>
        {nextLesson && <Link to="/t/classroom" className="card row lesson-cta" style={{ padding: '14px 16px', textDecoration: 'none', color: 'inherit' }}><span className="n-time">{new Date(nextLesson.startsAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span><span className="col" style={{ flex: 1, gap: 2 }}><b style={{ fontSize: 17 }}>{nextLesson.className || '个人课'}</b><span className="note">{nextLesson.roster.length} 位学生 · 点进去点名</span></span><Icon n="chev" s={22} /></Link>}
        <Link to="/t/handout" className="link" style={{ alignSelf: 'flex-start', fontSize: 15 }}><Icon n="gift" s={18} />发成品（做好了的作品在这里交给学生）</Link>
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

type LessonSession = { id: string; classId: string | null; className: string | null; startsAt: string; endsAt: string; status: string; roster: { studentId: string; studentName: string; status: string }[] };
const ATTEND_OPTS: [string, string, string][] = [['PRESENT', '到课', 'ok'], ['EXCUSED', '请假', 'mid'], ['ABSENT', '缺课', 'bad'], ['MAKEUP', '补课', 'ok'], ['CANCELLED', '取消', 'mid']];

export function TeacherClassroom() {
  const qc = useQueryClient();
  const practice = inPracticeMode();
  const scope = practice ? 'practice' : 'live';
  const flowRef = useRef(new Map<string, { flowId: string; startedAt: number }>());
  const exposureRequests = useRef(new Set<string>());
  const [exposedExperiment, setExposedExperiment] = useState<{ lessonSessionId: string; experimentId: string; variant: 'STANDARD' | 'COMPACT' } | null>(null);
  const queryKey = ['teacher-sessions-today', practice ? 'practice' : 'live'];
  const query = useQuery({ queryKey, queryFn: () => api<{ sessions: LessonSession[]; timezone: string }>('/teacher/sessions/today'), refetchInterval: 30_000 });
  const [selectedId, setSelectedId] = useState(''), [statuses, setStatuses] = useState<Record<string, string>>({}), [message, setMessage] = useState('');
  const [rewardIds, setRewardIds] = useState<string[]>([]), [rewardAmount, setRewardAmount] = useState(10), [rewardReason, setRewardReason] = useState('课堂表现好');
  const [rewardResult, setRewardResult] = useState<any>(null), [rewardError, setRewardError] = useState('');
  const rewardKey = useRef('');
  const current = query.data?.sessions.find((session) => session.id === selectedId) ?? query.data?.sessions[0];
  const classroomExperiment = useQuery({
    queryKey: ['classroom-experiment-assignment', current?.id, current?.classId, practice ? 'practice' : 'live'],
    enabled: !practice && !!current?.classId && current.status !== 'COMPLETED', retry: false,
    queryFn: () => api<{ assignment: { experimentId: string; classId: string; variant: 'STANDARD' | 'COMPACT' } | null }>(`/experiments/teacher/active?classId=${encodeURIComponent(current!.classId!)}`),
  });
  const displayedExperiment = current && exposedExperiment?.lessonSessionId === current.id ? exposedExperiment : null;
  const attendeeKey = current?.roster.filter((row) => ['PRESENT', 'MAKEUP'].includes(row.status)).map((row) => row.studentId).join(',') ?? '';
  const attendees = current?.roster.filter((row) => ['PRESENT', 'MAKEUP'].includes(row.status)) ?? [];
  const rewardReasons = useQuery({ queryKey: ['classroom-reward-reasons', scope], queryFn: () => api<{ items: { id: string; direction: string; label: string; defaultAmount: number }[] }>('/reason-templates'), enabled: current?.status === 'COMPLETED' && attendees.length > 0 });
  const rewardQuota = useQuery({ queryKey: ['classroom-reward-quota', scope], queryFn: () => api<{ granted: number; limit: number }>('/points/quota'), enabled: current?.status === 'COMPLETED' && attendees.length > 0 });
  useEffect(() => { if (current) { setSelectedId(current.id); setStatuses(Object.fromEntries(current.roster.map((row) => [row.studentId, row.status]))); setMessage(''); } }, [current?.id]);
  useEffect(() => { setRewardIds(attendees.map((row) => row.studentId)); setRewardResult(null); setRewardError(''); rewardKey.current = ''; }, [current?.id, attendeeKey]);
  useEffect(() => { setExposedExperiment(null); }, [current?.id]);
  useEffect(() => { if (!current || current.status === 'COMPLETED') return; const flowId = newFlowId(); flowRef.current.set(current.id, { flowId, startedAt: Date.now() }); track('classroom_open', { sessionId: flowId, props: { rosterSize: current.roster.length } }); }, [current?.id]);
  useEffect(() => {
    const assignment = classroomExperiment.data?.assignment;
    const flow = current ? flowRef.current.get(current.id) : null;
    if (practice || !current || current.status === 'COMPLETED' || !assignment || !flow) return;
    const requestKey = `${assignment.experimentId}:${current.id}`;
    if (exposureRequests.current.has(requestKey)) return;
    exposureRequests.current.add(requestKey);
    void api<{ recorded: boolean; variant: 'STANDARD' | 'COMPACT' }>('/experiments/teacher/exposures', {
      body: { experimentId: assignment.experimentId, lessonSessionId: current.id, flowId: flow.flowId },
    }).then((result) => {
      if (result.recorded && result.variant === assignment.variant && flowRef.current.has(current.id)) {
        setExposedExperiment({ lessonSessionId: current.id, experimentId: assignment.experimentId, variant: result.variant });
      }
    }).catch(() => { exposureRequests.current.delete(requestKey); });
  }, [practice, current?.id, current?.status, classroomExperiment.data?.assignment?.experimentId]);
  const save = useMutation({ mutationFn: (session: LessonSession) => api('/teacher/sessions/' + encodeURIComponent(session.id) + '/attendance', { body: { records: session.roster.filter((row) => statuses[row.studentId] && statuses[row.studentId] !== 'UNCONFIRMED').map((row) => ({ studentId: row.studentId, status: statuses[row.studentId] })) } }), onSuccess: (_, session) => { const flow = flowRef.current.get(session.id); if (flow) track('classroom_attendance_saved', { sessionId: flow.flowId, props: { rosterSize: session.roster.length } }); qc.invalidateQueries({ queryKey }); }, onError: (_, session) => { const flow = flowRef.current.get(session.id); if (flow) track('classroom_failed', { sessionId: flow.flowId, props: { stage: 'attendance' } }); } });
  const close = useMutation({ mutationFn: async (session: LessonSession) => {
    const records = session.roster.filter((row) => statuses[row.studentId] && statuses[row.studentId] !== 'UNCONFIRMED').map((row) => ({ studentId: row.studentId, status: statuses[row.studentId] }));
    if (records.length) await api('/teacher/sessions/' + encodeURIComponent(session.id) + '/attendance', { body: { records } });
    return api<{ creditResults: { studentId: string; status: string }[] }>('/teacher/sessions/' + encodeURIComponent(session.id) + '/close', { body: {} });
  }, onSuccess: (result, session) => { const missing = result.creditResults.filter((row) => row.status === 'NO_VALID_CREDITS').length, flow = flowRef.current.get(session.id); if (flow) { track('classroom_completed', { sessionId: flow.flowId, props: { durationSeconds: Math.max(0, Math.round((Date.now() - flow.startedAt) / 1000)), rosterSize: session.roster.length, consumedCredits: result.creditResults.filter((row) => ['CONSUMED','ALREADY_RECORDED'].includes(row.status)).length, noValidCredits: missing } }); flowRef.current.delete(session.id); } setMessage(practice ? '练习完成；这些状态只保存在当前浏览器演示中，没有写入真实课堂或课时账本。' : missing ? `课堂已保存；${missing} 位到课学生没有可用课时，请管理员核对课包。` : '课堂和课时记录已保存。'); qc.invalidateQueries({ queryKey }); }, onError: (error: any, session) => { const flow = flowRef.current.get(session.id); if (flow) track('classroom_failed', { sessionId: flow.flowId, props: { stage: 'close' } }); setMessage(error.message); } });
  const grant = useMutation({
    mutationFn: () => api<{ batchId: string; total: number; results: { studentId: string; name: string; available: number }[] }>('/points/grants', {
      body: { studentIds: rewardIds, direction: 'ADD', amount: rewardAmount, reason: rewardReason },
      idempotencyKey: rewardKey.current || (rewardKey.current = newFlowId()),
    }),
    onSuccess: (result) => { setRewardResult(result); setRewardError(''); void qc.invalidateQueries({ queryKey: ['classroom-reward-quota', scope] }); if (!practice) void qc.invalidateQueries({ queryKey: ['students', 'live'] }); },
    onError: (error: any) => setRewardError(error.message || '积分发放失败，请检查额度后重试。'),
  });
  if (query.isLoading) return <div className="ty phone"><Topbar title="课堂" /><main className="page"><Loading /></main>{!practice && <Tabbar items={TEACHER_TABS} />}</div>;
  return <div className="ty phone"><Topbar title="今天的课堂" />
    <main className="page" style={{ gap: 14 }}>
      {practice && <section className="card col" aria-label="隔离练习环境" style={{ gap: 8, padding: 14, border: '2px solid #3280a8', background: '#eef8fc' }}><b>练习模式 · 仅限当前浏览器演示</b><p className="note" style={{ margin: 0 }}>学生名单是虚构的，状态不会写入课堂、积分、课时、订单、生产或经营统计。刷新页面会重新开始。</p><div className="row" style={{ gap: 12 }}><Link to="/t" className="note">退出练习</Link>{current?.status === 'COMPLETED' && <button className="btn btn-b" onClick={() => { resetPracticeClassroom(); void qc.invalidateQueries({ queryKey }); }}>再练一次</button>}</div></section>}
      <p className="note">{practice ? '这是虚构课堂演示；所有状态都只保存在当前页面内存中。' : '按门店时区显示。只有实际到课或补课会尝试扣除课时；积分仍可单独登记。'}</p>
      {query.error ? <Feedback ok={false} title="课堂暂时打不开" sub={(query.error as Error).message} button="知道了" onClose={() => void query.refetch()} /> : !query.data?.sessions.length ? <section className="card col" style={{ gap: 8, padding: 16 }} data-tour="teacher-classroom">
        <Empty text="今天没有排给你的课堂" />
        <p className="note" data-tour="teacher-attendance">课程安排由管理员维护。课堂出现后，先核对名单，再按实际情况记录到课。</p>
      </section> : <>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} data-tour="teacher-classroom">{query.data.sessions.map((session) => <button key={session.id} className={`chip${current?.id === session.id ? ' on' : ''}`} onClick={() => setSelectedId(session.id)}>{new Date(session.startsAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} · {session.className || '个人课'}</button>)}</div>
        {current && <section className="card col" style={{ gap: 12, padding: 16 }} data-tour="teacher-attendance" data-experiment-variant={displayedExperiment?.variant ?? 'STANDARD'}>
          <div className="spread"><div><h2 style={{ fontSize: 21, fontWeight: 900 }}>{current.className || '个人课程'}</h2><span className="note">{new Date(current.startsAt).toLocaleString('zh-CN', { hour: '2-digit', minute: '2-digit' })}–{new Date(current.endsAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span></div><span className="pill p-sky">{current.status === 'COMPLETED' ? '已结束' : '课堂'}</span></div>
          {displayedExperiment?.variant === 'COMPACT' && <p className="note" role="status">实验试用：已启用紧凑名单排版。</p>}
          {classroomExperiment.isError && <p className="note" role="status">实验分组暂时无法读取，课堂操作仍可继续。</p>}
          {current.status !== 'COMPLETED' && <button className="btn btn-w" onClick={() => setStatuses(Object.fromEntries(current.roster.map((row) => [row.studentId, 'PRESENT'])))}>全部到课</button>}
          {current.roster.map((row) => { const v = statuses[row.studentId] ?? row.status; const opts = ATTEND_OPTS.filter(([k]) => k !== 'CANCELLED' || v === 'CANCELLED'); return <div className={`spread lesson-roster-row${displayedExperiment?.variant === 'COMPACT' ? ' compact' : ''}`} key={row.studentId} style={{ minHeight: displayedExperiment?.variant === 'COMPACT' ? 48 : 56, borderBottom: '1px solid #F1EEE9', gap: 10 }}><b style={{ fontSize: 17 }}>{row.studentName}</b>
            <div className="seg" role="radiogroup" aria-label={`${row.studentName}到课状态`}>{opts.map(([k, label, tone]) => <button key={k} type="button" role="radio" aria-checked={v === k} className={`seg-b${v === k ? ` on ${tone}` : ''}`} disabled={current.status === 'COMPLETED'} onClick={() => setStatuses((prev) => ({ ...prev, [row.studentId]: k }))}>{label}</button>)}</div>
          </div>; })}
          {message && <p className="note" role="status">{message}</p>}
          {current.status !== 'COMPLETED' && <div className="row" style={{ gap: 10 }}><button className="btn btn-b" disabled={save.isPending || close.isPending || !current.roster.some((row) => statuses[row.studentId] && statuses[row.studentId] !== 'UNCONFIRMED')} onClick={() => save.mutate(current)}>保存到课</button><button className="btn btn-g" disabled={close.isPending || statuses && current.roster.some((row) => !statuses[row.studentId] || statuses[row.studentId] === 'UNCONFIRMED')} onClick={() => close.mutate(current)}>{close.isPending ? '正在保存…' : '结束课堂'}</button></div>}
          {current.status === 'COMPLETED' && attendees.length > 0 && <section className="card col" data-tour="teacher-classroom-reward" style={{ gap: 10, padding: 14, background: '#fbfaf7' }}>
            <div className="spread" style={{ flexWrap: 'wrap', gap: 8 }}><b>奖励这节课的到课学生</b><span className="note">到课和积分分开记录</span></div>
            <div className="col" style={{ gap: 6 }} aria-label="选择积分奖励对象">{attendees.map((row) => <label key={row.studentId} className="row" style={{ gap: 8, minHeight: 38 }}><input type="checkbox" checked={rewardIds.includes(row.studentId)} onChange={(event) => { setRewardIds((ids) => event.target.checked ? [...ids, row.studentId] : ids.filter((id) => id !== row.studentId)); setRewardResult(null); setRewardError(''); rewardKey.current = ''; }} /><span>{row.studentName}</span><span className="note">{row.status === 'MAKEUP' ? '补课到课' : '正常到课'}</span></label>)}</div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }} aria-label="选择奖励分值">{[5, 10, 20, 50].map((amount) => <button key={amount} type="button" className={`chip${rewardAmount === amount ? ' on' : ''}`} aria-pressed={rewardAmount === amount} onClick={() => { setRewardAmount(amount); setRewardResult(null); setRewardError(''); rewardKey.current = ''; }}>+{amount} 分</button>)}</div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }} aria-label="选择奖励原因">{(rewardReasons.data?.items ?? []).map((item) => <button key={item.id} type="button" className={`chip${rewardReason === item.label ? ' on' : ''}`} aria-pressed={rewardReason === item.label} onClick={() => { setRewardReason(item.label); setRewardResult(null); setRewardError(''); rewardKey.current = ''; }}>{item.label}</button>)}</div>
            <div className="spread" style={{ flexWrap: 'wrap', gap: 8 }}><span className="note">{rewardQuota.data ? `今日还能发 ${Math.max(0, rewardQuota.data.limit - rewardQuota.data.granted)} 分` : rewardQuota.isError ? '今天的积分额度暂时无法读取' : '正在读取积分额度…'}</span>
              {rewardResult ? <button type="button" className="btn btn-w btn-sm" onClick={() => { setRewardResult(null); rewardKey.current = ''; }}>再奖励一次</button> : <button type="button" className="btn btn-g btn-sm" disabled={!rewardIds.length || grant.isPending || rewardReasons.isLoading || rewardReasons.isError || rewardQuota.isLoading || rewardQuota.isError || rewardAmount * rewardIds.length > (rewardQuota.data ? rewardQuota.data.limit - rewardQuota.data.granted : 0)} onClick={() => grant.mutate()}>{grant.isPending ? '正在发放…' : !rewardIds.length ? '先选择到课学生' : rewardAmount * rewardIds.length <= (rewardQuota.data ? rewardQuota.data.limit - rewardQuota.data.granted : 0) ? `给 ${rewardIds.length} 位各加 ${rewardAmount} 分` : '今日额度不足'}</button>}
            </div>
            {rewardError && <p className="note" role="alert" style={{ color: '#B42A22', margin: 0 }}>{rewardError}</p>}
            {rewardResult && <div className="col" role="status" style={{ gap: 4, borderTop: '1px solid #e8e3dc', paddingTop: 8 }}><b>已给 {rewardResult.results.length} 位到课学生发放积分。</b>{practice && <span className="note">仅练习数据，没有写入真实积分账本。</span>}{rewardResult.results.map((row: any) => <div key={row.studentId} className="spread"><span>{row.name}</span><span className="note">现在 {row.available} 分</span></div>)}</div>}
          </section>}
        </section>}
      </>}
    </main>{!practice && <Tabbar items={TEACHER_TABS} />}
  </div>;
}

export function TeacherTasks({ practice = false }: { practice?: boolean } = {}) {
  const [q, setQ] = useState('');
  const scope = practice ? 'practice' : 'live';
  const tasks = useQuery({ queryKey: ['tasks', scope, 'search', q], queryFn: () => api<{ items: (TaskView & { studentName: string })[] }>(`/tasks?limit=100${q ? `&q=${encodeURIComponent(q)}` : ''}`) });
  return (
    <div className="ty phone">
      <Topbar title="兑换进度" />
      <main className="page" data-tour="teacher-tasks">
        <div style={{ position: 'relative' }}><label htmlFor="tq" className="sr">搜学生或任务号</label><input id="tq" className="input" placeholder="搜学生名字、拼音首字母或任务号" value={q} onChange={(e) => setQ(e.target.value)} style={{ paddingLeft: 46 }} /><span style={{ position: 'absolute', left: 14, top: 14, color: '#6E6E6E' }}><Icon n="search" /></span></div>
        {tasks.isLoading ? <Loading /> : !tasks.data?.items.length ? <Empty text="没找到" /> : tasks.data.items.map((t) => (
          <Link key={t.id} to={`${practice ? '/practice/teacher/tasks' : '/t/tasks'}/${t.id}`} className="row" style={{ minHeight: 66, borderBottom: '2px solid #F1EEE9', textDecoration: 'none', color: '#3C3C3C' }}>
            <Avatar name={t.studentName} /><div className="col" style={{ flex: 1, gap: 2 }}><b>{t.studentName}</b><span className="note" style={{ fontSize: 14 }}>{itemName(t)} · {timeAgo(t.createdAt)}</span></div><FriendlyPill f={t.friendly} /></Link>
        ))}
      </main>
      {!practice && <Tabbar items={TEACHER_TABS} />}
    </div>
  );
}

/** 选人（头像网格，点一下选中、再点取消）——登分与帮兑换共用 */
function StudentPicker({ selected, onToggle, single, onSetMany, practice = false }: { selected: string[]; onToggle: (s: Student) => void; single?: boolean; onSetMany?: (list: Student[], on: boolean) => void; practice?: boolean }) {
  const scope = practice ? 'practice' : 'live';
  const classes = useClasses(scope);
  const [cls, setCls] = useState<string | null>(null), [q, setQ] = useState(''), [search, setSearch] = useState(false);
  const classId = cls ?? classes.data?.items[0]?.id ?? null;
  const st = useStudents(q ? null : classId, q, scope);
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

export function TeacherPoints({ embedded = false, practice = false }: { embedded?: boolean; practice?: boolean }) {
  const qc = useQueryClient();
  const scope = practice ? 'practice' : 'live';
  const [sp] = useSearchParams();
  const [sel, setSel] = useState<Student[]>([]), [amt, setAmt] = useState(20), [custom, setCustom] = useState(''), [reason, setReason] = useState('书写进步'), [deduct, setDeduct] = useState(false);
  const pre = useProfile(sp.get('s'));
  useEffect(() => { const s = pre.data?.student; if (s) setSel((x) => (x.length ? x : [{ id: s.id, login: s.login, name: s.name, py: '', available: s.available, classes: s.classes }])); }, [pre.data?.student.id]);
  const [undone, setUndone] = useState(false), [touched, setTouched] = useState({ amt: false, reason: false });
  const [res, setRes] = useState<any>(null), [err, setErr] = useState<string | null>(null), [fly, setFly] = useState<{ from: DOMRect; to: DOMRect } | null>(null);
  const tpl = useQuery({ queryKey: ['reasons', scope], queryFn: () => api<{ items: { id: string; direction: string; label: string; defaultAmount: number }[] }>('/reason-templates') });
  const quota = useQuery({ queryKey: ['quota', scope], queryFn: () => api<{ granted: number; limit: number }>('/points/quota'), enabled: !embedded });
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
    <div className={`ty phone${embedded ? ' phone-embed' : ''}`} style={deduct ? { boxShadow: '0 0 0 4px #F4B9B4' } : undefined}>
      <Topbar title={deduct ? '扣分' : '登分'} right={<span ref={target} className="pill p-gold" style={{ height: 34 }}><Coin s={18} />{embedded ? '' : left != null ? `今天还能发 ${left}` : ''}</span>} />
      <main className="page" style={{ gap: 12 }} data-tour="teacher-points">
        <StudentPicker practice={practice} selected={sel.map((s) => s.id)} onToggle={toggle} onSetMany={setMany} />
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
      {!embedded && !practice && <Tabbar items={TEACHER_TABS} />}
    </div>
  );
}

const GRADE_KEY = 'taiyue.grade';
const PAGE = 40;

/** 挑把手：先按年级、再按分类，也可以直接搜名字 */
function HandlePicker({ value, onChange, available, studentId, flow, practice = false }: { value: string | null; onChange: (m: Model) => void; available: number; studentId: string; flow: string; practice?: boolean }) {
  const qc = useQueryClient();
  const scope = practice ? 'practice' : 'live', wishlistKey = practice ? ['wishlist', 'practice', studentId] : ['wishlist', studentId];
  const models = useModels(false, studentId, scope);
  const wishlist = useQuery({ queryKey: wishlistKey, queryFn: () => api<{ studentId: string; available: number; items: { id: string; modelId: string; title: string; price: number; gap: number; isGoal: boolean }[] }>(`/wishlist?studentId=${encodeURIComponent(studentId)}`) });
  const addWish = useMutation({ mutationFn: (modelId: string) => api('/wishlist', { body: { studentId, modelId } }), onSuccess: () => qc.invalidateQueries({ queryKey: wishlistKey }) });
  const removeWish = useMutation({ mutationFn: (id: string) => api(`/wishlist/${encodeURIComponent(id)}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: wishlistKey }) });
  const setGoal = useMutation({ mutationFn: (id: string) => api(`/wishlist/${encodeURIComponent(id)}/goal`, { body: {} }), onSuccess: () => qc.invalidateQueries({ queryKey: wishlistKey }) });
  const clearGoal = useMutation({ mutationFn: (id: string) => api(`/wishlist/goal/${encodeURIComponent(id)}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: wishlistKey }) });
  const gradeKey = practice ? `${GRADE_KEY}.practice` : GRADE_KEY;
  const [grade, setGrade] = useState<'LOW' | 'HIGH' | 'ALL'>(() => (localStorage.getItem(gradeKey) as any) || 'ALL');
  const [cat, setCat] = useState('全部'), [q, setQ] = useState(''), [shown, setShown] = useState(PAGE), [sort, setSort] = useState<'hot' | 'rating'>('hot');
  const all = models.data?.items ?? [];
  const inGrade = all.filter((m) => gradeMatches(m.gradeBand, grade));
  const cats = MODEL_CATEGORIES.filter((c) => inGrade.some((m) => m.category === c));
  const kw = q.trim().toLowerCase();
  const filtered = inGrade.filter((m) => (cat === '全部' || m.category === cat) && (!kw || m.title.toLowerCase().includes(kw)));
  // 热门：同班换过的人多 → 近 30 天换得多 → 原清单评分；评分高：原清单顺序
  const items = sort === 'hot' ? [...filtered].sort((x, y) => (y.classmates - x.classmates) || (y.popular30 - x.popular30) || ((x.sourceRank ?? 9999) - (y.sourceRank ?? 9999))) : filtered;
  const ev = { sessionId: flow };
  const wishByModel = new Map((wishlist.data?.items ?? []).map((item) => [item.modelId, item]));
  const goal = wishlist.data?.items.find((item) => item.isGoal);
  useEffect(() => { if (models.data) track('shop_open', ev); }, [!!models.data]);
  useEffect(() => { if (!kw) return; const t = setTimeout(() => track('shop_search', { ...ev, props: { q: kw.slice(0, 40), results: items.length } }), 800); return () => clearTimeout(t); }, [kw]);
  const setG = (g: 'LOW' | 'HIGH' | 'ALL') => { setGrade(g); setCat('全部'); setShown(PAGE); track('shop_filter', { ...ev, props: { kind: 'grade', value: g } }); try { localStorage.setItem(gradeKey, g); } catch { /* 隐私模式 */ } };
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
      {(wishlist.isError || addWish.isError || removeWish.isError || setGoal.isError || clearGoal.isError) && <p className="err" role="alert">心愿暂时没有保存成功，请重试；不会影响兑换和积分。</p>}
      {goal && <section className="card col" aria-label="当前心愿目标" style={{ padding: 14, gap: 7, borderColor: '#E8C86F', background: '#FFF9E8' }}>
        <div className="spread"><b>当前心愿 · {shortTitle(goal.title)}</b><button className="link" disabled={clearGoal.isPending} onClick={() => clearGoal.mutate(studentId)}>取消目标</button></div>
        <div className="spread note"><span>现在 {available} 分</span><span>目标 {goal.price} 分</span></div>
        <div role="progressbar" aria-label={`${shortTitle(goal.title)}积分进度`} aria-valuemin={0} aria-valuemax={goal.price} aria-valuenow={Math.min(available, goal.price)} style={{ height: 10, borderRadius: 99, background: '#F0E5C6', overflow: 'hidden' }}>
          <div style={{ width: `${goal.price ? Math.min(100, available / goal.price * 100) : 100}%`, height: '100%', background: '#E5A927' }} />
        </div>
        <span className="note">{goal.gap ? `还差 ${goal.gap} 分；积分以实际记录为准。` : '积分已够，可以继续确认兑换。'}</span>
      </section>}
      {wishlist.data?.items.length ? <section className="card col" style={{ padding: 14, gap: 8 }}><b>学生收藏的作品 · {wishlist.data.items.length}</b>{wishlist.data.items.map((item) => <div key={item.id} className="spread row" style={{ minHeight: 36 }}>
        <button className="link" style={{ textAlign: 'left', flex: 1 }} onClick={() => { const model = all.find((x) => x.id === item.modelId); if (model) onChange(model); }}>{item.title}{item.isGoal ? ' · 当前目标' : ''}</button>
        <span className="note">{item.price} 分{item.gap ? ` · 还差 ${item.gap}` : ''}</span>
        {!item.isGoal && <button className="link" disabled={setGoal.isPending} onClick={() => setGoal.mutate(item.id)}>设为目标</button>}
        <button className="link" disabled={removeWish.isPending} onClick={() => removeWish.mutate(item.id)} aria-label={`取消收藏${item.title}`}>移除</button>
      </div>)}</section> : null}
      {mates > 0 && <p className="note" style={{ fontSize: 15, color: '#2B6E1C', fontWeight: 800 }}>前面 {mates} 个是同班同学最近换过的</p>}
      {items.length === 0 ? <p className="note">{kw ? '没找到，换个字试试' : '这一类还没有能兑换的把手'}</p> : (
        <div className="grid2">{items.slice(0, shown).map((x, i) => { const on = value === x.id; const short = shortTitle(x.title); const st = socialTag(x); return (
          <div key={x.id} className={`pick${on ? ' on' : ''}`} role="button" tabIndex={0} aria-pressed={on} title={x.title}
            onClick={() => { onChange(x); track('model_pick', { ...ev, modelId: x.id, props: { position: i + 1, tag: st.tag, sort, price: x.price, affordable: x.price <= available, classmates: x.classmates, popular30: x.popular30 } }); }}
            onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChange(x); } }}
            style={{ borderWidth: '2px 2px 4px', borderStyle: 'solid', borderColor: on ? '#7CC4EE' : '#E6E3DE', background: on ? '#E0F2FD' : '#fff', padding: '10px 8px' }}>
            <span style={{ position: 'relative', width: '100%' }}>
              <HandleImg coverKey={x.coverKey} title={short} />
              {(() => { const favorite = wishByModel.get(x.id); return <button type="button" className="pill p-sky" aria-pressed={!!favorite} aria-label={favorite ? `取消收藏${short}` : `收藏${short}`} disabled={wishlist.isError || addWish.isPending || removeWish.isPending}
                onClick={(e) => { e.stopPropagation(); favorite ? removeWish.mutate(favorite.id) : addWish.mutate(x.id); }}
                style={{ position: 'absolute', right: 6, top: 6, fontSize: 12, padding: '4px 8px', minHeight: 30 }}>{favorite ? '♥ 已收藏' : '♡ 收藏'}</button>; })()}
              {st.text && <span className={`pill ${st.tag === 'classmates' ? 'p-bam' : st.tag === 'hot' ? 'p-red' : 'p-gold'}`} style={{ position: 'absolute', left: 6, bottom: 6, fontSize: 12, padding: '2px 8px' }}>{st.tag === 'hot' && <Icon n="flame" s={12} />}{st.text}</span>}
            </span>
            <b className="clamp2" style={{ fontSize: 16 }}>{short}</b>
            {x.price > available ? <span className="note" style={{ fontSize: 14 }}>还差 {x.price - available} 分</span> : <span className="coin"><Coin s={16} />{x.price} 分</span>}
            {x.mine > 0 && <span className="note" style={{ fontSize: 13 }}>他换过 {x.mine} 次</span>}
            {on && <span className="tick"><Icon n="check" s={14} w={3.4} /></span>}</div>); })}</div>)}
      {items.length > shown && <button className="btn btn-w" onClick={() => { setShown(shown + PAGE); track('shop_more', { ...ev, props: { shown: shown + PAGE } }); }}>再看 {Math.min(PAGE, items.length - shown)} 个（还有 {items.length - shown} 个）</button>}
    </div>
  );
}

type BaseChoice = { kind: 'none' } | { kind: 'old'; id: string } | { kind: 'new' } | null;

export function TeacherPrint() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const practice = inPracticeMode(), scope = practice ? 'practice' : 'live';
  const [flow] = useState(newFlowId);
  const [sp] = useSearchParams();
  const [stuId, setStuId] = useState<string | null>(null);
  const models = useModels(false, stuId);
  const pre = useProfile(sp.get('s'));
  const fonts = useFonts();
  const [step, setStep] = useState(0), [stu, setStu] = useState<Student | null>(null), [handle, setHandle] = useState<string | null>(null), [base, setBase] = useState<BaseChoice>(null);
  const [text, setText] = useState(''), [styleId, setStyleId] = useState<string | null>(null), [design, setDesign] = useState<string | null>(null);
  const [hc, setHc] = useState('orange'), [bc, setBc] = useState('red'), [qty, setQty] = useState(1), [err, setErr] = useState<string | null>(null), [done, setDone] = useState<string | null>(null);
  const designsKey = practice ? ['designs', 'practice', stu?.id] : ['designs', stu?.id];
  const quoteKey = practice ? ['quote', 'practice', stu?.id, handle, design, qty] : ['quote', stu?.id, handle, design, qty];
  const studentsKey = practice ? ['students', 'practice'] : ['students'];
  const modelsKey = practice ? ['models', 'practice'] : ['models'];
  const designs = useQuery({ queryKey: designsKey, queryFn: () => api<{ items: { id: string; name: string; design: SealDesign }[] }>(`/designs?studentId=${stu!.id}`), enabled: !!stu });
  const quote = useQuery({ queryKey: quoteKey, queryFn: () => api<any>('/quotes', { body: { studentId: stu!.id, handleModelId: handle, baseDesignId: design, quantity: qty }, idem: false }), enabled: step === 3 && !!stu && !!handle });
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
    onSuccess: (r) => { setDesign(r.id); qc.invalidateQueries({ queryKey: designsKey }); setStep(3); },
    onError: (e: any) => setErr(e.message),
  });
  const submit = useMutation({
    mutationFn: () => api<{ id: string }>('/tasks', { body: { studentId: stu!.id, handleModelId: handle, handleColor: hc, baseDesignId: design, baseColor: design ? bc : null, quantity: qty, expectedTotal: quote.data.total } }),
    onSuccess: (r) => { setDone(r.id); track('redeem_submit', { sessionId: flow, modelId: handle ?? undefined, props: { total: quote.data.total, withBase: !!design, qty } }); qc.invalidateQueries({ queryKey: studentsKey }); qc.invalidateQueries({ queryKey: modelsKey }); if (!practice) qc.invalidateQueries({ queryKey: ['tasks'] }); if (stu) qc.invalidateQueries({ queryKey: ['wishlist', ...(practice ? ['practice'] : []), stu.id] }); },
    onError: (e: any) => { setErr(e.message); track('redeem_fail', { sessionId: flow, modelId: handle ?? undefined, props: { code: e.code ?? 'ERROR' } }); quote.refetch(); },
  });
  const m = models.data?.items.find((x) => x.id === handle);
  const d = designs.data?.items.find((x) => x.id === design);
  const noFonts = !!fonts.data && fonts.data.items.length === 0;
  const nameHint = stu ? (stu.name.length > 1 && stu.name.length <= 3 ? stu.name.slice(-2) : stu.name.slice(0, 4)) : '';
  useEffect(() => {
    if (step === 2) track('base_step', { sessionId: flow, modelId: handle ?? undefined });
    if (step === 3) track('confirm_view', { sessionId: flow, modelId: handle ?? undefined, props: { withBase: !!design } });
  }, [step]);
  const next = () => {
    if (step === 2) {
      if (base) track('base_choice', { sessionId: flow, props: { choice: base.kind } });
      if (base?.kind === 'new') return saveDesign.mutate();
      setDesign(base?.kind === 'old' ? base.id : null);
    }
    setStep(step + 1);
  };
  useEffect(() => { const s = pre.data?.student; if (s && !stu) { setStu({ id: s.id, login: s.login, name: s.name, py: '', available: s.available, classes: s.classes }); setStuId(s.id); setStep(1); } }, [pre.data?.student.id]);
  const canNext = (step === 0 && !!stu) || (step === 1 && !!handle) || (step === 2 && !!base && (base.kind !== 'new' || (textOk && !!styleId)));
  const restart = () => { setDone(null); setErr(null); setStep(0); setStu(null); setStuId(null); setHandle(null); setBase(null); setText(''); setStyleId(null); setDesign(null); setQty(1); qc.invalidateQueries({ queryKey: studentsKey }); };
  return (
    <div className="ty phone">
      <Topbar title="帮学生兑换" onBack={() => { track('flow_back', { sessionId: flow, props: { fromStep: step } }); if (step) setStep(step - 1); else nav('/t'); }} />
      <main className="page" style={{ gap: 14 }} data-tour="teacher-catalog">
        {practice && <section className="card col" aria-label="隔离练习环境" style={{ gap: 8, padding: 14, border: '2px solid #3280a8', background: '#eef8fc' }}><b>练习模式 · 虚构兑换</b><p className="note" style={{ margin: 0 }}>学生、作品、印章和积分都是演示数据。提交只模拟积分预留，不创建真实订单或经营记录；刷新页面会重置。</p><Link to="/t" className="note">退出练习</Link></section>}
        <Steps names={['学生', '把手', '底座', '确认']} cur={step} />
        {stu && step > 0 && <div className="card row" style={{ padding: '12px 14px' }}><Avatar name={stu.name} s={44} /><b style={{ flex: 1, fontSize: 17 }}>{stu.name}</b><span className="note">有 {stu.available} 分</span></div>}
        {step === 0 && <StudentPicker practice={practice} single selected={stu ? [stu.id] : []} onToggle={(s) => { setStu(s); setStuId(s.id); setBase(null); setDesign(null); setText(''); }} />}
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

export function Handout({ practice = false }: { practice?: boolean } = {}) {
  const qc = useQueryClient();
  const taskKey = practice ? ['tasks', 'ready', 'practice'] : ['tasks', 'ready'];
  const q = useQuery({ queryKey: taskKey, queryFn: () => api<{ items: (TaskView & { studentName: string })[] }>('/tasks?status=COMPLETED') });
  const [sel, setSel] = useState<string[]>([]), [ok, setOk] = useState<number | null>(null), [err, setErr] = useState<string | null>(null), [confirm, setConfirm] = useState(false);
  const go = useMutation({ mutationFn: () => api<{ done: string[] }>('/pickups/confirm', { body: { taskIds: sel } }), onSuccess: (r) => { setConfirm(false); setOk(r.done.length); setSel([]); practice ? qc.invalidateQueries({ queryKey: taskKey }) : qc.invalidateQueries(); }, onError: (e: any) => { setConfirm(false); setErr(e.message); } });
  const items = q.data?.items ?? [];
  const chosen = items.filter((t) => sel.includes(t.id));
  return (
    <div className="ty phone">
      <Topbar title="发成品" back={false} />
      <main className="page" data-tour="teacher-handoff">
        {practice && <section className="card col" aria-label="隔离练习环境" style={{ gap: 8, padding: 14, border: '2px solid #3280a8', background: '#eef8fc' }}><b>练习模式 · 成品交付</b><p className="note" style={{ margin: 0 }}>学生和成品都是虚构练习数据。确认只会从当前练习列表移除成品，不会记录真实交付或写入经营数据；刷新会重新开始。</p><Link to="/t/handout" className="note">退出练习</Link></section>}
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
        <div className="row"><button className="btn btn-g" style={{ flex: 2 }} disabled={go.isPending} onClick={() => go.mutate()}>{practice ? '模拟交付完成' : '都交给他们了'}</button><button className="btn btn-w" style={{ flex: 1 }} onClick={() => setConfirm(false)}>再看看</button></div>
      </Modal>}
      {ok != null && <Feedback ok title={practice ? '练习交付完成' : `发好了 ${ok} 件`} sub={practice ? `已模拟交付 ${ok} 件虚构成品；没有修改真实交付记录。` : undefined} button="继续" onClose={() => setOk(null)} />}
      {err && <Feedback ok={false} title="没成功" sub={err} button="知道了" onClose={() => setErr(null)} />}
      {!practice && <Tabbar items={TEACHER_TABS} />}
    </div>
  );
}

export { useMemo };
