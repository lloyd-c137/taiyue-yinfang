import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, inPracticeMode } from '../../lib/api';
import { Icon, Loading, Modal, Toast } from '../../components/ui';

type Insight = { id: string; studentId: string; student: string; type: string; issue: string; refs: string[]; facts: Record<string, any> };
type Followup = { id: string; studentId: string; student: string; triggerType: string; issue: string; action: string; status: string; result?: string; nextFollowupAt?: string; createdAt: string; assignee?: string };
const typeLabel: Record<string, string> = { CONSECUTIVE_ABSENCE: '连续缺课', PACKAGE_EXPIRING: '课包临近到期' };
const statusLabel: Record<string, string> = { OPEN: '待处理', WAITING: '跟进中', RESOLVED: '已解决', CLOSED: '已关闭' };
const localDate = (value?: string) => value ? new Date(value).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '未安排';

export function Followups() {
  const qc = useQueryClient();
  const scope = inPracticeMode() ? 'practice' : 'live';
  const insightsKey = ['followup-insights', scope];
  const recordsKey = ['followups', scope];
  const metricsKey = ['followup-metrics', scope];
  const [selected, setSelected] = useState<Insight | null>(null);
  const [action, setAction] = useState('');
  const [nextAt, setNextAt] = useState('');
  const [results, setResults] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const insights = useQuery({ queryKey: insightsKey, queryFn: () => api<{ items: Insight[] }>('/admin/followups/insights') });
  const records = useQuery({ queryKey: recordsKey, queryFn: () => api<{ items: Followup[] }>('/admin/followups') });
  const metrics = useQuery({ queryKey: metricsKey, queryFn: () => api<any>('/admin/followups/metrics') });
  const create = useMutation({ mutationFn: () => api('/admin/followups', { body: { insightId: selected!.id, action, nextFollowupAt: nextAt ? new Date(nextAt).toISOString() : null } }),
    onSuccess: () => { setSelected(null); setAction(''); setNextAt(''); setToast('跟进已创建'); void qc.invalidateQueries({ queryKey: insightsKey }); void qc.invalidateQueries({ queryKey: recordsKey }); void qc.invalidateQueries({ queryKey: metricsKey }); },
    onError: (e: any) => setError(e?.message ?? '创建失败，请重试') });
  const update = useMutation({ mutationFn: ({ id, body }: { id: string; body: any }) => api(`/admin/followups/${id}`, { method: 'PATCH', body }),
    onSuccess: () => { setError(''); setToast('跟进已更新'); void qc.invalidateQueries({ queryKey: insightsKey }); void qc.invalidateQueries({ queryKey: recordsKey }); void qc.invalidateQueries({ queryKey: metricsKey }); },
    onError: (e: any) => setError(e?.message ?? '更新失败，请重试') });
  const openFollowups = (records.data?.items ?? []).filter((x) => x.status === 'OPEN' || x.status === 'WAITING');
  return <>
    <div className="spread" data-tour="admin-followups" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}><div><h1 style={{ fontSize: 32, fontWeight: 900 }}>学生跟进</h1><p className="note">提醒只依据已记录的课堂和课包事实。跟进后继续观察，不把相关变化说成因果。</p></div><button className="btn btn-w btn-sm" onClick={() => { void insights.refetch(); void records.refetch(); void metrics.refetch(); }}><Icon n="refresh" />刷新数据</button></div>
    {error && <div className="card" role="alert" style={{ padding: 12, color: '#B42A22' }}>{error}</div>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 12, margin: '14px 0' }}>
      {[['待处理', metrics.data?.open ?? '—'], ['已解决', metrics.data?.resolved ?? '—'], ['缺课跟进样本', metrics.data?.absenceFollowupsWithFullWindow ?? '—'], ['30 天内恢复到课', metrics.data?.absenceFollowupsWithFullWindow ? `${metrics.data.resumedWithin30Days}/${metrics.data.absenceFollowupsWithFullWindow}` : '证据不足']].map(([label, value]) => <div className="card col" key={label} style={{ padding: 16, gap: 4 }}><span className="note">{label}</span><b className="big">{value}</b></div>)}
    </div>
    <p className="note">{metrics.data?.evidence ?? '正在读取跟进观察数据。'}</p>
    <h2 className="sec">需要留意 <span className="note">{insights.data?.items.length ?? 0}</span></h2>
    {insights.isLoading ? <Loading /> : !insights.data?.items.length ? <div className="card" style={{ padding: 18 }}>目前没有符合规则的提醒。缺少课堂或课包数据时，不会推测。</div> : <div className="col" style={{ gap: 12 }}>
      {insights.data.items.map((x) => <article className="card spread" key={x.id} style={{ padding: 16, gap: 16, alignItems: 'center', flexWrap: 'wrap' }}><div className="col" style={{ gap: 5, flex: '1 1 320px' }}><b style={{ fontSize: 18 }}>{x.student} · {typeLabel[x.type] ?? x.type}</b><span>{x.issue}</span><small className="note">{x.type === 'CONSECUTIVE_ABSENCE' ? `${localDate(x.facts.latestAbsenceAt)}、${localDate(x.facts.previousAbsenceAt)} 两节已完成课堂` : `课包「${x.facts.packageName}」剩余 ${x.facts.remainingCredits} 节 · 到期 ${localDate(x.facts.expiresAt)}`}</small></div><button className="btn btn-g btn-sm" onClick={() => { setSelected(x); setError(''); }}><Icon n="plus" />记录跟进</button></article>)}
    </div>}
    <h2 className="sec" style={{ marginTop: 22 }}>跟进事项 <span className="note">{openFollowups.length} 项未完成</span></h2>
    {records.isLoading ? <Loading /> : !records.data?.items.length ? <div className="card" style={{ padding: 18 }}>还没有跟进记录。</div> : <div className="col" style={{ gap: 12 }}>
      {records.data.items.map((r) => <article className="card col" key={r.id} style={{ padding: 16, gap: 9 }}><div className="spread" style={{ flexWrap: 'wrap' }}><b style={{ fontSize: 18 }}>{r.student} · {typeLabel[r.triggerType] ?? r.triggerType}</b><span className={`pill ${r.status === 'RESOLVED' ? 'p-green' : r.status === 'CLOSED' ? 'p-gray' : 'p-bam'}`}>{statusLabel[r.status] ?? r.status}</span></div><div>{r.issue}</div><div><b>已采取行动：</b>{r.action}</div><div className="note">负责：{r.assignee ?? '未指定'} · 下次跟进：{localDate(r.nextFollowupAt)} · 建立于 {localDate(r.createdAt)}</div>{r.result && <div><b>处理结果：</b>{r.result}</div>}
        {(r.status === 'OPEN' || r.status === 'WAITING') && <><textarea className="input" aria-label={`${r.student}处理结果`} placeholder="记录联系或处理结果；解决事项时必填" rows={2} value={results[r.id] ?? ''} onChange={(e) => setResults({ ...results, [r.id]: e.target.value })} /><div className="row" style={{ flexWrap: 'wrap' }}><button className="btn btn-w btn-sm" disabled={update.isPending} onClick={() => update.mutate({ id: r.id, body: { status: 'WAITING', result: results[r.id] || null } })}>继续跟进</button><button className="btn btn-g btn-sm" disabled={update.isPending || (results[r.id] ?? '').trim().length < 2} onClick={() => update.mutate({ id: r.id, body: { status: 'RESOLVED', result: results[r.id] } })}>标记已解决</button><button className="btn btn-w btn-sm" disabled={update.isPending} onClick={() => update.mutate({ id: r.id, body: { status: 'CLOSED', result: results[r.id] || null } })}>关闭事项</button></div></>}
      </article>)}
    </div>}
    {selected && <Modal label="创建学生跟进" onClose={() => setSelected(null)}><h2 style={{ fontSize: 24, fontWeight: 900 }}>{selected.student} · {typeLabel[selected.type]}</h2><p>{selected.issue}</p><p className="note">依据：{selected.type === 'CONSECUTIVE_ABSENCE' ? `${localDate(selected.facts.latestAbsenceAt)}、${localDate(selected.facts.previousAbsenceAt)} 两节已完成课堂记录为缺课` : `「${selected.facts.packageName}」还有 ${selected.facts.remainingCredits} 节，${localDate(selected.facts.expiresAt)} 到期`}</p><label className="col" style={{ gap: 6 }}><b>准备采取什么行动？</b><textarea className="input" rows={3} value={action} onChange={(e) => setAction(e.target.value)} placeholder="例如：联系学生家庭了解情况，并协商合适的补课时间" /></label><label className="col" style={{ gap: 6, margin: '12px 0' }}><b>下次跟进时间（可选）</b><input className="input" type="datetime-local" value={nextAt} onChange={(e) => setNextAt(e.target.value)} /></label>{error && <p className="err">{error}</p>}<button className="btn btn-g" disabled={action.trim().length < 2 || create.isPending} onClick={() => create.mutate()}>{create.isPending ? '保存中…' : '创建跟进'}</button></Modal>}
    {toast && <Toast msg={toast} onDone={() => setToast('')} />}
  </>;
}
