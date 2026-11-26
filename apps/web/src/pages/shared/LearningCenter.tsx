import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ADMIN_GUIDE, TEACHER_GUIDE, OnboardingStep } from '@taiyue/shared';
import { api } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { Loading, Topbar } from '../../components/ui';

type Progress = { steps: { stepId: string; status: 'COMPLETED' | 'REVIEWED' | 'SKIPPED' }[] };
const labels = { COMPLETED: '已验证', REVIEWED: '已阅读', SKIPPED: '已跳过' } as const;

export function LearningCenter() {
  const me = useMe(), teacher = me.role === 'TEACHER';
  const navigate = useNavigate();
  const steps = (teacher ? TEACHER_GUIDE : ADMIN_GUIDE) as OnboardingStep[];
  const chapters = useMemo(() => [...new Set(steps.map((step) => step.chapter))], [steps]);
  const client = useQueryClient();
  const queryKey = ['onboarding', me.id];
  const progress = useQuery({ queryKey, queryFn: () => api<Progress>('/onboarding/progress') });
  const review = useMutation({
    mutationFn: (stepId: string) => api(`/onboarding/steps/${encodeURIComponent(stepId)}`, { body: { action: 'review' } }),
    onSuccess: () => client.invalidateQueries({ queryKey }),
  });
  const done = new Map((progress.data?.steps ?? []).map((row) => [row.stepId, row.status]));
  const actions = steps.filter((step) => step.kind === 'action');
  const complete = actions.filter((step) => done.get(step.id) === 'COMPLETED').length;
  const reviewed = steps.filter((step) => step.kind === 'read' && done.get(step.id) === 'REVIEWED').length;
  const openGuide = (stepId?: string) => window.dispatchEvent(new CustomEvent('taiyue:guide-open', { detail: { stepId } }));
  const body = <>
    <header className="spread" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
      <div className="col" style={{ gap: 5 }}><h1 style={{ fontSize: 30, fontWeight: 900 }}>学习中心</h1><p className="note">按需要分段学习。实际操作只会在对应业务记录成功后标记为已验证。</p></div>
      <button type="button" className="btn btn-b btn-sm" onClick={() => openGuide()}>打开交互引导</button>
    </header>

    {progress.isLoading ? <Loading /> : progress.isError ? <p className="err" role="alert">学习进度暂时无法读取，请稍后重试。</p> : <>
      <section className="card row" aria-label="学习进度" style={{ padding: 16, gap: 18, flexWrap: 'wrap' }}>
        <div className="col" style={{ gap: 4, minWidth: 180, flex: 1 }}><b>实际操作 · {complete}/{actions.length}</b><div className="bar" role="progressbar" aria-label="实际操作验证进度" aria-valuemin={0} aria-valuemax={actions.length} aria-valuenow={complete}><i style={{ width: `${actions.length ? complete / actions.length * 100 : 0}%` }} /></div><span className="note">只计入已匹配到真实记录的操作</span></div>
        <div className="col" style={{ gap: 4, minWidth: 160 }}><b>帮助内容 · {reviewed}/{steps.filter((step) => step.kind === 'read').length}</b><span className="note">阅读进度与操作进度分开记录</span></div>
      </section>

      {review.isError && <p className="err" role="alert">阅读进度没有保存，请重试。</p>}
      {chapters.map((chapter) => {
        const items = steps.filter((step) => step.chapter === chapter);
        const chapterDone = items.filter((step) => done.has(step.id)).length;
        return <section key={chapter} className="card col" aria-label={`${chapter}章节`} style={{ padding: 16, gap: 12 }}>
          <div className="spread" style={{ alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}><h2 className="sec">{chapter}</h2><span className="note">{chapterDone}/{items.length} 项有记录</span></div>
          {items.map((step, index) => {
            const status = done.get(step.id);
            return <article key={step.id} className="col" style={{ padding: index ? '14px 0 2px' : '2px 0', gap: 8, borderTop: index ? '1px solid #E6E3DE' : undefined }}>
              <div className="spread" style={{ alignItems: 'flex-start', gap: 10 }}><div className="col" style={{ gap: 4, minWidth: 0 }}><h3 style={{ margin: 0, fontSize: 16, lineHeight: 1.4 }}>{index + 1}. {step.title}</h3><p className="note" style={{ margin: 0 }}>{step.detail}</p></div><span className={`pill ${status === 'COMPLETED' || status === 'REVIEWED' ? 'p-bam' : status === 'SKIPPED' ? 'p-gray' : 'p-amber'}`}>{status ? labels[status] : step.kind === 'action' ? '待实际操作' : '待阅读'}</span></div>
              <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                <button type="button" className="btn btn-w btn-sm" aria-label={`在引导中学习：${step.title}`} onClick={() => openGuide(step.id)}>在引导中学习</button>
                <Link className="btn btn-b btn-sm" aria-label={`${step.kind === 'action' ? '去操作' : '打开相关页面'}：${step.title}`} to={step.path}>{step.kind === 'action' ? '去操作' : '打开相关页面'}</Link>
                {step.kind === 'read' && status !== 'REVIEWED' && <button type="button" className="link" aria-label={`标记已阅读：${step.title}`} disabled={review.isPending} onClick={() => review.mutate(step.id)}>{review.isPending ? '保存中…' : '标记已阅读'}</button>}
              </div>
            </article>;
          })}
        </section>;
      })}
    </>}
  </>;

  return teacher
    ? <div className="ty phone"><Topbar title="学习中心" onBack={() => navigate('/t')} /><main className="page" style={{ gap: 16 }} data-tour="teacher-help-center">{body}</main></div>
    : <main className="col" style={{ gap: 16 }} data-tour="admin-help-center">{body}</main>;
}
