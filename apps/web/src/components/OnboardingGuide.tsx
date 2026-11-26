import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Me } from '../lib/auth';
import { ADMIN_GUIDE, ONBOARDING_VERSION, TEACHER_GUIDE, OnboardingStep } from '@taiyue/shared';


export function OnboardingGuide({ me }: { me: Me }) {
  const steps = (me.role === 'TEACHER' ? TEACHER_GUIDE : ADMIN_GUIDE) as OnboardingStep[];
  const chapters = [...new Set(steps.map((step) => step.chapter))];
  const location = useLocation(), client = useQueryClient(), panel = useRef<HTMLElement>(null), launcherButton = useRef<HTMLButtonElement>(null), opener = useRef<HTMLButtonElement>(null), bubble = useRef<HTMLElement>(null), waiting = useRef<HTMLElement>(null);
  const manualStepSelection = useRef(false), manualGuideChapter = useRef(false);
  const [open, setOpen] = useState(false), [chapter, setChapter] = useState(chapters[0]);
  const [activeStepId, setActiveStepId] = useState('');
  const [browseGuide, setBrowseGuide] = useState(false);
  const [spotlight, setSpotlight] = useState<{ top: number; left: number; width: number; height: number; bubbleTop: number; bubbleLeft: number } | null>(null);
  const [targetPending, setTargetPending] = useState(false);
  const [targetWaitExpired, setTargetWaitExpired] = useState(false);
  const pageInteractionEnabled = useRef(false);
  useEffect(() => { setChapter(chapters[0]); }, [me.role]);
  useEffect(() => {
    const onOpen = (event: Event) => {
      const stepId = (event as CustomEvent<{ stepId?: string }>).detail?.stepId;
      const selected = steps.find((step) => step.id === stepId);
      manualGuideChapter.current = !!selected;
      if (selected) { manualStepSelection.current = true; setActiveStepId(selected.id); setChapter(selected.chapter); }
      opener.current = launcherButton.current;
      setPaused(false);
      setBrowseGuide(true);
      setOpen(true);
    };
    window.addEventListener('taiyue:guide-open', onOpen);
    return () => window.removeEventListener('taiyue:guide-open', onOpen);
  }, [me.role]);
  const pauseKey = `taiyue.guide.paused.v${ONBOARDING_VERSION}.${me.id}`;
  const [paused, setPaused] = useState(() => { try { return localStorage.getItem(pauseKey) === '1'; } catch { return false; } });
  const progress = useQuery({ queryKey: ['onboarding', me.id], queryFn: () => api<{ steps: { stepId: string; status: string }[] }>('/onboarding/progress') });
  const update = useMutation({ mutationFn: ({ id, action }: { id: string; action: 'verify' | 'review' | 'skip' | 'restart' }) => api<any>(`/onboarding/steps/${id}`, { body: { action } }), onSuccess: () => client.invalidateQueries({ queryKey: ['onboarding', me.id] }) });
  const done = new Map((progress.data?.steps ?? []).map((row) => [row.stepId, row.status]));
  const completedCount = steps.filter((step) => step.kind === 'action' && done.get(step.id) === 'COMPLETED').length;
  const reviewedCount = steps.filter((step) => step.kind === 'read' && done.get(step.id) === 'REVIEWED').length;
  const currentSteps = steps.filter((step) => step.chapter === chapter);
  const next = steps.find((step) => !done.has(step.id));
  const activeStep = steps.find((step) => step.id === activeStepId) ?? next ?? steps[0];
  const activeIndex = steps.findIndex((step) => step.id === activeStep?.id);
  pageInteractionEnabled.current = !!spotlight || targetPending;
  const launcher = { ...launcherStyle, bottom: me.role === 'TEACHER' ? 'calc(82px + env(safe-area-inset-bottom))' : '18px' };
  useEffect(() => {
    if (!open || !progress.data) return;
    if (manualGuideChapter.current) { manualGuideChapter.current = false; return; }
    if (next) setChapter(next.chapter);
  }, [open, progress.data, next?.id]);
  useEffect(() => {
    if (!open) return;
    const selected = steps.find((step) => step.id === activeStepId);
    if (!selected || (done.has(selected.id) && !manualStepSelection.current)) setActiveStepId(next?.id ?? steps[0]?.id ?? '');
    manualStepSelection.current = false;
  }, [open, activeStepId, progress.data, next?.id, me.role]);
  useEffect(() => {
    const step = activeStep;
    if (!open || browseGuide || !step?.target || location.pathname !== step.path.split('?')[0]) { setSpotlight(null); setTargetPending(false); setTargetWaitExpired(false); return; }
    setSpotlight(null); setTargetPending(true); setTargetWaitExpired(false);
    const timeout = window.setTimeout(() => setTargetWaitExpired(true), 4000);
    const place = () => {
      const element = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
      if (!element?.getClientRects().length) { setSpotlight(null); return; }
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) { setSpotlight(null); return; }
      const bubbleWidth = Math.min(340, window.innerWidth - 24);
      const bubbleHeight = bubble.current?.getBoundingClientRect().height ?? 170;
      const bubbleTop = rect.bottom + 12 + bubbleHeight < window.innerHeight ? rect.bottom + 12 : Math.max(12, rect.top - bubbleHeight - 12);
      const nextSpotlight = { top: rect.top, left: rect.left, width: rect.width, height: rect.height, bubbleTop,
        bubbleLeft: Math.max(12, Math.min(rect.left, window.innerWidth - bubbleWidth - 12)) };
      setSpotlight((previous) => previous && Object.keys(nextSpotlight).every((key) => previous[key as keyof typeof previous] === nextSpotlight[key as keyof typeof nextSpotlight]) ? previous : nextSpotlight);
      setTargetPending(false); setTargetWaitExpired(false);
    };
    place();
    const observer = new MutationObserver(place);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    window.addEventListener('scroll', place, true); window.addEventListener('resize', place);
    return () => { window.clearTimeout(timeout); observer.disconnect(); window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  }, [open, browseGuide, activeStep?.id, location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); return; }
      if (event.key === 'Tab' && pageInteractionEnabled.current) return;
      if (event.key !== 'Tab' || !panel.current) return;
      const focusable = [...panel.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')];
      if (!focusable.length) { event.preventDefault(); panel.current.focus(); return; }
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); };
  }, [open]);
  useEffect(() => {
    if (!open) { opener.current?.focus(); return; }
    if (spotlight) bubble.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus();
    else if (targetPending) waiting.current?.focus();
    else panel.current?.focus();
  }, [open, spotlight, targetPending]);
  useEffect(() => { try { localStorage.setItem(pauseKey, paused ? '1' : '0'); } catch { /* in-memory preference remains available */ } }, [paused, pauseKey]);
  const togglePause = () => setPaused((value) => !value);
  if (paused) return <button type="button" className={me.role === 'ADMIN' ? 'onboarding-launcher onboarding-launcher-admin' : 'onboarding-launcher'} onClick={() => { setPaused(false); setOpen(true); }} style={launcher}>继续学习引导 · {completedCount}/{steps.filter((step) => step.kind === 'action').length}</button>;
  return <>
    <button ref={launcherButton} type="button" className={me.role === 'ADMIN' ? 'onboarding-launcher onboarding-launcher-admin' : 'onboarding-launcher'} aria-expanded={open} aria-controls="onboarding-guide" onClick={() => { setBrowseGuide(false); setOpen((value) => { if (!value) opener.current = launcherButton.current; return !value; }); }} style={launcher}>新手引导 · {completedCount}/{steps.filter((step) => step.kind === 'action').length}</button>
    {open && <>
      {spotlight ? <div aria-hidden="true" style={spotlightLayer}><div style={{ ...dimStyle, top: 0, left: 0, right: 0, height: spotlight.top }} /><div style={{ ...dimStyle, top: spotlight.top, left: 0, width: spotlight.left, height: spotlight.height }} /><div style={{ ...dimStyle, top: spotlight.top, left: spotlight.left + spotlight.width, right: 0, height: spotlight.height }} /><div style={{ ...dimStyle, top: spotlight.top + spotlight.height, left: 0, right: 0, bottom: 0 }} /><div style={{ position: 'fixed', top: spotlight.top, left: spotlight.left, width: spotlight.width, height: spotlight.height, border: '3px solid #F5A623', borderRadius: 14, boxSizing: 'border-box', pointerEvents: 'none' }} /></div>
        : !targetPending && <button aria-label="关闭新手引导" onClick={() => setOpen(false)} style={scrimStyle} />}
      {targetPending && activeStep && <aside ref={waiting} tabIndex={-1} aria-live="polite" aria-label="等待页面定位" style={waitingStyle}>
        <b>{activeStep.title}</b><p style={{ margin: '5px 0 8px', fontSize: 13 }}>{activeStep.detail}</p><span style={{ fontSize: 12, color: '#607789' }}>{targetWaitExpired ? '页面目标还没出现。可以先操作当前页面或切换步骤；引导会继续等待，不会自动标记完成。' : '正在等待页面目标加载；页面可以继续操作。'}</span>
        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}><button type="button" style={quietButton} disabled={activeIndex <= 0} onClick={() => { const step = steps[activeIndex - 1]; manualStepSelection.current = true; setActiveStepId(step.id); setChapter(step.chapter); }}>上一步</button><button type="button" style={quietButton} disabled={activeIndex >= steps.length - 1} onClick={() => { const step = steps[activeIndex + 1]; manualStepSelection.current = true; setActiveStepId(step.id); setChapter(step.chapter); }}>下一步</button><button type="button" style={quietButton} onClick={() => setBrowseGuide(true)}>查看全部章节</button></div>
      </aside>}
      {spotlight && activeStep && <aside ref={bubble} aria-label="当前引导步骤" style={{ ...bubbleStyle, top: spotlight.bubbleTop, left: spotlight.bubbleLeft }}>
        <b>{activeStep.title}</b><p style={{ margin: '6px 0 12px', color: '#526879', fontSize: 14 }}>{activeStep.detail}</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}><button type="button" style={quietButton} disabled={activeIndex <= 0} onClick={() => { const step = steps[activeIndex - 1]; manualStepSelection.current = true; setActiveStepId(step.id); setChapter(step.chapter); }}>上一步</button><button type="button" style={quietButton} disabled={activeIndex >= steps.length - 1} onClick={() => { const step = steps[activeIndex + 1]; manualStepSelection.current = true; setActiveStepId(step.id); setChapter(step.chapter); }}>下一步</button><button type="button" style={quietButton} onClick={() => setBrowseGuide(true)}>查看全部章节</button><Link to={activeStep.path} style={{ ...linkStyle, marginLeft: 'auto' }}>去这一步</Link></div>
      </aside>}
      <aside id="onboarding-guide" ref={panel} role="dialog" aria-modal={!spotlight && !targetPending} aria-hidden={!!spotlight || targetPending} tabIndex={-1} aria-label="新手引导" style={spotlight || targetPending ? collapsedPanelStyle : panelStyle}>
        <div style={{ display: 'flex', alignItems: 'start', justifyContent: 'space-between', gap: 12 }}><div><b style={{ fontSize: 20 }}>{me.role === 'TEACHER' ? '老师工作指南' : '管理员工作指南'}</b><p style={{ margin: '6px 0', color: '#61707d' }}>操作成功后会自动核对；如果记录未更新，也可以手动验证。</p></div><button aria-label="关闭" onClick={() => setOpen(false)} style={iconButton}>×</button></div>
        <div aria-label="操作验证进度" style={{ height: 8, background: '#e6edf2', borderRadius: 8, margin: '12px 0 6px' }}><div style={{ width: `${completedCount / steps.filter((step) => step.kind === 'action').length * 100}%`, height: '100%', background: '#36a66b', borderRadius: 8 }} /></div><p className="note" style={{ margin: '0 0 12px' }}>操作已验证 {completedCount}/{steps.filter((step) => step.kind === 'action').length} · 内容已阅读 {reviewedCount}/{steps.filter((step) => step.kind === 'read').length}</p><div role="tablist" aria-label="教程章节" style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 10 }}>{chapters.map((name) => <button key={name} type="button" role="tab" aria-selected={chapter === name} onClick={() => setChapter(name)} style={{ ...quietButton, whiteSpace: 'nowrap', background: chapter === name ? '#eaf4fb' : '#fff' }}>{name}</button>)}</div>
        <div style={{ display: 'grid', gap: 10, overflowY: 'auto', maxHeight: 'min(62vh, 560px)' }}>
          {currentSteps.map((step, index) => { const status = done.get(step.id); return <section key={step.id} style={{ border: step.id === activeStep?.id ? '2px solid #1783b9' : '1px solid #e3e9ed', borderRadius: 14, padding: 13, background: status === 'COMPLETED' || status === 'REVIEWED' ? '#f0f9f2' : '#fff' }}>
            <b>{index + 1}. {step.title} {status === 'COMPLETED' ? '✓ 已验证' : status === 'REVIEWED' ? '✓ 已阅读' : status === 'SKIPPED' ? '· 已跳过' : ''}</b><p style={{ margin: '6px 0 10px', color: '#61707d', fontSize: 14 }}>{step.detail}</p>
            {!status && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}><Link onClick={() => { manualStepSelection.current = true; setBrowseGuide(false); setActiveStepId(step.id); setChapter(step.chapter); }} to={step.path} style={linkStyle}>{location.pathname === step.path.split('?')[0] ? '已在此页面' : step.kind === 'action' ? '去操作' : '查看说明'}</Link>{me.role === 'TEACHER' && step.id === 'teacher-attendance' && <Link to="/practice/teacher/classroom" style={quietButton}>练习签到</Link>}{me.role === 'TEACHER' && ['teacher-batch-points', 'teacher-extra-points', 'teacher-single-points'].includes(step.id) && <Link to="/practice/teacher/points" style={quietButton}>练习登分</Link>}{me.role === 'TEACHER' && ['teacher-redemption', 'teacher-seal-design'].includes(step.id) && <Link to="/practice/teacher/redemption" style={quietButton}>练习帮兑换</Link>}{me.role === 'TEACHER' && ['teacher-order-review', 'teacher-print-status', 'teacher-cancel-issue'].includes(step.id) && <Link to="/practice/teacher/tasks" style={quietButton}>练习查看打印进度</Link>}{me.role === 'TEACHER' && step.id === 'teacher-handoff' && <Link to="/practice/teacher/handout" style={quietButton}>练习发成品</Link>}{me.role === 'ADMIN' && step.id === 'admin-packages' && <Link to="/practice/admin/courses" style={quietButton}>练习报名与课包</Link>}{me.role === 'ADMIN' && ['admin-classes', 'admin-student-import'].includes(step.id) && <Link to={`/practice/admin/classes?tab=${step.id === 'admin-student-import' ? 'people' : 'classes'}`} style={quietButton}>{step.id === 'admin-student-import' ? '练习导入学生' : '练习班级与成员'}</Link>}{me.role === 'ADMIN' && ['admin-teacher-account', 'admin-student-create'].includes(step.id) && <Link to="/practice/admin/classes?tab=people" style={quietButton}>{step.id === 'admin-teacher-account' ? '练习创建老师账号' : '练习创建学生资料'}</Link>}{me.role === 'ADMIN' && ['admin-class-schedule', 'admin-student-schedule'].includes(step.id) && <Link to="/practice/admin/schedule" style={quietButton}>练习排课</Link>}{me.role === 'ADMIN' && step.id === 'admin-student-profile' && <Link to="/practice/admin/profile" style={quietButton}>练习学生档案</Link>}{me.role === 'ADMIN' && step.id === 'admin-teacher-profile' && <Link to="/practice/admin/teacher-profile" style={quietButton}>练习教师档案</Link>}{me.role === 'ADMIN' && step.id === 'admin-student-followup' && <Link to="/practice/admin/followups" style={quietButton}>练习学生跟进</Link>}{me.role === 'ADMIN' && step.id === 'admin-catalog' && <Link to="/practice/admin/catalog?tab=models" style={quietButton}>练习维护把手</Link>}{me.role === 'ADMIN' && step.id === 'admin-pricing' && <Link to="/practice/admin/catalog?tab=price" style={quietButton}>练习调整价格</Link>}{me.role === 'ADMIN' && step.id === 'admin-delivery' && <Link to="/practice/admin/delivery" style={quietButton}>练习发放成品</Link>}<button type="button" disabled={update.isPending} onClick={() => update.mutate({ id: step.id, action: step.kind === 'action' ? 'verify' : 'review' })} style={buttonStyle}>{step.kind === 'action' ? '验证实际操作' : '标记已阅读'}</button><button type="button" disabled={update.isPending} onClick={() => update.mutate({ id: step.id, action: 'skip' })} style={quietButton}>跳过</button></div>}
            {update.variables?.id === step.id && update.data?.verified === false && !status && <p role="status" style={{ color: '#a64c24', margin: '8px 0 0', fontSize: 13 }}>{update.data.message}</p>}
          </section>; })}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 14 }}><button onClick={togglePause} style={quietButton}>暂停</button><button disabled={update.isPending} onClick={() => update.mutate({ id: next?.id ?? steps[0].id, action: 'restart' })} style={quietButton}>重新学习</button></div>
      </aside>
    </>}
  </>;
}

const launcherStyle: React.CSSProperties = { position: 'fixed', zIndex: 80, right: 14, bottom: 18, border: 0, borderRadius: 999, padding: '11px 16px', background: '#155d91', color: '#fff', fontWeight: 800, boxShadow: '0 4px 16px #102f4a33', cursor: 'pointer' };
const scrimStyle: React.CSSProperties = { position: 'fixed', inset: 0, zIndex: 89, background: '#13263a55', border: 0 };
const spotlightLayer: React.CSSProperties = { position: 'fixed', inset: 0, zIndex: 89, pointerEvents: 'none' };
const dimStyle: React.CSSProperties = { position: 'fixed', background: '#13263a88', pointerEvents: 'none' };
const bubbleStyle: React.CSSProperties = { position: 'fixed', zIndex: 92, width: 'min(340px, calc(100vw - 24px))', boxSizing: 'border-box', padding: 14, borderRadius: 14, border: '1px solid #d6e0e7', background: '#fff', boxShadow: '0 8px 30px #102f4a33' };
const waitingStyle: React.CSSProperties = { position: 'fixed', zIndex: 92, top: 12, left: 12, maxWidth: 'calc(100vw - 24px)', padding: '10px 14px', borderRadius: 12, background: '#fff', boxShadow: '0 4px 18px #102f4a33', color: '#345168' };
const panelStyle: React.CSSProperties = { position: 'fixed', zIndex: 90, right: 0, top: 0, bottom: 0, width: 'min(440px, 100vw)', boxSizing: 'border-box', background: '#fff', padding: 'max(20px, env(safe-area-inset-top)) 18px max(20px, env(safe-area-inset-bottom))', boxShadow: '-8px 0 32px #102f4a22', display: 'flex', flexDirection: 'column', outline: 'none' };
const collapsedPanelStyle: React.CSSProperties = { ...panelStyle, visibility: 'hidden', pointerEvents: 'none' };
const iconButton: React.CSSProperties = { border: 0, background: 'transparent', color: '#314b5f', fontSize: 28, cursor: 'pointer', minWidth: 40, minHeight: 40 };
const buttonStyle: React.CSSProperties = { border: 0, borderRadius: 9, background: '#155d91', color: '#fff', padding: '9px 12px', fontWeight: 700, cursor: 'pointer' };
const quietButton: React.CSSProperties = { border: '1px solid #ccd7df', borderRadius: 9, background: '#fff', color: '#345168', padding: '9px 12px', fontWeight: 700, cursor: 'pointer' };
const linkStyle: React.CSSProperties = { ...buttonStyle, textDecoration: 'none' };
