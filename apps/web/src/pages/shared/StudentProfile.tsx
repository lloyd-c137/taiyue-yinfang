import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { Avatar, Coin, Feedback, FriendlyPill, HandleImg, Icon, Loading, Modal, timeAgo } from '../../components/ui';
import { TaskView, itemName } from './TaskDetail';

export interface LedgerItem {
  id: string; kind: 'GRANT' | 'DEDUCT' | 'CAPTURE' | 'REFUND' | 'REVERSAL'; amount: number; balanceAfter: number; reason: string | null; createdAt: string;
  taskId: string | null; batchId: string | null; actorName: string | null; reversed: boolean; canUndo: boolean;
}
export interface Profile {
  student: { id: string; login: string; name: string; balance: number; held: number; available: number; classes: string | null };
  stats: { lastClassAt: string | null; classes30: number; redemptions: number; lastRedeemAt: string | null; earned: number; spent: number };
  ledger: LedgerItem[];
  tasks: (TaskView & { status: string })[];
}

export const useProfile = (id: string | null | undefined) => useQuery({ queryKey: ['student', id], queryFn: () => api<Profile>(`/students/${id}`), enabled: !!id });

export const KIND_LABEL: Record<string, string> = { GRANT: '加分', DEDUCT: '扣分', CAPTURE: '兑换', REFUND: '退分', REVERSAL: '撤回' };
/** 旧数据里原因带了「退回：」「兑换：」之类前缀，和种类重复，去掉 */
export const cleanReason = (kind: string, r: string | null) => (r ?? '').replace(kind === 'REFUND' ? /^退回：/ : kind === 'CAPTURE' ? /^(打印|兑换：)/ : kind === 'REVERSAL' ? /^撤回：/ : /^$/, '');

/** 一个学生的全部信息：现在有多少分、每一笔怎么来的、换过什么。老师和管理员共用 */
export function StudentProfile({ id, base }: { id: string; base: '/t' | '/a' }) {
  const me = useMe();
  const qc = useQueryClient();
  const q = useProfile(id);
  const [tab, setTab] = useState<'points' | 'tasks'>('points'), [undo, setUndo] = useState<LedgerItem | null>(null), [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const rev = useMutation({
    mutationFn: (l: LedgerItem) => api('/points/reversals', { body: { ledgerId: l.id } }),
    onSuccess: () => { setUndo(null); setMsg({ ok: true, t: '撤回好了' }); qc.invalidateQueries(); },
    onError: (e: any) => { setUndo(null); setMsg({ ok: false, t: e.message }); },
  });
  if (!q.data) return <Loading />;
  const { student: s, stats, ledger, tasks } = q.data;
  const days = stats.lastClassAt ? Math.floor((Date.now() - Date.parse(stats.lastClassAt)) / 86400_000) : null;
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row" style={{ gap: 14 }}>
        <Avatar name={s.name} s={64} />
        <div className="col" style={{ flex: 1, gap: 2 }}><b style={{ fontSize: 24, fontWeight: 900 }}>{s.name}</b><span className="note" style={{ fontSize: 14 }}>{s.login}{s.classes ? ` · ${s.classes}` : ''}</span></div>
      </div>
      <div className="card col" style={{ padding: '16px 18px', gap: 6, background: '#FFF9E8', borderColor: '#F3D98C' }}>
        <span className="lbl" style={{ color: '#8A5D00' }}>现在能用</span>
        <b className="row" style={{ fontSize: 40, fontWeight: 900, color: '#8A5D00', gap: 8 }} data-testid="profile-available"><Coin s={34} />{s.available} 分</b>
        {s.held > 0 && <span className="note" style={{ fontSize: 14 }}>另有 {s.held} 分先留着（取消会退回）</span>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
        <Stat label="上次上课" value={days == null ? '还没有' : days === 0 ? '今天' : `${days} 天前`} />
        <Stat label="近 30 天上课" value={`${stats.classes30} 次`} />
        <Stat label="兑换过" value={`${stats.redemptions} 次`} />
      </div>
      <div className="grid2">
        <Link to={`${base}/points${base === '/a' ? '/grant' : ''}?s=${s.id}`} className="btn btn-g" style={{ minHeight: 56 }}><Icon n="coins" />登分</Link>
        {base === '/t' ? <Link to={`/t/print?s=${s.id}`} className="btn btn-b" style={{ minHeight: 56 }}><Icon n="cube" />帮他兑换</Link>
          : <Link to={`/a/points?s=${s.id}`} className="btn btn-w" style={{ minHeight: 56 }}><Icon n="list" />积分流水</Link>}
      </div>
      <div className="row" style={{ gap: 8 }} role="tablist">
        {([['points', `积分记录 · ${ledger.length}`], ['tasks', `兑换 · ${tasks.length}`]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`chip${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'points' ? (ledger.length === 0 ? <p className="note">还没有积分记录</p> : <div className="col" style={{ gap: 0 }}>
        {ledger.map((l) => (
          <div key={l.id} className="row" style={{ minHeight: 60, borderBottom: '2px solid #F1EEE9', gap: 10, opacity: l.reversed ? 0.55 : 1 }}>
            <div className="col" style={{ flex: 1, gap: 2, minWidth: 0 }}>
              <b style={{ fontSize: 16, textDecoration: l.reversed ? 'line-through' : undefined }}>{KIND_LABEL[l.kind]}{cleanReason(l.kind, l.reason) ? `：${cleanReason(l.kind, l.reason)}` : ''}</b>
              <span className="note" style={{ fontSize: 13 }}>{timeAgo(l.createdAt)}{l.actorName ? ` · ${l.actorName}` : ''}{l.reversed ? ' · 已撤回' : ` · 之后 ${l.balanceAfter} 分`}</span>
            </div>
            <b style={{ fontSize: 19, color: l.amount >= 0 ? '#2B6E1C' : '#B42A22' }}>{l.amount > 0 ? '+' : '−'}{Math.abs(l.amount)}</b>
            {l.canUndo && <button className="btn btn-w btn-sm" style={{ minHeight: 40 }} onClick={() => setUndo(l)}>撤回</button>}
          </div>))}
        {me.role === 'TEACHER' && <p className="note" style={{ fontSize: 13, marginTop: 8 }}>点错了可以撤回你今天登的分；更早的找管理员</p>}
      </div>) : (tasks.length === 0 ? <p className="note">还没有兑换过</p> : <div className="col" style={{ gap: 0 }}>
        {tasks.map((t) => (
          <Link key={t.id} to={`${base}/tasks/${t.id}`} className="row" style={{ minHeight: 70, borderBottom: '2px solid #F1EEE9', textDecoration: 'none', color: '#3C3C3C', gap: 10 }}>
            <span style={{ width: 48 }}><HandleImg coverKey={t.handle?.coverKey} title={t.handle?.title ?? ''} /></span>
            <div className="col" style={{ flex: 1, gap: 2, minWidth: 0 }}><b className="clamp2" style={{ fontSize: 16 }}>{itemName(t)}</b><span className="note" style={{ fontSize: 13 }}>{timeAgo(t.createdAt)} · {t.pointsTotal} 分</span></div>
            <FriendlyPill f={t.friendly} />
          </Link>))}
      </div>)}
      {undo && <Modal label="撤回" onClose={() => setUndo(null)}>
        <h2 style={{ fontSize: 22, fontWeight: 900 }}>撤回给{s.name}的 {undo.amount > 0 ? '+' : '−'}{Math.abs(undo.amount)}？</h2>
        <p className="note">会补一条反向记录，原来那条保留{undo.kind === 'GRANT' && me.role === 'TEACHER' ? '；今天能发的分也会还给你' : ''}</p>
        <div className="row"><button className="btn btn-r" style={{ flex: 2 }} disabled={rev.isPending} onClick={() => rev.mutate(undo)}>撤回</button><button className="btn btn-w" style={{ flex: 1 }} onClick={() => setUndo(null)}>算了</button></div>
      </Modal>}
      {msg && <Feedback ok={msg.ok} title={msg.t} button="知道了" onClose={() => setMsg(null)} />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="card col" style={{ padding: '10px 12px', gap: 2 }}><span className="lbl" style={{ fontSize: 13 }}>{label}</span><b style={{ fontSize: 18 }}>{value}</b></div>;
}
