import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { Empty, Loading } from '../../components/ui';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
function dateAfter(days: number) { const value = new Date(); value.setDate(value.getDate() + days); return value.toISOString().slice(0, 10); }

export function ScheduleAdmin() {
  const qc = useQueryClient();
  const classes = useQuery({ queryKey: ['classes'], queryFn: () => api<{ items: { id: string; name: string; students: number }[] }>('/classes') });
  const students = useQuery({ queryKey: ['students', 'schedule'], queryFn: () => api<{ items: { id: string; name: string; login: string; classes: string | null }[] }>('/students?limit=500') });
  const rules = useQuery({ queryKey: ['schedule-rules'], queryFn: () => api<{ rules: any[]; timezone: string }>('/admin/schedule-rules') });
  const [target, setTarget] = useState('class'), [classId, setClassId] = useState(''), [studentId, setStudentId] = useState(''), [weekday, setWeekday] = useState(6), [startsLocal, setStartsLocal] = useState('10:00'), [durationMinutes, setDurationMinutes] = useState(60), [validFrom, setValidFrom] = useState(dateAfter(0)), [validUntil, setValidUntil] = useState(''), [message, setMessage] = useState('');
  const create = useMutation({ mutationFn: () => api('/admin/schedule-rules', { body: { ...(target === 'class' ? { classId } : { studentId }), weekday, startsLocal, durationMinutes, validFrom, validUntil: validUntil || null } }), onSuccess: () => { setMessage('固定课表已保存。'); qc.invalidateQueries({ queryKey: ['schedule-rules'] }); } });
  const generate = useMutation({ mutationFn: (ruleId: string) => api<{ created: number; skipped: number; timezone: string }>(`/admin/schedule-rules/${encodeURIComponent(ruleId)}/generate`, { body: { from: dateAfter(0), through: dateAfter(13) } }), onSuccess: (result) => { setMessage(`已生成 ${result.created} 节课堂；${result.skipped} 节已存在或没有可排学生。时区：${result.timezone}`); qc.invalidateQueries({ queryKey: ['schedule-rules'] }); } });
  return <div className="col" style={{ gap: 18 }}>
    <header><h1 style={{ fontSize: 30, fontWeight: 900 }}>班级与排课</h1><p className="note">设置每周固定时间，再生成未来两周的课堂实例。每节课堂都会保存学生名单快照。门店时区：{rules.data?.timezone ?? '读取中'}</p></header>
    <section className="card col" style={{ padding: 20, gap: 14, maxWidth: 900 }}>
      <h2 style={{ fontSize: 21, fontWeight: 900 }}>添加固定课表</h2>
      <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}><button className={`chip${target === 'class' ? ' on' : ''}`} onClick={() => setTarget('class')}>整个班级</button><button className={`chip${target === 'student' ? ' on' : ''}`} onClick={() => setTarget('student')}>单个学生</button></div>
      {target === 'class' ? <label className="col">班级<select className="input" value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">选择班级</option>{classes.data?.items.map((item) => <option key={item.id} value={item.id}>{item.name}（{item.students}人）</option>)}</select></label> : <label className="col">学生<select className="input" value={studentId} onChange={(e) => setStudentId(e.target.value)}><option value="">选择学生</option>{students.data?.items.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.login}{item.classes ? ` · ${item.classes}` : ''}</option>)}</select></label>}
      <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}><label>每周<select className="input" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>{WEEKDAYS.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label><label>开始时间<input className="input" type="time" value={startsLocal} onChange={(e) => setStartsLocal(e.target.value)} /></label><label>时长（分钟）<input className="input" type="number" min={15} max={480} step={15} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} /></label></div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}><label>从哪天开始<input className="input" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} /></label><label>最后一天（可选）<input className="input" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} /></label></div>
      <button className="btn btn-g" disabled={create.isPending || (target === 'class' ? !classId : !studentId)} onClick={() => create.mutate()}>{create.isPending ? '正在保存…' : '保存固定课表'}</button>
      {create.error && <p role="alert" className="note">{(create.error as Error).message}</p>}
    </section>
    {message && <p role="status" className="card" style={{ padding: 14 }}>{message}</p>}
    <section className="col" style={{ gap: 10 }}><h2 style={{ fontSize: 22, fontWeight: 900 }}>固定课表</h2>{rules.isLoading ? <Loading /> : !rules.data?.rules.length ? <Empty text="还没有固定课表" /> : rules.data.rules.map((rule) => <article className="card spread" key={rule.id} style={{ padding: 16, gap: 12, flexWrap: 'wrap' }}><div><b style={{ fontSize: 18 }}>{rule.className || rule.studentName}</b><p className="note">{WEEKDAYS[rule.weekday]} {rule.startsLocal} · {rule.durationMinutes} 分钟 · {rule.validFrom}{rule.validUntil ? ` 至 ${rule.validUntil}` : ' 起'}</p></div><button className="btn btn-b" disabled={generate.isPending || rule.status !== 'ACTIVE'} onClick={() => generate.mutate(rule.id)}>生成未来两周课堂</button></article>)}</section>
    {rules.error && <p role="alert">{(rules.error as Error).message}</p>}
  </div>;
}
