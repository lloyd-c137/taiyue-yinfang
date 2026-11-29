import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fileUrl } from '../../lib/api';
import { Empty, Icon, Loading, Modal, Toast, timeAgo } from '../../components/ui';
import type { PosterAsset } from './PosterLibrary';

type SubTab = 'baseline' | 'credits' | 'events' | 'report';

const EVENT_TYPE_OPTS = [
  { id: 'poster_view', label: '驻足看海报' },
  { id: 'poster_ask', label: '因海报提问' },
  { id: 'interest_express', label: '表达印章兴趣' },
  { id: 'goal_set', label: '设定兑换目标' },
  { id: 'motivation_signal', label: '练字意愿提升' },
  { id: 'parent_inquiry', label: '家长询问活动' },
  { id: 'complaint_feedback', label: '投诉/负面反馈' },
] as const;

const SOURCE_OPTS = [
  { id: 'UNKNOWN', label: '未知（默认）' },
  { id: 'POSTER', label: '海报引发' },
  { id: 'PEER', label: '同学带动' },
  { id: 'TEACHER_MENTION', label: '老师提及' },
  { id: 'MALL_BROWSE', label: '商城浏览' },
] as const;

const STATUS_META: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: '草稿', cls: 'p-gray' },
  BASELINE: { label: '基线期', cls: 'p-amber' },
  INTERVENTION: { label: '干预期', cls: 'p-sky' },
  COMPLETED: { label: '已结束', cls: 'p-bam' },
};

const todayIso = () => new Date().toISOString().slice(0, 10);
const daysAgoIso = (n: number) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);
const pct = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v * 1000) / 10}%`);
const pp = (v: number | null | undefined) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v} pp`);

export function ExperimentLogs() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string>('');
  const [tab, setTab] = useState<SubTab>('baseline');
  const [createOpen, setCreateOpen] = useState(false);
  const [toast, setToast] = useState<{ m: string; ok: boolean } | null>(null);

  const listQ = useQuery({ queryKey: ['field-experiments'], queryFn: () => api<{ items: any[] }>('/tech/experiment-logs') });
  const classesQ = useQuery({ queryKey: ['classes'], queryFn: () => api<{ items: any[] }>('/classes') });
  const modelsQ = useQuery({ queryKey: ['models', 'all'], queryFn: () => api<{ items: any[] }>('/models?all=1') });

  const activeId = selectedId || listQ.data?.items?.[0]?.id || '';
  const detailQ = useQuery({
    queryKey: ['field-experiment', activeId],
    queryFn: () => api<any>(`/tech/experiment-logs/${encodeURIComponent(activeId)}`),
    enabled: !!activeId,
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['field-experiments'] });
    if (activeId) qc.invalidateQueries({ queryKey: ['field-experiment', activeId] });
  };
  const notify = (m: string, ok = true) => setToast({ m, ok });

  const detail = detailQ.data;
  const exp = detail?.experiment;
  const summary = detail?.summary;

  return (
    <div className="col" style={{ gap: 20 }}>
      {/* 页头 */}
      <div className="spread" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div className="col" style={{ gap: 6 }}>
          <h1 className="pg-h1">实验数据记录</h1>
          <p className="note">海报 A/B 实验全周期台账：建立并锁定基线 → 周期消课录入 → 线下兴趣埋点 → 护栏巡检与 DID 双重差分评估。</p>
        </div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          {exp && (
            <>
              <a className="btn btn-w btn-sm" href={`/api/v1/tech/experiment-logs/${encodeURIComponent(exp.id)}/export?type=events`}>
                <Icon n="download" s={16} />导出行为 CSV
              </a>
              <a className="btn btn-w btn-sm" href={`/api/v1/tech/experiment-logs/${encodeURIComponent(exp.id)}/export?type=snapshots`}>
                <Icon n="download" s={16} />导出消课/护栏 CSV
              </a>
            </>
          )}
          <button className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
            <Icon n="plus" s={16} />新建海报实验
          </button>
        </div>
      </div>

      {/* 实验选择器 & 状态摘要 */}
      {listQ.isLoading ? <Loading /> : !listQ.data?.items?.length ? (
        <div className="card col" style={{ padding: 36, alignItems: 'center', gap: 14, textAlign: 'center' }}>
          <Empty text="还没有海报 A/B 实验档案" />
          <p className="note" style={{ maxWidth: 480 }}>先新建一个实验并配对 A 组（贴海报）与 B 组（对照）班级，即可建立数据基线并开始录入。</p>
          <button className="btn btn-primary" onClick={() => setCreateOpen(true)}><Icon n="plus" s={18} />创建第一个海报实验</button>
        </div>
      ) : (
        <>
          <section className="card exp-bar">
            <div className="row" style={{ gap: 12, flexWrap: 'wrap', flex: 1 }}>
              <select
                className="input"
                style={{ width: 'auto', minWidth: 240, height: 42, fontSize: 15 }}
                aria-label="选择实验"
                value={activeId}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                {listQ.data.items.map((item) => (
                  <option key={item.id} value={item.id}>{item.code} · {item.name}</option>
                ))}
              </select>
              {exp && (
                <>
                  <span className={`pill ${STATUS_META[exp.status]?.cls ?? 'p-gray'}`}>{STATUS_META[exp.status]?.label ?? exp.status}</span>
                  <span className={`pill ${exp.baselineLockedAt ? 'p-bam' : 'p-amber'}`}>
                    {exp.baselineLockedAt ? '基线已锁定' : '基线未锁定'}
                  </span>
                  {exp.posterVariant && <span className="pill p-gray">海报：{exp.posterVariant}</span>}
                </>
              )}
            </div>
            {summary && (
              <div className="row exp-bar-stats">
                <div><span className="lbl">锁定学生</span><b className="num">{summary.participants.a}A / {summary.participants.b}B</b></div>
                <div><span className="lbl">兴趣记录</span><b className="num">{summary.groups.A.events.total + summary.groups.B.events.total} 条</b></div>
                <div>
                  <span className="lbl">DID 净变化</span>
                  <b className="num" style={{ color: summary.did.meetsThreshold ? 'var(--tone-jade)' : 'var(--ink-primary)' }}>
                    {pp(summary.did.creditRateNetPp)}
                  </b>
                </div>
              </div>
            )}
          </section>

          {/* 4 个子 Tab */}
          <div className="seg-tabs" role="tablist" aria-label="实验数据分区">
            {([
              ['baseline', '1. 建立数据基线'],
              ['credits', '2. 周期消课录入'],
              ['events', '3. 线下兴趣埋点'],
              ['report', '4. 护栏与 DID 报告'],
            ] as [SubTab, string][]).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={`seg-tab${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </div>

          {detailQ.isLoading || !detail ? <Loading /> : (
            <div className="page-in" key={`${activeId}-${tab}`}>
              {tab === 'baseline' && <BaselineTab detail={detail} classes={classesQ.data?.items ?? []} onChanged={refresh} notify={notify} />}
              {tab === 'credits' && <CreditsTab detail={detail} onChanged={refresh} notify={notify} />}
              {tab === 'events' && <EventsTab detail={detail} models={modelsQ.data?.items ?? []} onChanged={refresh} notify={notify} />}
              {tab === 'report' && <ReportTab detail={detail} onChanged={refresh} notify={notify} />}
            </div>
          )}
        </>
      )}

      {createOpen && (
        <CreateExperimentModal
          classes={classesQ.data?.items ?? []}
          onClose={() => setCreateOpen(false)}
          onCreated={(id) => {
            setCreateOpen(false);
            setSelectedId(id);
            setTab('baseline');
            refresh();
            notify('实验已创建，请先建立并锁定数据基线');
          }}
        />
      )}
      {toast && <Toast msg={toast.m} ok={toast.ok} onDone={() => setToast(null)} />}
    </div>
  );
}

/* ============================================================================
 * 1. 建立数据基线
 * ============================================================================ */
function BaselineTab({ detail, classes, onChanged, notify }: { detail: any; classes: any[]; onChanged: () => void; notify: (m: string, ok?: boolean) => void }) {
  const { experiment: exp, cohorts, participants, snapshots, summary, overlapStudents } = detail;
  const [pasteOpen, setPasteOpen] = useState(false);
  const [addGroupOpen, setAddGroupOpen] = useState(false);
  const [pasteCohort, setPasteCohort] = useState(cohorts[0]?.id ?? '');
  const [pasteText, setPasteText] = useState('');
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [unlockReason, setUnlockReason] = useState('');

  const [cohortId, setCohortId] = useState(cohorts[0]?.id ?? '');
  const [periodStart, setPeriodStart] = useState(exp.baselineStart || daysAgoIso(28));
  const [periodEnd, setPeriodEnd] = useState(exp.baselineEnd || todayIso());
  const [openingCredits, setOpeningCredits] = useState('0');
  const [addedCredits, setAddedCredits] = useState('0');
  const [consumedCredits, setConsumedCredits] = useState('0');
  const [scheduledAtt, setScheduledAtt] = useState('0');
  const [actualAtt, setActualAtt] = useState('0');
  const [avgGapDays, setAvgGapDays] = useState('');
  const [dataSource, setDataSource] = useState<'HISTORICAL_LEDGER' | 'SYSTEM_PULL' | 'MANUAL'>(exp.baselineMode === 'HISTORICAL' ? 'HISTORICAL_LEDGER' : 'MANUAL');
  const [evidenceKey, setEvidenceKey] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!cohortId && cohorts[0]?.id) setCohortId(cohorts[0].id);
  }, [cohorts, cohortId]);

  const importClasses = useMutation({
    mutationFn: () => api<{ added: number }>(`/tech/experiment-logs/${exp.id}/participants/import-classes`, { body: {} }),
    onSuccess: (r) => { onChanged(); notify(`已锁定导入 ${r.added} 名班级在读学生`); },
    onError: (e: any) => notify(e.message, false),
  });

  const addManual = useMutation({
    mutationFn: () => {
      const lines = pasteText.split('\n').map((l) => l.trim()).filter(Boolean);
      const items = lines.map((line) => {
        const [studentName, ageRaw, creditsRaw] = line.split(/[,，\t]/).map((x) => x.trim());
        const ageYears = ageRaw && /^\d+$/.test(ageRaw) ? Number(ageRaw) : null;
        const initialCredits = creditsRaw && !Number.isNaN(Number(creditsRaw)) ? Number(creditsRaw) : 0;
        return { studentName, ageYears, initialCredits, note: '' };
      }).filter((x) => x.studentName);
      return api(`/tech/experiment-logs/${exp.id}/participants`, { body: { cohortId: pasteCohort, items } });
    },
    onSuccess: (r: any) => { setPasteOpen(false); setPasteText(''); onChanged(); notify(`已添加并锁定 ${r.added} 名学生`); },
    onError: (e: any) => notify(e.message, false),
  });

  const patchParticipant = useMutation({
    mutationFn: (p: { pid: string; status: string }) => api(`/tech/experiment-logs/${exp.id}/participants/${p.pid}`, { method: 'PATCH', body: { status: p.status } }),
    onSuccess: () => { onChanged(); notify('学生状态已更新'); },
    onError: (e: any) => notify(e.message, false),
  });

  const pullSystem = useMutation({
    mutationFn: () => api<any>(`/tech/experiment-logs/${exp.id}/system-metrics?cohortId=${encodeURIComponent(cohortId)}&periodStart=${encodeURIComponent(periodStart)}&periodEnd=${encodeURIComponent(periodEnd)}`),
    onSuccess: (r) => {
      setOpeningCredits(String(r.openingCredits));
      setAddedCredits(String(r.addedCredits));
      setConsumedCredits(String(r.consumedCredits));
      setScheduledAtt(String(r.scheduledAttendances));
      setActualAtt(String(r.actualAttendances));
      setDataSource('SYSTEM_PULL');
      notify(`已拉取系统数据（${r.studentCount} 名已关联学生），请核对后保存`);
    },
    onError: (e: any) => notify(e.message, false),
  });

  const saveBaseline = useMutation({
    mutationFn: () => api(`/tech/experiment-logs/${exp.id}/snapshots`, {
      body: {
        kind: 'BASELINE', cohortId, phase: 'BASELINE', periodStart, periodEnd,
        openingCredits: Number(openingCredits) || 0,
        addedCredits: Number(addedCredits) || 0,
        consumedCredits: Number(consumedCredits) || 0,
        scheduledAttendances: Number(scheduledAtt) || 0,
        actualAttendances: Number(actualAtt) || 0,
        avgGapDays: avgGapDays ? Number(avgGapDays) : null,
        dataSource, evidenceFileKey: evidenceKey, note,
      },
    }),
    onSuccess: () => { setNote(''); setEvidenceKey(null); onChanged(); notify('基线数据已保存'); },
    onError: (e: any) => notify(e.message, false),
  });

  const lockMut = useMutation({
    mutationFn: (body: { action: 'lock' | 'unlock'; reason?: string }) => api(`/tech/experiment-logs/${exp.id}/baseline/lock`, { body }),
    onSuccess: (_, vars) => { setUnlockOpen(false); setUnlockReason(''); onChanged(); notify(vars.action === 'lock' ? '数据基线已锁定，实验进入干预期' : '已审计解锁数据基线'); },
    onError: (e: any) => notify(e.message, false),
  });

  const uploadEvidence = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.set('file', file);
      const res = await api<{ key: string }>(`/tech/experiment-logs/${exp.id}/evidence`, { form });
      setEvidenceKey(res.key);
      notify('凭证照片已上传留档');
    } catch (e: any) {
      notify(e.message || '上传失败', false);
    } finally {
      setUploading(false);
    }
  };

  const denom = (Number(openingCredits) || 0) + (Number(addedCredits) || 0);
  const previewRate = denom > 0 ? Math.round(((Number(consumedCredits) || 0) / denom) * 1000) / 10 : null;
  const previewAtt = (Number(scheduledAtt) || 0) > 0 ? Math.round(((Number(actualAtt) || 0) / (Number(scheduledAtt) || 0)) * 1000) / 10 : null;
  const baselineRows = snapshots.filter((s: any) => s.kind === 'BASELINE' && !s.voidedAt);
  const balance = summary.baselineBalance;

  return (
    <div className="col" style={{ gap: 18 }}>
      {overlapStudents.length > 0 && (
        <div className="callout callout-red" role="alert">
          <Icon n="alert" s={20} />
          <span>检测到 {overlapStudents.length} 名学生同时出现在 A 组和 B 组（跨班串组风险），请在下方名单中将重复项标记为「退出实验」或重新配对班级。</span>
        </div>
      )}

      {/* 分组卡片（支持多实验组 + 多对照组，直接展示海报素材缩略图） */}
      <div className="spread" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <span className="eyebrow">实验分组（{cohorts.length} 个组）</span>
        <button className="btn btn-w btn-sm" onClick={() => setAddGroupOpen(true)}>
          <Icon n="plus" s={15} />添加对照组 / 实验组
        </button>
      </div>
      <div className="did-grid">
        {cohorts.map((c: any) => {
          const isTreat = c.groupRole === 'TREATMENT';
          const gSummary = summary.groupsByCode?.[c.groupCode];
          const gMetric = gSummary?.baseline;
          const gCount = gSummary?.participantCount ?? 0;
          return (
            <section key={c.id} className="card col" style={{ padding: 16, gap: 12 }}>
              <div className="spread">
                <span className={`pill ${isTreat ? 'p-cinnabar' : 'p-sky'}`}>
                  {isTreat ? `实验组 ${c.groupCode}` : `对照组 ${c.groupCode}`}
                </span>
                <span className="note num">锁定 {gCount} 人</span>
              </div>
              <div className="row" style={{ gap: 12, alignItems: 'center' }}>
                {c.posterFileKey ? (
                  <a href={fileUrl(c.posterFileKey)} target="_blank" rel="noreferrer" className="poster-thumb-link" title="点击查看大图">
                    <img src={fileUrl(c.posterFileKey)} alt={`${c.groupCode}海报素材`} className="poster-thumb" />
                  </a>
                ) : (
                  <div className="poster-thumb poster-thumb-empty">{isTreat ? '未传海报' : '无海报'}</div>
                )}
                <div className="col" style={{ gap: 3, flex: 1, minWidth: 0 }}>
                  <b style={{ fontSize: 15.5 }}>{c.className}</b>
                  {c.classroomLabel && <span className="note" style={{ fontSize: 12.5 }}>{c.classroomLabel}</span>}
                  <span className="note num" style={{ fontSize: 12.5 }}>
                    基线消课率：<b>{pct(gMetric?.effectiveCreditRate)}</b> · 到课率：<b>{pct(gMetric?.attendanceRate)}</b>
                  </span>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      {/* 平衡性校验与锁定栏 */}
      <section className={`callout ${balance.balanced ? 'callout-jade' : 'callout-amber'}`}>
        <Icon n={balance.balanced ? 'check' : 'alert'} s={20} />
        <div className="col" style={{ flex: 1, gap: 3 }}>
          <b>基线平衡性自动检查 · {exp.baselineLockedAt ? `已于 ${timeAgo(exp.baselineLockedAt)} 锁定` : '待锁定'}</b>
          <span style={{ fontSize: 13.5 }}>{balance.note}</span>
        </div>
        {exp.baselineLockedAt ? (
          <button className="btn btn-w btn-sm" onClick={() => setUnlockOpen(true)}>审计解锁基线</button>
        ) : (
          <button className="btn btn-primary btn-sm" disabled={!balance.hasBothBaselines || lockMut.isPending} onClick={() => lockMut.mutate({ action: 'lock' })}>
            {lockMut.isPending ? '锁定中…' : '锁定基线并进入干预期'}
          </button>
        )}
      </section>

      {/* 步骤 1：参与学生名单快照 */}
      <section className="card col" style={{ padding: 20, gap: 14 }}>
        <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 className="sec">一、锁定参与实验学生名单（共 {participants.length} 人）</h2>
            <p className="note" style={{ fontSize: 13 }}>锁定分母后，后续插班/退班可标记状态，避免污染基线统计口径。</p>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-w btn-sm" disabled={importClasses.isPending} onClick={() => importClasses.mutate()}>
              {importClasses.isPending ? '导入中…' : '一键导入所选班级学生'}
            </button>
            <button className="btn btn-w btn-sm" onClick={() => { setPasteCohort(cohorts[0]?.id ?? ''); setPasteOpen(true); }}>
              + 手动/粘贴名单
            </button>
          </div>
        </div>
        {!participants.length ? (
          <p className="note">尚未锁定任何学生。可点上方按钮从系统班级一键导入，或粘贴线下花名册。</p>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>分组</th><th>学生</th><th>年龄</th><th>期初可用课时</th><th>名单状态</th><th /></tr></thead>
              <tbody>
                {participants.map((p: any) => (
                  <tr key={p.id}>
                    <td><span className={`pill ${p.groupCode === 'A' ? 'p-cinnabar' : 'p-sky'}`}>{p.groupCode} 组</span></td>
                    <td><b>{p.studentName}</b>{p.studentId ? <span className="note" style={{ marginLeft: 6, fontSize: 12 }}>系统关联</span> : <span className="note" style={{ marginLeft: 6, fontSize: 12 }}>线下名单</span>}</td>
                    <td className="num">{p.ageYears ?? '—'}</td>
                    <td className="num">{p.initialCredits}</td>
                    <td><span className={`pill ${p.status === 'LOCKED' ? 'p-bam' : 'p-gray'}`}>{p.status === 'LOCKED' ? '锁定参与' : p.status === 'DROPPED' ? '已退出' : '中途插班'}</span></td>
                    <td>
                      <select
                        className="input"
                        style={{ height: 32, width: 'auto', fontSize: 13, padding: '0 8px' }}
                        value={p.status}
                        aria-label={`修改${p.studentName}状态`}
                        onChange={(e) => patchParticipant.mutate({ pid: p.id, status: e.target.value })}
                      >
                        <option value="LOCKED">锁定参与</option>
                        <option value="DROPPED">已退出</option>
                        <option value="LATE_JOIN">中途插班</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 步骤 2：录入 A/B 组数据基线 */}
      <section className="card col" style={{ padding: 20, gap: 14 }}>
        <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 className="sec">二、录入 A / B 组数据基线</h2>
            <p className="note" style={{ fontSize: 13 }}>有效消课率 = 实际有效消耗课时 ÷（期初可用课时 + 期间新增可用课时）。支持从系统课包拉取，也支持直接录入历史台账。</p>
          </div>
          <button className="btn btn-w btn-sm" disabled={!cohortId || pullSystem.isPending || !!exp.baselineLockedAt} onClick={() => pullSystem.mutate()}>
            {pullSystem.isPending ? '拉取中…' : '从系统拉取 V2 课时/到课'}
          </button>
        </div>

        <div className="form-grid">
          <div className="field">
            <label>选择实验班级（自动带出分组）</label>
            <select className="input" value={cohortId} disabled={!!exp.baselineLockedAt} onChange={(e) => setCohortId(e.target.value)}>
              {cohorts.map((c: any) => <option key={c.id} value={c.id}>[{c.groupCode}组] {c.className}{c.classroomLabel ? ` · ${c.classroomLabel}` : ''}</option>)}
            </select>
          </div>
          <div className="field">
            <label>数据来源</label>
            <select className="input" value={dataSource} disabled={!!exp.baselineLockedAt} onChange={(e) => setDataSource(e.target.value as any)}>
              <option value="HISTORICAL_LEDGER">历史台账基线（门店旧表）</option>
              <option value="SYSTEM_PULL">系统自动核算拉取</option>
              <option value="MANUAL">实时观察人工核录</option>
            </select>
          </div>
          <div className="field"><label>基线周期起</label><input type="date" className="input" disabled={!!exp.baselineLockedAt} value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} /></div>
          <div className="field"><label>基线周期止</label><input type="date" className="input" disabled={!!exp.baselineLockedAt} value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} /></div>
          <div className="field"><label>期初可用课时</label><input type="number" min={0} step="0.5" className="input num" disabled={!!exp.baselineLockedAt} value={openingCredits} onChange={(e) => setOpeningCredits(e.target.value)} /></div>
          <div className="field"><label>基线期新增可用课时</label><input type="number" min={0} step="0.5" className="input num" disabled={!!exp.baselineLockedAt} value={addedCredits} onChange={(e) => setAddedCredits(e.target.value)} /></div>
          <div className="field"><label>实际有效消耗课时</label><input type="number" min={0} step="0.5" className="input num" disabled={!!exp.baselineLockedAt} value={consumedCredits} onChange={(e) => setConsumedCredits(e.target.value)} /></div>
          <div className="field"><label>应到课次（人次）</label><input type="number" min={0} className="input num" disabled={!!exp.baselineLockedAt} value={scheduledAtt} onChange={(e) => setScheduledAtt(e.target.value)} /></div>
          <div className="field"><label>实到课次（人次）</label><input type="number" min={0} className="input num" disabled={!!exp.baselineLockedAt} value={actualAtt} onChange={(e) => setActualAtt(e.target.value)} /></div>
          <div className="field"><label>人均上课间隔（天，选填）</label><input type="number" min={0} step="0.1" className="input num" disabled={!!exp.baselineLockedAt} value={avgGapDays} placeholder="如 7.2" onChange={(e) => setAvgGapDays(e.target.value)} /></div>
        </div>

        <div className="row" style={{ flexWrap: 'wrap', gap: 14, padding: '10px 14px', borderRadius: 12, background: 'var(--bg-subtle)' }}>
          <span className="note">实时预览：</span>
          <b>有效消课率 <span className="num" style={{ color: 'var(--brand-cinnabar)' }}>{previewRate == null ? '—' : `${previewRate}%`}</span></b>
          <b>到课率 <span className="num">{previewAtt == null ? '—' : `${previewAtt}%`}</span></b>
          <label className="btn btn-w btn-sm" style={{ marginLeft: 'auto' }}>
            <Icon n="upload" s={15} />{uploading ? '上传中…' : evidenceKey ? '已传凭证照片 ✓' : '上传台账/贴纸本照片'}
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={uploading || !!exp.baselineLockedAt} onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadEvidence(f); e.target.value = ''; }} />
          </label>
        </div>

        <div className="row" style={{ gap: 10 }}>
          <input className="input" style={{ flex: 1 }} disabled={!!exp.baselineLockedAt} placeholder="基线口径备注（如：取自 10 月门店纸质签到表）" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn btn-primary" disabled={!!exp.baselineLockedAt || !cohortId || saveBaseline.isPending} onClick={() => saveBaseline.mutate()}>
            {saveBaseline.isPending ? '保存中…' : '保存基线记录'}
          </button>
        </div>

        {baselineRows.length > 0 && (
          <div className="tbl-wrap" style={{ marginTop: 6 }}>
            <table className="tbl">
              <thead><tr><th>分组/班级</th><th>周期</th><th>期初+新增</th><th>实消</th><th>有效消课率</th><th>到课率</th><th>凭证</th></tr></thead>
              <tbody>
                {baselineRows.map((r: any) => {
                  const d = r.openingCredits + r.addedCredits;
                  return (
                    <tr key={r.id}>
                      <td><span className={`pill ${r.groupCode === 'A' ? 'p-cinnabar' : 'p-sky'}`}>{r.groupCode}组</span> {r.className}</td>
                      <td className="num" style={{ fontSize: 13 }}>{r.periodStart} ~ {r.periodEnd}</td>
                      <td className="num">{r.openingCredits} + {r.addedCredits}</td>
                      <td className="num">{r.consumedCredits}</td>
                      <td className="num"><b>{d > 0 ? `${Math.round((r.consumedCredits / d) * 1000) / 10}%` : '—'}</b></td>
                      <td className="num">{r.scheduledAttendances > 0 ? `${Math.round((r.actualAttendances / r.scheduledAttendances) * 1000) / 10}%` : '—'}</td>
                      <td>{r.evidenceFileKey ? <a className="link" href={fileUrl(r.evidenceFileKey)} target="_blank" rel="noreferrer">查看照片</a> : <span className="note">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {pasteOpen && (
        <Modal label="手动/粘贴锁定名单" onClose={() => setPasteOpen(false)}>
          <h2 className="sec">手动添加参与学生名单</h2>
          <p className="note" style={{ fontSize: 13 }}>每行一名学生，格式：姓名, 年龄(可选), 期初可用课时(可选)。例如：林小悦, 8, 20</p>
          <div className="field">
            <label>所属班级分组</label>
            <select className="input" value={pasteCohort} onChange={(e) => setPasteCohort(e.target.value)}>
              {cohorts.map((c: any) => <option key={c.id} value={c.id}>[{c.groupCode}组] {c.className}</option>)}
            </select>
          </div>
          <textarea className="input" style={{ height: 150, padding: 12 }} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder={'林小悦, 8, 20\n李想, 9, 16'} />
          <button className="btn btn-primary" disabled={!pasteText.trim() || addManual.isPending} onClick={() => addManual.mutate()}>
            {addManual.isPending ? '保存中…' : '导入并锁定'}
          </button>
        </Modal>
      )}

      {unlockOpen && (
        <Modal label="审计解锁数据基线" onClose={() => setUnlockOpen(false)}>
          <h2 className="sec">审计解锁数据基线</h2>
          <p className="note">解锁后会记入审计日志，修正完毕请及时重新锁定。</p>
          <input className="input" placeholder="填写解锁原因（至少 2 字）" value={unlockReason} onChange={(e) => setUnlockReason(e.target.value)} />
          <button className="btn btn-r" disabled={unlockReason.trim().length < 2 || lockMut.isPending} onClick={() => lockMut.mutate({ action: 'unlock', reason: unlockReason.trim() })}>确认解锁</button>
        </Modal>
      )}

      {addGroupOpen && (
        <AddCohortModal
          experimentId={exp.id}
          existingCohorts={cohorts}
          classes={classes}
          onClose={() => setAddGroupOpen(false)}
          onAdded={() => { setAddGroupOpen(false); onChanged(); notify('已新增实验分组'); }}
        />
      )}
    </div>
  );
}

/* ============================================================================
 * 2. 周期消课与课时录入（干预期数据）
 * ============================================================================ */
function CreditsTab({ detail, onChanged, notify }: { detail: any; onChanged: () => void; notify: (m: string, ok?: boolean) => void }) {
  const { experiment: exp, cohorts, snapshots } = detail;
  const [cohortId, setCohortId] = useState(cohorts[0]?.id ?? '');
  const [phase, setPhase] = useState<'INTERVENTION' | 'BASELINE'>('INTERVENTION');
  const [periodStart, setPeriodStart] = useState(daysAgoIso(7));
  const [periodEnd, setPeriodEnd] = useState(todayIso());
  const [openingCredits, setOpeningCredits] = useState('0');
  const [addedCredits, setAddedCredits] = useState('0');
  const [consumedCredits, setConsumedCredits] = useState('0');
  const [scheduledAtt, setScheduledAtt] = useState('0');
  const [actualAtt, setActualAtt] = useState('0');
  const [evidenceKey, setEvidenceKey] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState('');
  const [voidItem, setVoidItem] = useState<any>(null);
  const [voidReason, setVoidReason] = useState('');

  const pull = useMutation({
    mutationFn: () => api<any>(`/tech/experiment-logs/${exp.id}/system-metrics?cohortId=${encodeURIComponent(cohortId)}&periodStart=${encodeURIComponent(periodStart)}&periodEnd=${encodeURIComponent(periodEnd)}`),
    onSuccess: (r) => {
      setOpeningCredits(String(r.openingCredits));
      setAddedCredits(String(r.addedCredits));
      setConsumedCredits(String(r.consumedCredits));
      setScheduledAtt(String(r.scheduledAttendances));
      setActualAtt(String(r.actualAttendances));
      notify(`已拉取系统数据（${r.studentCount} 名学生）`);
    },
    onError: (e: any) => notify(e.message, false),
  });

  const save = useMutation({
    mutationFn: () => api(`/tech/experiment-logs/${exp.id}/snapshots`, {
      body: {
        kind: 'PERIOD_CREDIT', cohortId, phase, periodStart, periodEnd,
        openingCredits: Number(openingCredits) || 0,
        addedCredits: Number(addedCredits) || 0,
        consumedCredits: Number(consumedCredits) || 0,
        scheduledAttendances: Number(scheduledAtt) || 0,
        actualAttendances: Number(actualAtt) || 0,
        dataSource: 'MANUAL', evidenceFileKey: evidenceKey, note,
      },
    }),
    onSuccess: () => { setNote(''); setEvidenceKey(null); onChanged(); notify('周期消课记录已入库，DID 对比已实时更新'); },
    onError: (e: any) => notify(e.message, false),
  });

  const voidMut = useMutation({
    mutationFn: () => api(`/tech/experiment-logs/${exp.id}/snapshots/${voidItem.id}`, { method: 'DELETE', body: { reason: voidReason } }),
    onSuccess: () => { setVoidItem(null); setVoidReason(''); onChanged(); notify('记录已作废并留审计日志'); },
    onError: (e: any) => notify(e.message, false),
  });

  const uploadEvidence = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData(); form.set('file', file);
      const res = await api<{ key: string }>(`/tech/experiment-logs/${exp.id}/evidence`, { form });
      setEvidenceKey(res.key);
      notify('凭证照片已上传');
    } catch (e: any) { notify(e.message, false); } finally { setUploading(false); }
  };

  const rows = snapshots.filter((s: any) => s.kind === 'PERIOD_CREDIT' && !s.voidedAt);

  return (
    <div className="col" style={{ gap: 18 }}>
      <section className="card col" style={{ padding: 20, gap: 14 }}>
        <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 className="sec">录入干预期 / 周期消课快照</h2>
            <p className="note" style={{ fontSize: 13 }}>可每周录入一次（或按 4 周汇总录入），支持贴纸本/考勤表拍照上传留证。</p>
          </div>
          <button className="btn btn-w btn-sm" disabled={!cohortId || pull.isPending} onClick={() => pull.mutate()}>从系统拉取 V2 课时</button>
        </div>

        <div className="form-grid">
          <div className="field">
            <label>实验班级（自动归组）</label>
            <select className="input" value={cohortId} onChange={(e) => setCohortId(e.target.value)}>
              {cohorts.map((c: any) => <option key={c.id} value={c.id}>[{c.groupCode}组] {c.className}</option>)}
            </select>
          </div>
          <div className="field">
            <label>所属阶段</label>
            <select className="input" value={phase} onChange={(e) => setPhase(e.target.value as any)}>
              <option value="INTERVENTION">干预期（贴海报后）</option>
              <option value="BASELINE">基线期（贴海报前）</option>
            </select>
          </div>
          <div className="field"><label>周期起</label><input type="date" className="input" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} /></div>
          <div className="field"><label>周期止</label><input type="date" className="input" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} /></div>
          <div className="field"><label>期初可用课时</label><input type="number" min={0} step="0.5" className="input num" value={openingCredits} onChange={(e) => setOpeningCredits(e.target.value)} /></div>
          <div className="field"><label>新增可用课时</label><input type="number" min={0} step="0.5" className="input num" value={addedCredits} onChange={(e) => setAddedCredits(e.target.value)} /></div>
          <div className="field"><label>实际有效消耗课时</label><input type="number" min={0} step="0.5" className="input num" value={consumedCredits} onChange={(e) => setConsumedCredits(e.target.value)} /></div>
          <div className="field"><label>应到人次</label><input type="number" min={0} className="input num" value={scheduledAtt} onChange={(e) => setScheduledAtt(e.target.value)} /></div>
          <div className="field"><label>实到人次</label><input type="number" min={0} className="input num" value={actualAtt} onChange={(e) => setActualAtt(e.target.value)} /></div>
        </div>

        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <input className="input" style={{ flex: 1, minWidth: 200 }} placeholder="备注（如：第 2 周干预期，贴纸本拍照核对）" value={note} onChange={(e) => setNote(e.target.value)} />
          <label className="btn btn-w btn-sm">
            <Icon n="upload" s={15} />{uploading ? '上传中…' : evidenceKey ? '已传凭证 ✓' : '上传贴纸本/考勤照片'}
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={uploading} onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadEvidence(f); e.target.value = ''; }} />
          </label>
          <button className="btn btn-primary" disabled={!cohortId || save.isPending} onClick={() => save.mutate()}>保存周期记录</button>
        </div>
      </section>

      <section className="card col" style={{ padding: 20, gap: 12 }}>
        <h2 className="sec">已录入周期消课记录（{rows.length} 条）</h2>
        {!rows.length ? <p className="note">还没有周期消课记录。</p> : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>分组/班级</th><th>阶段</th><th>周期</th><th>消耗 / 可用</th><th>有效消课率</th><th>到课率</th><th>凭证</th><th /></tr></thead>
              <tbody>
                {rows.map((r: any) => {
                  const d = r.openingCredits + r.addedCredits;
                  return (
                    <tr key={r.id}>
                      <td><span className={`pill ${r.groupCode === 'A' ? 'p-cinnabar' : 'p-sky'}`}>{r.groupCode}组</span> {r.className}</td>
                      <td>{r.phase === 'INTERVENTION' ? '干预期' : '基线期'}</td>
                      <td className="num" style={{ fontSize: 13 }}>{r.periodStart} ~ {r.periodEnd}</td>
                      <td className="num">{r.consumedCredits} / {d}</td>
                      <td className="num"><b>{d > 0 ? `${Math.round((r.consumedCredits / d) * 1000) / 10}%` : '—'}</b></td>
                      <td className="num">{r.scheduledAttendances > 0 ? `${Math.round((r.actualAttendances / r.scheduledAttendances) * 1000) / 10}%` : '—'}</td>
                      <td>{r.evidenceFileKey ? <a className="link" href={fileUrl(r.evidenceFileKey)} target="_blank" rel="noreferrer">照片</a> : '—'}</td>
                      <td><button className="link" style={{ color: 'var(--brand-cinnabar)', fontSize: 13 }} onClick={() => setVoidItem(r)}>作废</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {voidItem && (
        <Modal label="作废记录" onClose={() => setVoidItem(null)}>
          <h2 className="sec">确认作废这条快照？</h2>
          <p className="note">作废采用软删除，不计入指标统计，但会保留审计记录。</p>
          <input className="input" placeholder="作废原因（至少 2 字）" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} />
          <button className="btn btn-r" disabled={voidReason.trim().length < 2 || voidMut.isPending} onClick={() => voidMut.mutate()}>确认作废</button>
        </Modal>
      )}
    </div>
  );
}

/* ============================================================================
 * 3. 线下兴趣与海报互动埋点（2 秒连续快录）
 * ============================================================================ */
function EventsTab({ detail, models, onChanged, notify }: { detail: any; models: any[]; onChanged: () => void; notify: (m: string, ok?: boolean) => void }) {
  const { experiment: exp, cohorts, participants, events } = detail;
  const [cohortId, setCohortId] = useState(cohorts[0]?.id ?? '');
  const [phase, setPhase] = useState<'BASELINE' | 'INTERVENTION'>(exp.status === 'BASELINE' ? 'BASELINE' : 'INTERVENTION');
  const [selectedStudents, setSelectedStudents] = useState<{ studentId?: string | null; studentName: string }[]>([]);
  const [customStudent, setCustomStudent] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [eventType, setEventType] = useState<string>('interest_express');
  const [source, setSource] = useState<string>('UNKNOWN');
  const [modelId, setModelId] = useState('');
  const [keyword, setKeyword] = useState('');
  const [note, setNote] = useState('');
  const [keepContext, setKeepContext] = useState(true);
  const [filterGroup, setFilterGroup] = useState('');
  const [voidItem, setVoidItem] = useState<any>(null);
  const [voidReason, setVoidReason] = useState('');

  const activeCohort = cohorts.find((c: any) => c.id === cohortId);
  const cohortStudents = useMemo(
    () => participants.filter((p: any) => p.status === 'LOCKED' && (p.cohortId === cohortId || (!p.cohortId && p.groupCode === activeCohort?.groupCode))),
    [participants, cohortId, activeCohort?.groupCode],
  );

  const toggleStudent = (s: { studentId?: string | null; studentName: string }) => {
    setSelectedStudents((prev) => prev.some((x) => x.studentName === s.studentName)
      ? prev.filter((x) => x.studentName !== s.studentName)
      : [...prev, s]);
  };

  const save = useMutation({
    mutationFn: () => {
      const students = [...selectedStudents];
      if (customStudent.trim()) students.push({ studentId: null, studentName: customStudent.trim() });
      return api(`/tech/experiment-logs/${exp.id}/events`, {
        body: {
          cohortId, phase, students,
          teacherName: teacherName.trim() || activeCohort?.teacherName || '',
          eventType, attributionSource: source,
          modelId: modelId || null,
          interestKeyword: keyword.trim(), note: note.trim(),
        },
      });
    },
    onSuccess: (r: any) => {
      setSelectedStudents([]); setCustomStudent(''); setKeyword(''); setNote('');
      if (!keepContext) { setSource('UNKNOWN'); setModelId(''); }
      onChanged();
      notify(`已记入 ${r.count} 条线下行为埋点`);
    },
    onError: (e: any) => notify(e.message, false),
  });

  const voidMut = useMutation({
    mutationFn: () => api(`/tech/experiment-logs/${exp.id}/events/${voidItem.id}`, { method: 'DELETE', body: { reason: voidReason } }),
    onSuccess: () => { setVoidItem(null); setVoidReason(''); onChanged(); notify('已软作废该行为埋点'); },
    onError: (e: any) => notify(e.message, false),
  });

  const visibleEvents = events.filter((e: any) => !e.voidedAt && (!filterGroup || e.groupCode === filterGroup));
  const readyCount = selectedStudents.length + (customStudent.trim() ? 1 : 0);

  return (
    <div className="col" style={{ gap: 18 }}>
      <section className="card col" style={{ padding: 20, gap: 14 }}>
        <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 className="sec">线下兴趣与海报互动快录</h2>
            <p className="note" style={{ fontSize: 13 }}>A、B 组执行统一记录标准；无法确定来源时保持默认「未知」，不默认归因于海报。</p>
          </div>
          <label className="row" style={{ gap: 6, fontSize: 13.5, cursor: 'pointer' }}>
            <input type="checkbox" checked={keepContext} onChange={(e) => setKeepContext(e.target.checked)} />
            连续快录（保存后保留班级、老师与标签）
          </label>
        </div>

        <div className="form-grid">
          <div className="field">
            <label>实验班级（自动带出分组防串组）</label>
            <select className="input" value={cohortId} onChange={(e) => { setCohortId(e.target.value); setSelectedStudents([]); }}>
              {cohorts.map((c: any) => <option key={c.id} value={c.id}>[{c.groupCode}组] {c.className}{c.classroomLabel ? ` · ${c.classroomLabel}` : ''}</option>)}
            </select>
          </div>
          <div className="field">
            <label>实验阶段</label>
            <select className="input" value={phase} onChange={(e) => setPhase(e.target.value as any)}>
              <option value="INTERVENTION">干预期</option>
              <option value="BASELINE">基线期</option>
            </select>
          </div>
          <div className="field">
            <label>任课/观察老师</label>
            <input className="input" placeholder={activeCohort?.teacherName || '输入老师姓名'} value={teacherName} onChange={(e) => setTeacherName(e.target.value)} />
          </div>
        </div>

        <div className="col" style={{ gap: 8 }}>
          <span className="lbl">选择学生（可多选，共锁定 {cohortStudents.length} 人）</span>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {cohortStudents.map((p: any) => {
              const on = selectedStudents.some((x) => x.studentName === p.studentName);
              return (
                <button key={p.id} type="button" className={`chip${on ? ' on' : ''}`} onClick={() => toggleStudent({ studentId: p.studentId, studentName: p.studentName })}>
                  {p.studentName}
                </button>
              );
            })}
            <input className="input" style={{ width: 170, height: 38, fontSize: 14 }} placeholder="+ 临时手输学生名" value={customStudent} onChange={(e) => setCustomStudent(e.target.value)} />
          </div>
        </div>

        <div className="col" style={{ gap: 8 }}>
          <span className="lbl">事件类型（对应预期行为路径）</span>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {EVENT_TYPE_OPTS.map((opt) => (
              <button key={opt.id} type="button" className={`chip${eventType === opt.id ? ' on' : ''}`} onClick={() => setEventType(opt.id)}>{opt.label}</button>
            ))}
          </div>
        </div>

        <div className="col" style={{ gap: 8 }}>
          <span className="lbl">兴趣来源归因（无明确依据请选「未知」）</span>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {SOURCE_OPTS.map((opt) => (
              <button key={opt.id} type="button" className={`chip${source === opt.id ? ' on' : ''}`} onClick={() => setSource(opt.id)}>{opt.label}</button>
            ))}
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <label>意向模型（选填）</label>
            <select className="input" value={modelId} onChange={(e) => setModelId(e.target.value)}>
              <option value="">不指定具体模型</option>
              {models.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
            </select>
          </div>
          <div className="field">
            <label>意向自由词（如：坦克、恐龙）</label>
            <input className="input" placeholder="记录模型库暂缺的造型诉求" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
          </div>
          <div className="field">
            <label>现场原话 / 备注</label>
            <input className="input" placeholder="如：问攒够多少分能换绿色坦克" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>

        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn btn-primary" disabled={!cohortId || readyCount === 0 || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? '保存中…' : `保存行为埋点${readyCount > 0 ? `（${readyCount} 人）` : ''}`}
          </button>
        </div>
      </section>

      <section className="card col" style={{ padding: 20, gap: 12 }}>
        <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
          <h2 className="sec">已录入线下行为埋点（{visibleEvents.length} 条）</h2>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button className={`chip${filterGroup === '' ? ' on' : ''}`} style={{ height: 32, fontSize: 13 }} onClick={() => setFilterGroup('')}>全部</button>
            {cohorts.map((c: any) => (
              <button key={c.id} className={`chip${filterGroup === c.groupCode ? ' on' : ''}`} style={{ height: 32, fontSize: 13 }} onClick={() => setFilterGroup(c.groupCode)}>
                {c.groupRole === 'TREATMENT' ? `实验组 ${c.groupCode}` : `对照组 ${c.groupCode}`}
              </button>
            ))}
          </div>
        </div>
        {!visibleEvents.length ? <p className="note">暂无行为埋点记录。</p> : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>时间</th><th>分组/班级</th><th>学生</th><th>事件</th><th>来源归因</th><th>意向/备注</th><th /></tr></thead>
              <tbody>
                {visibleEvents.map((e: any) => (
                  <tr key={e.id}>
                    <td className="num" style={{ fontSize: 12.5 }}>{timeAgo(e.occurredAt)}</td>
                    <td><span className={`pill ${e.groupCode === 'A' ? 'p-cinnabar' : 'p-sky'}`}>{e.groupCode}组</span> {e.className}</td>
                    <td><b>{e.studentName}</b></td>
                    <td>{EVENT_TYPE_OPTS.find((x) => x.id === e.eventType)?.label ?? e.eventType}</td>
                    <td><span className={`pill ${e.attributionSource === 'POSTER' ? 'p-amber' : 'p-gray'}`}>{SOURCE_OPTS.find((x) => x.id === e.attributionSource)?.label ?? e.attributionSource}</span></td>
                    <td style={{ fontSize: 13 }}>{[e.modelTitle, e.interestKeyword, e.note].filter(Boolean).join(' · ') || '—'}</td>
                    <td><button className="link" style={{ color: 'var(--brand-cinnabar)', fontSize: 13 }} onClick={() => setVoidItem(e)}>作废</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {voidItem && (
        <Modal label="作废埋点" onClose={() => setVoidItem(null)}>
          <h2 className="sec">确认作废这条行为埋点？</h2>
          <input className="input" placeholder="作废原因（至少 2 字）" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} />
          <button className="btn btn-r" disabled={voidReason.trim().length < 2 || voidMut.isPending} onClick={() => voidMut.mutate()}>确认作废</button>
        </Modal>
      )}
    </div>
  );
}

/* ============================================================================
 * 4. 护栏巡检 & DID 双重差分报告
 * ============================================================================ */
function ReportTab({ detail, onChanged, notify }: { detail: any; onChanged: () => void; notify: (m: string, ok?: boolean) => void }) {
  const { experiment: exp, cohorts, snapshots, summary } = detail;
  const [cohortId, setCohortId] = useState(cohorts[0]?.id ?? '');
  const [date, setDate] = useState(todayIso());
  const [posterIntact, setPosterIntact] = useState(true);
  const [noContamination, setNoContamination] = useState(true);
  const [extraMin, setExtraMin] = useState('2');
  const [workloadScore, setWorkloadScore] = useState('2');
  const [costYuan, setCostYuan] = useState('0');
  const [complaints, setComplaints] = useState('0');
  const [note, setNote] = useState('');

  const activeCohort = cohorts.find((c: any) => c.id === cohortId);
  const saveGuardrail = useMutation({
    mutationFn: () => api(`/tech/experiment-logs/${exp.id}/snapshots`, {
      body: {
        kind: 'GUARDRAIL', cohortId, phase: exp.status === 'BASELINE' ? 'BASELINE' : 'INTERVENTION',
        periodStart: date, periodEnd: date,
        posterIntact: activeCohort?.groupRole === 'TREATMENT' ? posterIntact : null,
        noContamination: activeCohort?.groupRole === 'CONTROL' ? noContamination : null,
        teacherExtraMinutes: extraMin ? Number(extraMin) : null,
        workloadScore: workloadScore ? Number(workloadScore) : null,
        rewardCostYuan: costYuan ? Number(costYuan) : 0,
        complaintCount: Number(complaints) || 0,
        dataSource: 'MANUAL', note,
      },
    }),
    onSuccess: () => { setNote(''); onChanged(); notify('护栏巡检记录已保存'); },
    onError: (e: any) => notify(e.message, false),
  });

  const guardrailRows = snapshots.filter((s: any) => s.kind === 'GUARDRAIL' && !s.voidedAt);
  const { groups, did, guardrails } = summary;

  return (
    <div className="col" style={{ gap: 18 }}>
      {/* DID 双重差分总览 */}
      <section className="card col" style={{ padding: 22, gap: 16 }}>
        <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <span className="eyebrow">双重差分（DID）描述性评估</span>
            <h2 className="sec" style={{ marginTop: 4 }}>海报关联净变化 = A 组消课率变化 − B 组消课率变化</h2>
          </div>
          {did.meetsThreshold != null && (
            <span className={`pill ${did.meetsThreshold ? 'p-bam' : 'p-amber'}`} style={{ fontSize: 14, height: 34 }}>
              {did.meetsThreshold ? '达到 +5pp 初步门槛' : '暂未达 +5pp 门槛'}
            </span>
          )}
        </div>

        <div className="did-grid">
          <div className="did-card">
            <span className="lbl">A 组（海报）有效消课率</span>
            <b className="num big-stat">{pct(groups.A.baseline.effectiveCreditRate)} → {pct(groups.A.intervention.effectiveCreditRate)}</b>
            <span className="note num">变化：{pp(groups.A.creditDeltaPp)} · 兴趣 {groups.A.events.total} 次（{groups.A.events.uniqueStudents} 人）</span>
          </div>
          <div className="did-card">
            <span className="lbl">B 组（对照）有效消课率</span>
            <b className="num big-stat">{pct(groups.B.baseline.effectiveCreditRate)} → {pct(groups.B.intervention.effectiveCreditRate)}</b>
            <span className="note num">变化：{pp(groups.B.creditDeltaPp)} · 兴趣 {groups.B.events.total} 次（{groups.B.events.uniqueStudents} 人）</span>
          </div>
          <div className="did-card highlight">
            <span className="lbl">海报关联净变化（DID）</span>
            <b className="num big-stat" style={{ color: did.meetsThreshold ? 'var(--tone-jade)' : 'var(--brand-cinnabar)' }}>
              {pp(did.creditRateNetPp)}
            </b>
            <span className="note num">到课率 DID：{pp(did.attendanceNetPp)}</span>
          </div>
        </div>

        <p className="note" style={{ fontSize: 13.5, lineHeight: 1.6 }}>{did.note}</p>

        {/* 护栏 KPI 摘要 */}
        <div className="kpi-mini-row" style={{ paddingTop: 8, borderTop: '1px solid var(--border-hairline)' }}>
          <div><span className="lbl">巡检次数 / 合规率</span><b className="num">{guardrails.checkCount} 次 · {guardrails.complianceRate == null ? '—' : `${guardrails.complianceRate}%`}</b></div>
          <div><span className="lbl">教师平均额外耗时</span><b className="num">{guardrails.avgExtraMinutes == null ? '—' : `${guardrails.avgExtraMinutes} 分钟/节`}</b></div>
          <div><span className="lbl">累计奖励耗材成本</span><b className="num">¥{(guardrails.totalRewardCostCents / 100).toFixed(2)}</b></div>
          <div><span className="lbl">累计投诉/负面反馈</span><b className="num" style={{ color: guardrails.totalComplaints > 0 ? 'var(--brand-cinnabar)' : undefined }}>{guardrails.totalComplaints} 起</b></div>
        </div>
      </section>

      {/* 护栏巡检录入表单 */}
      <section className="card col" style={{ padding: 20, gap: 14 }}>
        <h2 className="sec">录入护栏与执行巡检</h2>
        <div className="form-grid">
          <div className="field">
            <label>巡检班级</label>
            <select className="input" value={cohortId} onChange={(e) => setCohortId(e.target.value)}>
              {cohorts.map((c: any) => <option key={c.id} value={c.id}>[{c.groupCode}组] {c.className}</option>)}
            </select>
          </div>
          <div className="field"><label>巡检日期</label><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          {activeCohort?.groupRole === 'TREATMENT' ? (
            <div className="field">
              <label>实验组海报张贴完好可见</label>
              <select className="input" value={posterIntact ? '1' : '0'} onChange={(e) => setPosterIntact(e.target.value === '1')}>
                <option value="1">是 · 正常展示</option>
                <option value="0">否 · 脱落/被遮挡</option>
              </select>
            </div>
          ) : (
            <div className="field">
              <label>对照组确认无海报串组污染</label>
              <select className="input" value={noContamination ? '1' : '0'} onChange={(e) => setNoContamination(e.target.value === '1')}>
                <option value="1">是 · 无污染</option>
                <option value="0">否 · 发现污染风险</option>
              </select>
            </div>
          )}
          <div className="field"><label>教师额外耗时（分钟）</label><input type="number" min={0} step="0.5" className="input num" value={extraMin} onChange={(e) => setExtraMin(e.target.value)} /></div>
          <div className="field"><label>主观负担感（1轻松 – 5沉重）</label><input type="number" min={1} max={5} className="input num" value={workloadScore} onChange={(e) => setWorkloadScore(e.target.value)} /></div>
          <div className="field"><label>本期奖品耗材成本（元）</label><input type="number" min={0} step="0.5" className="input num" value={costYuan} onChange={(e) => setCostYuan(e.target.value)} /></div>
          <div className="field"><label>投诉/异常次数</label><input type="number" min={0} className="input num" value={complaints} onChange={(e) => setComplaints(e.target.value)} /></div>
        </div>
        <div className="row" style={{ gap: 10 }}>
          <input className="input" style={{ flex: 1 }} placeholder="巡检备注（如：A 教室海报高度适中，家长接孩子时主动询问）" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn btn-primary" disabled={!cohortId || saveGuardrail.isPending} onClick={() => saveGuardrail.mutate()}>保存巡检</button>
        </div>

        {guardrailRows.length > 0 && (
          <div className="tbl-wrap" style={{ marginTop: 6 }}>
            <table className="tbl">
              <thead><tr><th>日期</th><th>分组/班级</th><th>合规核查</th><th>教师耗时</th><th>成本</th><th>投诉</th><th>备注</th></tr></thead>
              <tbody>
                {guardrailRows.map((g: any) => (
                  <tr key={g.id}>
                    <td className="num">{g.periodStart}</td>
                    <td><span className={`pill ${g.groupCode === 'A' ? 'p-cinnabar' : 'p-sky'}`}>{g.groupCode}组</span> {g.className}</td>
                    <td>{g.groupCode === 'A' ? (g.posterIntact ? '海报完好' : '海报异常') : (g.noContamination ? '无污染' : '有串组风险')}</td>
                    <td className="num">{g.teacherExtraMinutes == null ? '—' : `${g.teacherExtraMinutes} 分`}</td>
                    <td className="num">{g.rewardCostCents == null ? '—' : `¥${(g.rewardCostCents / 100).toFixed(2)}`}</td>
                    <td className="num">{g.complaintCount}</td>
                    <td style={{ fontSize: 13 }}>{g.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/* ============================================================================
 * 可复用海报素材选择器（直接从 TECH 海报素材库点选，也支持临时上传并自动入库）
 * ============================================================================ */
function PosterPickerField({
  value,
  posters,
  subtle = false,
  uploading,
  onChange,
  onUpload,
}: {
  value: string | null;
  posters: PosterAsset[];
  subtle?: boolean;
  uploading: boolean;
  onChange: (fileKey: string | null) => void;
  onUpload: (file: File) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = posters.find((p) => p.fileKey === value);

  return (
    <div className="col" style={{ gap: 8, width: open ? '100%' : 'auto' }}>
      {value ? (
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <img src={fileUrl(value)} alt={selected?.title ?? '海报预览'} className="poster-thumb-sm" />
          <div className="col" style={{ gap: 2 }}>
            {selected && <span style={{ fontSize: 12.5, fontWeight: 600, maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selected.title}</span>}
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="link" style={{ fontSize: 12 }} onClick={() => setOpen((v) => !v)}>
                {open ? '收起素材' : '更换海报'}
              </button>
              <button type="button" className="link" style={{ fontSize: 12, color: 'var(--ink-muted)' }} onClick={() => { onChange(null); setOpen(false); }}>
                移除
              </button>
            </div>
          </div>
        </div>
      ) : (
        <button type="button" className={`poster-upload-btn${subtle ? ' subtle' : ''}`} onClick={() => setOpen((v) => !v)}>
          <Icon n="cube" s={15} />
          <span>{uploading ? '上传中…' : subtle ? '无海报（可选素材）' : posters.length ? '选择海报素材' : '选择 / 上传海报'}</span>
        </button>
      )}

      {open && (
        <div className="poster-picker-panel">
          <div className="spread" style={{ gap: 8 }}>
            <span className="note" style={{ fontSize: 12, fontWeight: 600 }}>
              {posters.length ? `从素材库选择（${posters.length} 张）` : '素材库暂无海报'}
            </span>
            <div className="row" style={{ gap: 10 }}>
              <label className="link" style={{ fontSize: 12, cursor: 'pointer' }}>
                {uploading ? '上传中…' : '+ 临时上传'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  disabled={uploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      onUpload(f);
                      setOpen(false);
                    }
                    e.target.value = '';
                  }}
                />
              </label>
              <Link to="/tech/posters" className="link" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                管理素材库
              </Link>
            </div>
          </div>

          {posters.length > 0 ? (
            <div className="poster-picker-grid">
              {posters.map((p) => {
                const active = p.fileKey === value;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`poster-pick-tile${active ? ' on' : ''}`}
                    onClick={() => { onChange(p.fileKey); setOpen(false); }}
                  >
                    <img src={fileUrl(p.fileKey)} alt={p.title} loading="lazy" />
                    <span>{p.title}</span>
                    {active && <i className="poster-pick-check">✓</i>}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="note" style={{ fontSize: 12 }}>可点击右上角「+ 临时上传」（会自动存入素材库），或先前往「海报素材库」批量上传。</p>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 极简新建海报实验弹窗（支持直接点选素材库海报 + 手动增加对照组/实验组）
 * ============================================================================ */
interface DraftGroup {
  uid: string;
  role: 'TREATMENT' | 'CONTROL';
  code: string;
  classId: string;
  customClassName: string;
  posterFileKey: string | null;
  uploading: boolean;
}

function nextCode(list: { role: 'TREATMENT' | 'CONTROL'; code: string }[], role: 'TREATMENT' | 'CONTROL') {
  const prefix = role === 'TREATMENT' ? 'A' : 'B';
  const count = list.filter((g) => g.role === role).length;
  return count === 0 ? prefix : `${prefix}${count + 1}`;
}

function CreateExperimentModal({ classes, onClose, onCreated }: { classes: any[]; onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const postersQ = useQuery({
    queryKey: ['poster-assets'],
    queryFn: () => api<{ items: PosterAsset[] }>('/tech/experiment-logs/posters'),
  });
  const posters = postersQ.data?.items ?? [];

  const [name, setName] = useState('积分兑换海报实验');
  const [groups, setGroups] = useState<DraftGroup[]>(() => [
    { uid: 'g1', role: 'TREATMENT', code: 'A', classId: classes[0]?.id ?? '', customClassName: '', posterFileKey: null, uploading: false },
    { uid: 'g2', role: 'CONTROL', code: 'B', classId: classes[1]?.id ?? '', customClassName: '', posterFileKey: null, uploading: false },
  ]);
  const [err, setErr] = useState('');

  const updateGroup = (uid: string, patch: Partial<DraftGroup>) => {
    setGroups((prev) => prev.map((g) => (g.uid === uid ? { ...g, ...patch } : g)));
  };

  const addGroup = (role: 'TREATMENT' | 'CONTROL') => {
    setGroups((prev) => [
      ...prev,
      { uid: `g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role, code: nextCode(prev, role), classId: '', customClassName: '', posterFileKey: null, uploading: false },
    ]);
  };

  const removeGroup = (uid: string) => {
    setGroups((prev) => prev.filter((g) => g.uid !== uid));
  };

  const uploadPoster = async (uid: string, file: File) => {
    updateGroup(uid, { uploading: true });
    setErr('');
    try {
      const form = new FormData();
      form.set('file', file);
      const res = await api<{ key: string }>('/tech/experiment-logs/poster-asset', { form });
      updateGroup(uid, { posterFileKey: res.key, uploading: false });
      void qc.invalidateQueries({ queryKey: ['poster-assets'] });
    } catch (e: any) {
      updateGroup(uid, { uploading: false });
      setErr(e.message || '海报上传失败');
    }
  };

  const create = useMutation({
    mutationFn: () => {
      const cohorts = groups.map((g) => {
        const cls = classes.find((c) => c.id === g.classId);
        const className = g.customClassName.trim() || cls?.name || '';
        if (!className) throw new Error(`请为「${g.role === 'TREATMENT' ? '实验组' : '对照组'} ${g.code}」选择或填写班级`);
        return {
          classId: cls?.id ?? null,
          className,
          classroomLabel: '',
          ageBand: '',
          groupCode: g.code,
          groupRole: g.role,
          posterFileKey: g.posterFileKey,
          teacherName: cls?.teachers ?? '',
        };
      });
      return api<{ id: string }>('/tech/experiment-logs', {
        body: {
          name: name.trim(),
          baselineMode: 'HISTORICAL',
          baselineStart: daysAgoIso(28),
          baselineEnd: todayIso(),
          interventionStart: todayIso(),
          interventionEnd: new Date(Date.now() + 28 * 86400_000).toISOString().slice(0, 10),
          cohorts,
        },
      });
    },
    onSuccess: (r) => onCreated(r.id),
    onError: (e: any) => setErr(e.message || '创建失败'),
  });

  const treatCount = groups.filter((g) => g.role === 'TREATMENT').length;
  const ctrlCount = groups.filter((g) => g.role === 'CONTROL').length;
  const anyUploading = groups.some((g) => g.uploading);

  return (
    <Modal label="新建海报实验" onClose={onClose}>
      <div className="col" style={{ gap: 16 }}>
        <div className="spread" style={{ alignItems: 'flex-start', gap: 10 }}>
          <div className="col" style={{ gap: 4 }}>
            <h2 className="sec" style={{ fontSize: 19 }}>新建海报实验</h2>
            <p className="note" style={{ fontSize: 13 }}>选定实验组与对照组班级，直接从素材库点选海报即可开始。</p>
          </div>
          <Link to="/tech/posters" className="btn btn-w btn-sm" style={{ flexShrink: 0 }} onClick={onClose}>
            海报素材库
          </Link>
        </div>

        <div className="field">
          <label htmlFor="exp-name-input">实验名称</label>
          <input id="exp-name-input" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="如：春季积分兑换海报实验" />
        </div>

        <div className="col" style={{ gap: 10, maxHeight: 420, overflowY: 'auto', paddingRight: 2 }}>
          {groups.map((g) => {
            const isTreat = g.role === 'TREATMENT';
            const canDelete = isTreat ? treatCount > 1 : ctrlCount > 1;
            return (
              <div key={g.uid} className="cohort-draft-card">
                <div className="spread">
                  <span className={`pill ${isTreat ? 'p-cinnabar' : 'p-sky'}`}>
                    {isTreat ? `实验组 ${g.code}` : `对照组 ${g.code}`}
                  </span>
                  {canDelete && (
                    <button type="button" className="link" style={{ fontSize: 12.5, color: 'var(--ink-muted)' }} onClick={() => removeGroup(g.uid)}>
                      移除
                    </button>
                  )}
                </div>

                <div className="row" style={{ gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <div className="col" style={{ flex: 1, minWidth: 160, gap: 6 }}>
                    {classes.length > 0 && (
                      <select
                        className="input"
                        style={{ height: 38, fontSize: 13.5 }}
                        value={g.classId}
                        onChange={(e) => updateGroup(g.uid, { classId: e.target.value, ...(e.target.value ? { customClassName: '' } : {}) })}
                      >
                        <option value="">手动输入班级名…</option>
                        {classes.map((c) => <option key={c.id} value={c.id}>{c.name}（{c.students}人）</option>)}
                      </select>
                    )}
                    {(!classes.length || !g.classId) && (
                      <input
                        className="input"
                        style={{ height: 38, fontSize: 13.5 }}
                        placeholder="输入班级名称，如：周六二班"
                        value={g.customClassName}
                        onChange={(e) => updateGroup(g.uid, { customClassName: e.target.value })}
                      />
                    )}
                  </div>

                  {/* 直接从海报素材库选择（也支持临时上传） */}
                  <PosterPickerField
                    value={g.posterFileKey}
                    posters={posters}
                    subtle={!isTreat}
                    uploading={g.uploading}
                    onChange={(k) => updateGroup(g.uid, { posterFileKey: k })}
                    onUpload={(f) => void uploadPoster(g.uid, f)}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn btn-w btn-sm" style={{ flex: 1, borderStyle: 'dashed' }} onClick={() => addGroup('CONTROL')}>
            <Icon n="plus" s={15} />添加对照组
          </button>
          <button type="button" className="btn btn-w btn-sm" style={{ flex: 1, borderStyle: 'dashed' }} onClick={() => addGroup('TREATMENT')}>
            <Icon n="plus" s={15} />添加实验组
          </button>
        </div>

        {err && <p className="err" style={{ fontSize: 13 }}>{err}</p>}
        <button className="btn btn-primary" disabled={!name.trim() || anyUploading || create.isPending} onClick={() => { setErr(''); create.mutate(); }}>
          {create.isPending ? '创建中…' : '创建实验'}
        </button>
      </div>
    </Modal>
  );
}

/* ============================================================================
 * 基线页内随时新增对照组 / 实验组弹窗
 * ============================================================================ */
function AddCohortModal({ experimentId, existingCohorts, classes, onClose, onAdded }: { experimentId: string; existingCohorts: any[]; classes: any[]; onClose: () => void; onAdded: () => void }) {
  const qc = useQueryClient();
  const postersQ = useQuery({
    queryKey: ['poster-assets'],
    queryFn: () => api<{ items: PosterAsset[] }>('/tech/experiment-logs/posters'),
  });
  const posters = postersQ.data?.items ?? [];

  const [role, setRole] = useState<'CONTROL' | 'TREATMENT'>('CONTROL');
  const [classId, setClassId] = useState('');
  const [customClassName, setCustomClassName] = useState('');
  const [posterFileKey, setPosterFileKey] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState('');

  const code = nextCode(existingCohorts.map((c) => ({ role: c.groupRole, code: c.groupCode })), role);

  const uploadPoster = async (file: File) => {
    setUploading(true); setErr('');
    try {
      const form = new FormData(); form.set('file', file);
      const res = await api<{ key: string }>('/tech/experiment-logs/poster-asset', { form });
      setPosterFileKey(res.key);
      void qc.invalidateQueries({ queryKey: ['poster-assets'] });
    } catch (e: any) { setErr(e.message || '上传失败'); } finally { setUploading(false); }
  };

  const add = useMutation({
    mutationFn: () => {
      const cls = classes.find((c) => c.id === classId);
      const className = customClassName.trim() || cls?.name || '';
      if (!className) throw new Error('请选择或填写班级名称');
      return api(`/tech/experiment-logs/${experimentId}/cohorts`, {
        body: { classId: cls?.id ?? null, className, groupCode: code, groupRole: role, posterFileKey, teacherName: cls?.teachers ?? '' },
      });
    },
    onSuccess: onAdded,
    onError: (e: any) => setErr(e.message || '添加失败'),
  });

  return (
    <Modal label="添加对照组 / 实验组" onClose={onClose}>
      <div className="col" style={{ gap: 14 }}>
        <h2 className="sec">添加实验分组（{role === 'TREATMENT' ? `实验组 ${code}` : `对照组 ${code}`}）</h2>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className={`chip${role === 'CONTROL' ? ' on' : ''}`} onClick={() => setRole('CONTROL')}>对照组（无海报）</button>
          <button type="button" className={`chip${role === 'TREATMENT' ? ' on' : ''}`} onClick={() => setRole('TREATMENT')}>实验组（贴海报）</button>
        </div>
        {classes.length > 0 && (
          <select className="input" value={classId} onChange={(e) => { setClassId(e.target.value); if (e.target.value) setCustomClassName(''); }}>
            <option value="">手动输入班级名…</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}（{c.students}人）</option>)}
          </select>
        )}
        {(!classes.length || !classId) && (
          <input className="input" placeholder="输入班级名称" value={customClassName} onChange={(e) => setCustomClassName(e.target.value)} />
        )}
        <PosterPickerField
          value={posterFileKey}
          posters={posters}
          subtle={role === 'CONTROL'}
          uploading={uploading}
          onChange={setPosterFileKey}
          onUpload={(f) => void uploadPoster(f)}
        />
        {err && <p className="err">{err}</p>}
        <button className="btn btn-primary" disabled={uploading || add.isPending} onClick={() => { setErr(''); add.mutate(); }}>
          {add.isPending ? '添加中…' : '确认添加'}
        </button>
      </div>
    </Modal>
  );
}
