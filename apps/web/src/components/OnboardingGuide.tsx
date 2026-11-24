import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Me } from '../lib/auth';
import { ADMIN_GUIDE, ONBOARDING_VERSION, TEACHER_GUIDE, OnboardingStep } from '@taiyue/shared';


export function OnboardingGuide({ me }: { me: Me }) {
  const steps = (me.role === 'TEACHER' ? TEACHER_GUIDE : ADMIN_GUIDE) as OnboardingStep[];
  const chapters = [...new Set(steps.map((step) => step.chapter))];
  const location = useLocation(), client = useQueryClient(), panel = useRef<HTMLElement>(null), launcherButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false), [chapter, setChapter] = useState(chapters[0]);
  useEffect(() => { setChapter(chapters[0]); }, [me.role]);
  const pauseKey = `taiyue.guide.paused.v${ONBOARDING_VERSION}.${me.id}`;
  const [paused, setPaused] = useState(() => { try { return localStorage.getItem(pauseKey) === '1'; } catch { return false; } });
  const progress = useQuery({ queryKey: ['onboarding', me.id], queryFn: () => api<{ steps: { stepId: string; status: string }[] }>('/onboarding/progress') });
  const update = useMutation({ mutationFn: ({ id, action }: { id: string; action: 'verify' | 'review' | 'skip' | 'restart' }) => api<any>(`/onboarding/steps/${id}`, { body: { action } }), onSuccess: () => client.invalidateQueries({ queryKey: ['onboarding', me.id] }) });
  const done = new Map((progress.data?.steps ?? []).map((row) => [row.stepId, row.status]));
  const completedCount = steps.filter((step) => step.kind === 'action' && done.get(step.id) === 'COMPLETED').length;
  const reviewedCount = steps.filter((step) => step.kind === 'read' && done.get(step.id) === 'REVIEWED').length;
  const currentSteps = steps.filter((step) => step.chapter === chapter);
  const next = steps.find((step) => !done.has(step.id));
  const launcher = { ...launcherStyle, bottom: me.role === 'TEACHER' ? 'calc(82px + env(safe-area-inset-bottom))' : '18px' };
  useEffect(() => { if (open && progress.data && next) setChapter(next.chapter); }, [open, progress.data, next]);
  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : launcherButton.current;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); return; }
      if (event.key !== 'Tab' || !panel.current) return;
      const focusable = [...panel.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')];
      if (!focusable.length) { event.preventDefault(); panel.current.focus(); return; }
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); previousFocus?.focus(); };
  }, [open]);
  useEffect(() => { try { localStorage.setItem(pauseKey, paused ? '1' : '0'); } catch { /* in-memory preference remains available */ } }, [paused, pauseKey]);
  const togglePause = () => setPaused((value) => !value);
  if (paused) return <button type="button" className={me.role === 'ADMIN' ? 'onboarding-launcher onboarding-launcher-admin' : 'onboarding-launcher'} onClick={() => { setPaused(false); setOpen(true); }} style={launcher}>继续学习引导 · {completedCount}/{steps.filter((step) => step.kind === 'action').length}</button>;
  return <>
    <button ref={launcherButton} type="button" className={me.role === 'ADMIN' ? 'onboarding-launcher onboarding-launcher-admin' : 'onboarding-launcher'} aria-expanded={open} aria-controls="onboarding-guide" onClick={() => setOpen((value) => !value)} style={launcher}>新手引导 · {completedCount}/{steps.filter((step) => step.kind === 'action').length}</button>
    {open && <>
      <button aria-label="关闭新手引导" onClick={() => setOpen(false)} style={scrimStyle} />
      <aside id="onboarding-guide" ref={panel} role="dialog" aria-modal="true" tabIndex={-1} aria-label="新手引导" style={panelStyle}>
        <div style={{ display: 'flex', alignItems: 'start', justifyContent: 'space-between', gap: 12 }}><div><b style={{ fontSize: 20 }}>{me.role === 'TEACHER' ? '老师工作指南' : '管理员工作指南'}</b><p style={{ margin: '6px 0', color: '#61707d' }}>操作成功后会自动核对；如果记录未更新，也可以手动验证。</p></div><button aria-label="关闭" onClick={() => setOpen(false)} style={iconButton}>×</button></div>
        <div aria-label="操作验证进度" style={{ height: 8, background: '#e6edf2', borderRadius: 8, margin: '12px 0 6px' }}><div style={{ width: `${completedCount / steps.filter((step) => step.kind === 'action').length * 100}%`, height: '100%', background: '#36a66b', borderRadius: 8 }} /></div><p className="note" style={{ margin: '0 0 12px' }}>操作已验证 {completedCount}/{steps.filter((step) => step.kind === 'action').length} · 内容已阅读 {reviewedCount}/{steps.filter((step) => step.kind === 'read').length}</p><div role="tablist" aria-label="教程章节" style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 10 }}>{chapters.map((name) => <button key={name} type="button" role="tab" aria-selected={chapter === name} onClick={() => setChapter(name)} style={{ ...quietButton, whiteSpace: 'nowrap', background: chapter === name ? '#eaf4fb' : '#fff' }}>{name}</button>)}</div>
        <div style={{ display: 'grid', gap: 10, overflowY: 'auto', maxHeight: 'min(62vh, 560px)' }}>
          {currentSteps.map((step, index) => { const status = done.get(step.id); return <section key={step.id} style={{ border: '1px solid #e3e9ed', borderRadius: 14, padding: 13, background: status === 'COMPLETED' || status === 'REVIEWED' ? '#f0f9f2' : '#fff' }}>
            <b>{index + 1}. {step.title} {status === 'COMPLETED' ? '✓ 已验证' : status === 'REVIEWED' ? '✓ 已阅读' : status === 'SKIPPED' ? '· 已跳过' : ''}</b><p style={{ margin: '6px 0 10px', color: '#61707d', fontSize: 14 }}>{step.detail}</p>
            {!status && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}><Link onClick={() => setOpen(false)} to={step.path} style={linkStyle}>{location.pathname === step.path ? '已在此页面' : step.kind === 'action' ? '去操作' : '查看说明'}</Link><button type="button" disabled={update.isPending} onClick={() => update.mutate({ id: step.id, action: step.kind === 'action' ? 'verify' : 'review' })} style={buttonStyle}>{step.kind === 'action' ? '验证实际操作' : '标记已阅读'}</button><button type="button" disabled={update.isPending} onClick={() => update.mutate({ id: step.id, action: 'skip' })} style={quietButton}>跳过</button></div>}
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
const panelStyle: React.CSSProperties = { position: 'fixed', zIndex: 90, right: 0, top: 0, bottom: 0, width: 'min(440px, 100vw)', boxSizing: 'border-box', background: '#fff', padding: 'max(20px, env(safe-area-inset-top)) 18px max(20px, env(safe-area-inset-bottom))', boxShadow: '-8px 0 32px #102f4a22', display: 'flex', flexDirection: 'column', outline: 'none' };
const iconButton: React.CSSProperties = { border: 0, background: 'transparent', color: '#314b5f', fontSize: 28, cursor: 'pointer', minWidth: 40, minHeight: 40 };
const buttonStyle: React.CSSProperties = { border: 0, borderRadius: 9, background: '#155d91', color: '#fff', padding: '9px 12px', fontWeight: 700, cursor: 'pointer' };
const quietButton: React.CSSProperties = { border: '1px solid #ccd7df', borderRadius: 9, background: '#fff', color: '#345168', padding: '9px 12px', fontWeight: 700, cursor: 'pointer' };
const linkStyle: React.CSSProperties = { ...buttonStyle, textDecoration: 'none' };
