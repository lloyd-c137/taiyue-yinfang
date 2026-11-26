import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiErr } from '../../lib/api';
import { Loading } from '../../components/ui';

type ClassItem = { id: string; name: string; students: number };
type VariantMetrics = {
  variant: 'STANDARD' | 'COMPACT'; exposures: number; startedFlows: number; completedFlows: number;
  failedFlows: number; attendanceSavedFlows: number; completionRate: number | null; failureRate: number | null;
  medianDurationSeconds: number | null; scheduledSessions: number; completedSessions: number; attended: number;
  attendanceDenominator: number; attendanceRate: number | null; consumedCredits: number; noValidCredits: number;
  creditCoverageRate: number | null;
};
type Experiment = {
  id: string; name: string; hypothesis: string; version: string; primaryMetric: 'MEDIAN_DURATION' | 'COMPLETION_RATE';
  guardrailMetric: 'FAILURE_RATE'; status: 'ACTIVE' | 'COMPLETED' | 'EXPIRED'; startsAt: string; endsAt: string; timezone: string;
  assignments: { classId: string; className: string; variant: 'STANDARD' | 'COMPACT' }[];
  metrics: VariantMetrics[]; evidence: string; evidenceNote: string;
};

const percent = (value: number | null) => value == null ? '无法计算' : `${Math.round(value * 100)}%`;
const dateTime = (value: string, timezone: string) => new Intl.DateTimeFormat('zh-CN', { timeZone: timezone, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
const variantLabel = (variant: 'STANDARD' | 'COMPACT') => variant === 'STANDARD' ? 'A · 常规名单' : 'B · 紧凑名单';

export function Experiments() {
  const client = useQueryClient();
  const [name, setName] = useState('课堂名单紧凑排版试验');
  const [hypothesis, setHypothesis] = useState('紧凑名单减少滚动，让老师更快完成课堂登记，同时不增加操作失败。');
  const [classIds, setClassIds] = useState<string[]>([]);
  const [primaryMetric, setPrimaryMetric] = useState<'MEDIAN_DURATION' | 'COMPLETION_RATE'>('MEDIAN_DURATION');
  const [durationDays, setDurationDays] = useState(14);
  const [notice, setNotice] = useState('');
  const classes = useQuery({ queryKey: ['experiment-classes'], queryFn: () => api<{ items: ClassItem[] }>('/classes') });
  const experiments = useQuery({ queryKey: ['experiments'], queryFn: () => api<{ items: Experiment[] }>('/experiments/admin') });
  const active = experiments.data?.items.find((item) => item.status === 'ACTIVE');
  const create = useMutation({
    mutationFn: () => api<Experiment>('/experiments/admin', { body: { name, hypothesis, classIds, durationDays, primaryMetric } }),
    onSuccess: async () => { setNotice('实验已开始，班级分组已固定'); setClassIds([]); await client.invalidateQueries({ queryKey: ['experiments'] }); },
  });
  const finish = useMutation({
    mutationFn: (experimentId: string) => api(`/experiments/admin/${encodeURIComponent(experimentId)}/finish`, { body: {} }),
    onSuccess: async () => { setNotice('实验已结束，已有记录保留'); await client.invalidateQueries({ queryKey: ['experiments'] }); },
  });

  return <div className="col" style={{ gap: 18 }}>
    <div><h1 style={{ fontSize: 32, fontWeight: 900 }}>产品实验</h1><p className="note">按班级固定分组，对比课堂名单排版。只记录课堂操作结果和真实到课数据，不改变到课默认值、积分或课时规则。</p></div>
    {active ? <section className="card col" style={{ padding: 18, gap: 12 }}>
      <div className="spread" style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}><div className="col" style={{ gap: 5 }}><h2 style={{ fontSize: 21, fontWeight: 900 }}>{active.name}</h2><p className="note">进行中 · {dateTime(active.startsAt, active.timezone)} 至 {dateTime(active.endsAt, active.timezone)}</p></div><button className="btn btn-r btn-sm" disabled={finish.isPending} onClick={() => finish.mutate(active.id)}>{finish.isPending ? '正在结束…' : '结束实验'}</button></div>
      <p>{active.hypothesis}</p>
      <div className="experiment-groups">{(['STANDARD', 'COMPACT'] as const).map((variant) => <div className="experiment-group" key={variant}>
        <h3>{variantLabel(variant)}</h3>
        <p className="note">{active.assignments.filter((item) => item.variant === variant).map((item) => item.className).join('、') || '暂无班级'}</p>
      </div>)}</div>
      <ExperimentResults experiment={active} />
    </section> : <section className="card col" style={{ padding: 18, gap: 12 }}>
      <div><h2 style={{ fontSize: 21, fontWeight: 900 }}>开始一项课堂排版实验</h2><p className="note">至少选择 2 个有效班级。系统会尽量均衡地分组，并在实验期间保持分组不变。</p></div>
      <label className="col">实验名称<input className="input" maxLength={160} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label className="col">要验证的假设<textarea className="input" rows={2} maxLength={1000} value={hypothesis} onChange={(event) => setHypothesis(event.target.value)} /></label>
      <label className="col">观察时长<select className="input" value={durationDays} onChange={(event) => setDurationDays(Number(event.target.value))}><option value={7}>7 天</option><option value={14}>14 天</option><option value={30}>30 天</option></select></label>
      <label className="col">主要指标<select className="input" value={primaryMetric} onChange={(event) => setPrimaryMetric(event.target.value as typeof primaryMetric)}><option value="MEDIAN_DURATION">课堂完成用时中位数</option><option value="COMPLETION_RATE">课堂流程完成率</option></select></label>
      <div className="col" style={{ gap: 8 }}><b>参与班级</b>{classes.isLoading ? <Loading /> : classes.isError ? <p className="note" role="alert">{classes.error instanceof ApiErr ? classes.error.message : '班级列表暂时无法读取'}</p> : !classes.data?.items.length ? <p className="note">还没有有效班级</p> : <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>{classes.data.items.map((item) => <button type="button" key={item.id} aria-pressed={classIds.includes(item.id)} className={`chip${classIds.includes(item.id) ? ' on' : ''}`} onClick={() => setClassIds((selected) => selected.includes(item.id) ? selected.filter((id) => id !== item.id) : [...selected, item.id])}>{item.name} · {item.students} 人</button>)}</div>}</div>
      <div className="experiment-groups"><div className="experiment-group"><b>A · 常规名单</b><p className="note">现有名单行高</p></div><div className="experiment-group"><b>B · 紧凑名单</b><p className="note">名单行高缩至 48px</p></div></div>
      <p className="note">保护指标：课堂操作失败率。到课率和实际消课结果会单独展示。每组少于 10 次实际曝光时标记为证据不足；数据只用于描述比较，不代表因果结论。</p>
      <button className="btn btn-b" disabled={create.isPending || name.trim().length === 0 || hypothesis.trim().length === 0 || classIds.length < 2 || classes.isLoading} onClick={() => { setNotice(''); create.mutate(); }}>{create.isPending ? '正在创建…' : `开始实验 · ${classIds.length} 个班级`}</button>
      {create.error && <p role="alert" className="note">{(create.error as Error).message}</p>}
    </section>}
    {notice && <p className="note" role="status">{notice}</p>}
    {experiments.isLoading && <Loading />}
    {experiments.isError && <p role="alert" className="note">{experiments.error instanceof ApiErr ? experiments.error.message : '实验记录暂时无法读取'}</p>}
    {(experiments.data?.items ?? []).filter((item) => item.id !== active?.id).map((item) => <section className="card col" style={{ padding: 18, gap: 10 }} key={item.id}>
      <div><h2 style={{ fontSize: 20, fontWeight: 850 }}>{item.name}</h2><p className="note">{item.status === 'COMPLETED' ? '已结束' : '已到期'} · {dateTime(item.startsAt, item.timezone)} 至 {dateTime(item.endsAt, item.timezone)}</p></div>
      <ExperimentResults experiment={item} />
      {item.status !== 'COMPLETED' && <button className="btn btn-w btn-sm" style={{ alignSelf: 'flex-start' }} disabled={finish.isPending} onClick={() => finish.mutate(item.id)}>归档已到期实验</button>}
    </section>)}
  </div>;
}

function ExperimentResults({ experiment }: { experiment: Experiment }) {
  const standard = experiment.metrics.find((metric) => metric.variant === 'STANDARD');
  const compact = experiment.metrics.find((metric) => metric.variant === 'COMPACT');
  const primaryName = experiment.primaryMetric === 'MEDIAN_DURATION' ? '课堂完成用时中位数' : '课堂流程完成率';
  const primaryDelta = experiment.primaryMetric === 'MEDIAN_DURATION'
    ? standard?.medianDurationSeconds != null && compact?.medianDurationSeconds != null ? `${compact.medianDurationSeconds - standard.medianDurationSeconds} 秒` : '无法计算'
    : standard?.completionRate != null && compact?.completionRate != null ? `${Math.round((compact.completionRate - standard.completionRate) * 100)} 个百分点` : '无法计算';
  const failureDelta = standard?.failureRate != null && compact?.failureRate != null
    ? `${Math.round((compact.failureRate - standard.failureRate) * 100)} 个百分点` : '无法计算';
  return <>
    <p className="experiment-delta"><b>主要指标：{primaryName}</b><span>B − A：{primaryDelta}</span><span>保护指标失败率 B − A：{failureDelta}</span></p>
    <div className="experiment-results">{experiment.metrics.map((metric) => <div className="experiment-result" key={metric.variant}>
      <b>{variantLabel(metric.variant)}</b>
      <span>{metric.exposures} 次曝光 · {metric.completedFlows}/{metric.startedFlows} 次课堂完成</span>
      <span>课堂中位用时：{metric.medianDurationSeconds == null ? '无法计算' : `${metric.medianDurationSeconds} 秒`}</span>
      <span>操作失败率：{percent(metric.failureRate)}（{metric.failedFlows} 次）</span>
      <span>实际课堂：{metric.completedSessions}/{metric.scheduledSessions} 节已完成</span>
      <span>实际到课率：{percent(metric.attendanceRate)} · 消课覆盖：{percent(metric.creditCoverageRate)}</span>
    </div>)}</div>
    <p className="note" role="status">{experiment.evidenceNote}</p>
  </>;
}
