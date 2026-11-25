import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { Empty, Loading } from '../../components/ui';
import { Link } from 'react-router-dom';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
function dateAfter(days: number) { const value = new Date(); value.setDate(value.getDate() + days); return value.toISOString().slice(0, 10); }
function dateInZone(timezone: string) { return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
function sessionLabel(source: string) { return source === 'MAKEUP' ? '补课' : source === 'EXTRA' ? '临时加课' : '固定排课'; }

export function ScheduleAdmin({ practice = false }: { practice?: boolean }) {
  const qc = useQueryClient();
  const scope = practice ? 'practice' : 'live';
  const classes = useQuery({ queryKey: ['classes', scope], queryFn: () => api<{ items: { id: string; name: string; students: number }[] }>('/classes') });
  const students = useQuery({ queryKey: ['students', 'schedule', scope], queryFn: () => api<{ items: { id: string; name: string; login: string; classes: string | null }[] }>('/students?limit=500') });
  const rules = useQuery({ queryKey: ['schedule-rules', scope], queryFn: () => api<{ rules: any[]; timezone: string }>('/admin/schedule-rules') });
  const completed = useQuery({ queryKey: ['completed-sessions', scope], queryFn: () => api<{ sessions: any[]; days: number }>('/admin/sessions/completed?days=30') });
  const upcoming = useQuery({ queryKey: ['upcoming-sessions', scope], queryFn: () => api<{ sessions: any[]; days: number }>('/admin/sessions/upcoming?days=14') });
  const sessionRequest = useRef({ fingerprint: '', key: crypto.randomUUID() });
  const [target, setTarget] = useState('class'), [classId, setClassId] = useState(''), [studentId, setStudentId] = useState(''), [weekday, setWeekday] = useState(6), [startsLocal, setStartsLocal] = useState('10:00'), [durationMinutes, setDurationMinutes] = useState(60), [validFrom, setValidFrom] = useState(dateAfter(0)), [validUntil, setValidUntil] = useState(''), [message, setMessage] = useState('');
  const [oneOffTarget, setOneOffTarget] = useState('class'), [oneOffClassId, setOneOffClassId] = useState(''), [oneOffStudentId, setOneOffStudentId] = useState(''), [oneOffSource, setOneOffSource] = useState('MAKEUP'), [oneOffDate, setOneOffDate] = useState(''), [oneOffTime, setOneOffTime] = useState('14:00'), [oneOffDuration, setOneOffDuration] = useState(60), [oneOffNote, setOneOffNote] = useState('');
  const create = useMutation({ mutationFn: () => api('/admin/schedule-rules', { body: { ...(target === 'class' ? { classId } : { studentId }), weekday, startsLocal, durationMinutes, validFrom, validUntil: validUntil || null } }), onSuccess: () => { setMessage('固定课表已保存。'); qc.invalidateQueries({ queryKey: ['schedule-rules', scope] }); } });
  const generate = useMutation({ mutationFn: (ruleId: string) => api<{ created: number; skipped: number; timezone: string }>(`/admin/schedule-rules/${encodeURIComponent(ruleId)}/generate`, { body: { from: dateAfter(0), through: dateAfter(13) } }), onSuccess: (result) => { setMessage(`已生成 ${result.created} 节课堂；${result.skipped} 节已存在或没有可排学生。时区：${result.timezone}`); qc.invalidateQueries({ queryKey: ['schedule-rules', scope] }); qc.invalidateQueries({ queryKey: ['upcoming-sessions', scope] }); } });
  const stop = useMutation({ mutationFn: (ruleId: string) => api<{ changed: boolean; cancelledSessions: number }>(`/admin/schedule-rules/${encodeURIComponent(ruleId)}/stop`, { body: {} }), onSuccess: (result) => { setMessage(result.changed ? `固定课表已停止，取消了 ${result.cancelledSessions} 节尚未开始的课堂。已完成和正在进行的课堂保留。` : '固定课表已经停止。'); qc.invalidateQueries({ queryKey: ['schedule-rules', scope] }); qc.invalidateQueries({ queryKey: ['upcoming-sessions', scope] }); } });
  const addOneOff = useMutation({ mutationFn: () => {
    const body = { ...(oneOffTarget === 'class' ? { classId: oneOffClassId } : { studentId: oneOffStudentId }), source: oneOffSource, localDate: oneOffDate, startsLocal: oneOffTime, durationMinutes: oneOffDuration, note: oneOffNote.trim() || undefined };
    const fingerprint = JSON.stringify(body);
    if (sessionRequest.current.fingerprint !== fingerprint) sessionRequest.current = { fingerprint, key: crypto.randomUUID() };
    return api<{ id: string; rosterSize: number }>('/admin/sessions', { body, idempotencyKey: sessionRequest.current.key });
  }, onSuccess: (result) => { setMessage(`已安排${sessionLabel(oneOffSource)}，名单 ${result.rosterSize} 人，老师上课当天可以登记。时间按门店时区 ${rules.data?.timezone ?? '计算'}。`); sessionRequest.current = { fingerprint: '', key: crypto.randomUUID() }; setOneOffNote(''); qc.invalidateQueries({ queryKey: ['upcoming-sessions', scope] }); }, onError: (error) => setMessage(error instanceof Error ? error.message : '课程安排失败') });
  const clearOneOffError = () => { addOneOff.reset(); setMessage(''); };
  const cancelOneOff = useMutation({ mutationFn: (sessionId: string) => api<{ changed: boolean }>(`/admin/sessions/${encodeURIComponent(sessionId)}/cancel`, { body: {} }), onSuccess: (result) => { setMessage(result.changed ? '这节课已取消，名单和更改记录已保存。' : '这节课已经取消。'); qc.invalidateQueries({ queryKey: ['upcoming-sessions', scope] }); }, onError: (error) => setMessage(error instanceof Error ? error.message : '取消课程失败') });
  return <div className="col" style={{ gap: 18 }}>
    {practice && <section className="card col" aria-label="隔离练习环境" style={{ gap: 8, padding: 14, border: '2px solid #3280a8', background: '#eef8fc' }}><b>练习模式 · 班级排课</b><p className="note" style={{ margin: 0 }}>班级、学生和课堂都是虚构数据；排课、生成、冲突和取消只保存在当前浏览器内存，不会写入正式日程、课时或经营数据。刷新会重新开始，练习不计入新手引导进度。</p><Link to="/a/schedule" className="note">退出练习</Link></section>}
    <header><h1 style={{ fontSize: 30, fontWeight: 900 }}>班级与排课</h1><p className="note">设置每周固定时间，再生成未来两周的课堂实例。每节课堂都会保存学生名单快照。门店时区：{rules.data?.timezone ?? '读取中'}</p></header>
    <section className="card col" style={{ padding: 20, gap: 14, maxWidth: 900 }} data-tour="admin-schedule">
      <h2 style={{ fontSize: 21, fontWeight: 900 }}>添加固定课表</h2>
      <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}><button className={`chip${target === 'class' ? ' on' : ''}`} onClick={() => setTarget('class')}>整个班级</button><button className={`chip${target === 'student' ? ' on' : ''}`} onClick={() => setTarget('student')}>单个学生</button></div>
      {target === 'class' ? <label className="col">班级<select className="input" value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">选择班级</option>{classes.data?.items.map((item) => <option key={item.id} value={item.id}>{item.name}（{item.students}人）</option>)}</select></label> : <label className="col">学生<select className="input" value={studentId} onChange={(e) => setStudentId(e.target.value)}><option value="">选择学生</option>{students.data?.items.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.login}{item.classes ? ` · ${item.classes}` : ''}</option>)}</select></label>}
      <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}><label>每周<select className="input" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>{WEEKDAYS.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label><label>开始时间<input className="input" type="time" value={startsLocal} onChange={(e) => setStartsLocal(e.target.value)} /></label><label>时长（分钟）<input className="input" type="number" min={15} max={480} step={15} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} /></label></div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}><label>从哪天开始<input className="input" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} /></label><label>最后一天（可选）<input className="input" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} /></label></div>
      <button className="btn btn-g" disabled={create.isPending || (target === 'class' ? !classId : !studentId)} onClick={() => create.mutate()}>{create.isPending ? '正在保存…' : '保存固定课表'}</button>
      {create.error && <p role="alert" className="note">{(create.error as Error).message}</p>}
    </section>
    <section className="card col" style={{ padding: 20, gap: 14, maxWidth: 900 }}>
      <div><h2 style={{ fontSize: 21, fontWeight: 900 }}>安排临时课程或补课</h2><p className="note" style={{ marginTop: 5 }}>按门店时区安排一次课程并保存学生名单。重复时段会提示冲突；课堂和积分、课时分别记录。</p></div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}><button className={`chip${oneOffTarget === 'class' ? ' on' : ''}`} onClick={() => { clearOneOffError(); setOneOffTarget('class'); }}>整个班级</button><button className={`chip${oneOffTarget === 'student' ? ' on' : ''}`} onClick={() => { clearOneOffError(); setOneOffTarget('student'); }}>单个学生</button></div>
      {oneOffTarget === 'class' ? <label className="col">班级<select className="input" value={oneOffClassId} onChange={(event) => { clearOneOffError(); setOneOffClassId(event.target.value); }}><option value="">选择班级</option>{classes.data?.items.map((item) => <option key={item.id} value={item.id}>{item.name}（{item.students}人）</option>)}</select></label> : <label className="col">学生<select className="input" value={oneOffStudentId} onChange={(event) => { clearOneOffError(); setOneOffStudentId(event.target.value); }}><option value="">选择学生</option>{students.data?.items.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.login}{item.classes ? ` · ${item.classes}` : ''}</option>)}</select></label>}
      <label className="col">课程类型<select className="input" value={oneOffSource} onChange={(event) => { clearOneOffError(); setOneOffSource(event.target.value); }}><option value="MAKEUP">补课</option><option value="EXTRA">临时加课</option></select></label>
      <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}><label>日期（{rules.data?.timezone ?? '门店时区'}）<input className="input" type="date" min={dateInZone(rules.data?.timezone ?? 'Asia/Shanghai')} value={oneOffDate || dateInZone(rules.data?.timezone ?? 'Asia/Shanghai')} onChange={(event) => { clearOneOffError(); setOneOffDate(event.target.value); }} /></label><label>开始时间<input className="input" type="time" value={oneOffTime} onChange={(event) => { clearOneOffError(); setOneOffTime(event.target.value); }} /></label><label>时长（分钟）<input className="input" type="number" min={15} max={480} step={15} value={oneOffDuration} onChange={(event) => { clearOneOffError(); setOneOffDuration(Number(event.target.value)); }} /></label></div>
      <label className="col">备注（可选）<input className="input" maxLength={500} value={oneOffNote} onChange={(event) => { clearOneOffError(); setOneOffNote(event.target.value); }} placeholder="例如：补上周请假的课程" /></label>
      <button className="btn btn-g" disabled={addOneOff.isPending || (oneOffTarget === 'class' ? !oneOffClassId : !oneOffStudentId) || !oneOffDate} onClick={() => addOneOff.mutate()}>{addOneOff.isPending ? '正在安排…' : `安排${sessionLabel(oneOffSource)}`}</button>
      {addOneOff.error && <p role="alert" className="note">{(addOneOff.error as Error).message}</p>}
    </section>
    {message && <p role="status" className="card" style={{ padding: 14 }}>{message}</p>}
    <section className="col" style={{ gap: 10 }}><h2 style={{ fontSize: 22, fontWeight: 900 }}>固定课表</h2>{rules.isLoading ? <Loading /> : !rules.data?.rules.length ? <Empty text="还没有固定课表" /> : rules.data.rules.map((rule) => <article className="card spread" key={rule.id} style={{ padding: 16, gap: 12, flexWrap: 'wrap' }}><div><b style={{ fontSize: 18 }}>{rule.className || rule.studentName}</b><p className="note">{WEEKDAYS[rule.weekday]} {rule.startsLocal} · {rule.durationMinutes} 分钟 · {rule.validFrom}{rule.validUntil ? ` 至 ${rule.validUntil}` : ' 起'} · {rule.status === 'ENDED' ? '已停止' : rule.status === 'PAUSED' ? '已暂停' : '进行中'}</p></div><div className="row" style={{ gap: 8 }}><button className="btn btn-b" disabled={generate.isPending || rule.status !== 'ACTIVE'} onClick={() => generate.mutate(rule.id)}>生成未来两周课堂</button>{rule.status !== 'ENDED' && <button className="btn btn-b" disabled={stop.isPending} onClick={() => { if (window.confirm('停止后不会再生成这条固定课表的课堂；尚未开始的课堂会取消，历史和正在进行的课堂保留。确定停止吗？')) stop.mutate(rule.id); }}>停止固定课表</button>}</div></article>)}</section>
    <section className="col" style={{ gap: 10 }}><h2 style={{ fontSize: 22, fontWeight: 900 }}>未来 14 天的课程</h2>{upcoming.isLoading ? <Loading /> : !upcoming.data?.sessions.length ? <Empty text="未来 14 天还没有已安排的课程" /> : upcoming.data.sessions.map((session: any) => <article className="card spread" key={session.id} style={{ padding: 16, gap: 12, flexWrap: 'wrap' }}><div><b style={{ fontSize: 17 }}>{session.className || session.studentName || '个人课程'} · {sessionLabel(session.source)}</b><p className="note">{new Date(session.startsAt).toLocaleString('zh-CN', { timeZone: rules.data?.timezone ?? 'Asia/Shanghai' })} · {session.rosterSize} 位学生{session.status === 'IN_PROGRESS' ? ' · 进行中' : ''}</p></div>{session.status === 'SCHEDULED' && <button className="btn btn-b" disabled={cancelOneOff.isPending} onClick={() => { if (window.confirm('取消这节尚未开始的课堂？系统会保留名单和取消记录，且不会扣课时。')) cancelOneOff.mutate(session.id); }}>取消这节课</button>}</article>)}</section>
    {upcoming.error && <p role="alert" className="note">{(upcoming.error as Error).message}</p>}
    <section className="col" style={{ gap: 10 }}><h2 style={{ fontSize: 22, fontWeight: 900 }}>最近已完成课堂 · 更正到课</h2><p className="note">只更正实际记录错误。到课状态跨越“计课/不计课”时会同步冲正或补记课时，并保留原因和操作记录。</p>
      {completed.isLoading ? <Loading /> : !completed.data?.sessions.length ? <Empty text="近 30 天还没有已完成的课堂" /> : completed.data.sessions.map((session: any) => <article className="card col" key={session.id} style={{ padding: 16, gap: 10 }}>
        <div><b>{session.className || '个人课程'}</b><p className="note">{new Date(session.startsAt).toLocaleString('zh-CN')} · {session.roster.length} 位学生</p></div>
        <div className="col" style={{ gap: 8 }}>{session.roster.map((student: any) => <AttendanceCorrection key={student.studentId} sessionId={session.id} student={student} onSaved={() => qc.invalidateQueries({ queryKey: ['completed-sessions'] })} />)}</div>
      </article>)}
      {completed.error && <p role="alert">{(completed.error as Error).message}</p>}
      {completed.data?.sessions.length === 100 && <p className="note">仅显示最近 100 节课堂，请缩小时间范围后查询更多记录。</p>}
    </section>
    {rules.error && <p role="alert">{(rules.error as Error).message}</p>}
  </div>;
}

const ATTENDANCE_LABELS: Record<string, string> = { PRESENT: '到课', EXCUSED: '请假', ABSENT: '缺课', MAKEUP: '补课到课', CANCELLED: '本次取消' };
const CREDIT_LABELS: Record<string, string> = { CONSUMED: '已扣课时', NO_VALID_CREDITS: '当时无有效课时', REVERSED: '课时已冲正', NOT_ATTENDED: '未计课' };

function AttendanceCorrection({ sessionId, student, onSaved }: { sessionId: string; student: any; onSaved: () => void }) {
  const [status, setStatus] = useState(student.attendanceStatus), [reason, setReason] = useState(''), [feedback, setFeedback] = useState('');
  const correction = useMutation({
    mutationFn: () => api<any>(`/admin/sessions/${encodeURIComponent(sessionId)}/attendance-corrections`, { body: { studentId: student.studentId, status, reason: reason.trim() } }),
    onSuccess: (result) => { setReason(''); setFeedback(result.creditStatus === 'NO_VALID_CREDITS' ? '到课已更正，课时不足，待管理员核对课包。' : result.creditStatus === 'REVERSED' ? '到课已更正，原课时已冲正。' : result.creditStatus === 'CONSUMED' ? '到课已更正，已按课包补记 1 课时。' : '到课已更正，记录已保存。'); onSaved(); },
    onError: (error: any) => setFeedback(error.message),
  });
  return <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center', borderTop: '1px solid #eee', paddingTop: 8 }}>
    <b style={{ minWidth: 100 }}>{student.studentName}</b><span className="note">{ATTENDANCE_LABELS[student.attendanceStatus] ?? student.attendanceStatus} · {CREDIT_LABELS[student.creditStatus] ?? '课时未记录'}</span>
    <select className="input" aria-label={`${student.studentName}更正后的到课状态`} value={status} onChange={(event) => setStatus(event.target.value)} style={{ width: 130, minHeight: 40 }}>
      {Object.entries(ATTENDANCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
    <input className="input" aria-label={`${student.studentName}更正原因`} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="填写更正原因" maxLength={500} style={{ flex: '1 1 180px', minHeight: 40 }} />
    <button className="btn btn-b" disabled={correction.isPending || status === student.attendanceStatus || reason.trim().length < 2} onClick={() => correction.mutate()}>{correction.isPending ? '保存中…' : '保存更正'}</button>
    {feedback && <span className="note" role={correction.isError ? 'alert' : 'status'}>{feedback}</span>}
  </div>;
}
