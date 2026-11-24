import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Me } from '../lib/auth';

type GuideStep = { id: string; title: string; detail: string; path: string };
const teacherSteps: GuideStep[] = [
  { id: 'teacher-attendance', title: '记录课堂到课', detail: '打开真实课堂名单，记录到课状态。教程会检查课堂记录。', path: '/t/classroom' },
  { id: 'teacher-points', title: '给学生登分', detail: '按课堂表现发放积分；完成一次真实登分后可验证。', path: '/t/points' },
  { id: 'teacher-wishlist', title: '帮学生收藏心愿', detail: '从商城为学生保存喜欢的作品或设定目标。', path: '/t/print' },
  { id: 'teacher-redemption', title: '查看兑换与交付', detail: '了解兑换订单状态和成品交付入口。', path: '/t/tasks' },
];
const adminSteps: GuideStep[] = [
  { id: 'admin-packages', title: '建立学生课包', detail: '记录购买或赠送课时；教程会检查真实课包记录。', path: '/a/courses' },
  { id: 'admin-schedule', title: '设置固定排课', detail: '为班级或学生创建真实的每周排课规则。', path: '/a/schedule' },
  { id: 'admin-followup', title: '完成一次学生跟进', detail: '根据可解释的到课或课包提醒记录处理结果。', path: '/a/followups' },
];

export function OnboardingGuide({ me }: { me: Me }) {
  const steps = me.role === 'TEACHER' ? teacherSteps : adminSteps;
  const location = useLocation(), client = useQueryClient(), panel = useRef<HTMLElement>(null), launcherButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const pauseKey = `taiyue.guide.paused.v1.${me.id}`;
  const [paused, setPaused] = useState(() => { try { return localStorage.getItem(pauseKey) === '1'; } catch { return false; } });
  const progress = useQuery({ queryKey: ['onboarding', me.id], queryFn: () => api<{ steps: { stepId: string; status: string }[] }>('/onboarding/progress') });
  const update = useMutation({ mutationFn: ({ id, action }: { id: string; action: 'verify' | 'skip' | 'restart' }) => api<any>(`/onboarding/steps/${id}`, { body: { action } }), onSuccess: () => client.invalidateQueries({ queryKey: ['onboarding', me.id] }) });
  const done = new Map((progress.data?.steps ?? []).map((row) => [row.stepId, row.status]));
  const completedCount = steps.filter((step) => done.get(step.id) === 'COMPLETED').length;
  const next = steps.find((step) => !done.has(step.id));
  const launcher = { ...launcherStyle, bottom: me.role === 'TEACHER' ? 'calc(82px + env(safe-area-inset-bottom))' : '18px' };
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
  if (paused) return <button type="button" className={me.role === 'ADMIN' ? 'onboarding-launcher onboarding-launcher-admin' : 'onboarding-launcher'} onClick={() => { setPaused(false); setOpen(true); }} style={launcher}>继续学习引导 · {completedCount}/{steps.length}</button>;
  return <>
    <button ref={launcherButton} type="button" className={me.role === 'ADMIN' ? 'onboarding-launcher onboarding-launcher-admin' : 'onboarding-launcher'} aria-expanded={open} aria-controls="onboarding-guide" onClick={() => setOpen((value) => !value)} style={launcher}>新手引导 · {completedCount}/{steps.length}</button>
    {open && <>
      <button aria-label="关闭新手引导" onClick={() => setOpen(false)} style={scrimStyle} />
      <aside id="onboarding-guide" ref={panel} role="dialog" aria-modal="true" tabIndex={-1} aria-label="新手引导" style={panelStyle}>
        <div style={{ display: 'flex', alignItems: 'start', justifyContent: 'space-between', gap: 12 }}><div><b style={{ fontSize: 20 }}>{me.role === 'TEACHER' ? '老师工作指南' : '管理员工作指南'}</b><p style={{ margin: '6px 0', color: '#61707d' }}>进度会自动保存。完成对应业务操作后，再验证这一节。</p></div><button aria-label="关闭" onClick={() => setOpen(false)} style={iconButton}>×</button></div>
        <div aria-label="教程进度" style={{ height: 8, background: '#e6edf2', borderRadius: 8, margin: '12px 0 16px' }}><div style={{ width: `${completedCount / steps.length * 100}%`, height: '100%', background: '#36a66b', borderRadius: 8 }} /></div>
        <div style={{ display: 'grid', gap: 10, overflowY: 'auto', maxHeight: 'min(62vh, 560px)' }}>
          {steps.map((step, index) => { const status = done.get(step.id); return <section key={step.id} style={{ border: '1px solid #e3e9ed', borderRadius: 14, padding: 13, background: status === 'COMPLETED' ? '#f0f9f2' : '#fff' }}>
            <b>{index + 1}. {step.title} {status === 'COMPLETED' ? '✓' : status === 'SKIPPED' ? '· 已跳过' : ''}</b><p style={{ margin: '6px 0 10px', color: '#61707d', fontSize: 14 }}>{step.detail}</p>
            {!status && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}><Link onClick={() => setOpen(false)} to={step.path} style={linkStyle}>{location.pathname === step.path ? '已在此页面' : '去操作'}</Link><button type="button" disabled={update.isPending} onClick={() => update.mutate({ id: step.id, action: 'verify' })} style={buttonStyle}>验证完成</button><button type="button" disabled={update.isPending} onClick={() => update.mutate({ id: step.id, action: 'skip' })} style={quietButton}>跳过</button></div>}
            {update.data?.verified === false && !status && <p role="status" style={{ color: '#a64c24', margin: '8px 0 0', fontSize: 13 }}>{update.data.message}</p>}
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
