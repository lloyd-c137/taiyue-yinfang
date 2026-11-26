import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { ISSUE_TYPES, SEAL_STYLES, FriendlyStatus } from '@taiyue/shared';
import { api, fileUrl } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { Confetti, Feedback, FriendlyPill, HandleImg, Icon, Loading, Mascot, Modal, Steps, Topbar, timeAgo } from '../../components/ui';

export interface TaskView {
  id: string; taskNo: string; status: string; friendly: FriendlyStatus; friendlyLabel: string; fulfillmentType: 'PRINT' | 'STOCK'; studentName?: string; studentId: string;
  handle: { title: string; color: string; coverKey: string | null }; base: { name: string; text: string; style: string; shape: string; engraving: string; color: string } | null;
  quantity: number; pointsTotal: number; captured: boolean; progress: number; remainingMin: number | null; proofKey: string | null; cancelRequested: boolean;
  createdAt: string; queueAhead?: number | null; failureCode?: string | null; reviewRequired: boolean;
}

export const itemName = (t: Pick<TaskView, 'handle' | 'base'>) => `${t.handle.title}${t.base ? ` +「${t.base.text}」` : ''}`;
const STEP_OF: Record<FriendlyStatus, number> = { wait: 0, queue: 1, print: 2, ready: 3, gone: 4, oops: 2, cancelled: 0 };

export function TaskDetail() {
  const { id } = useParams();
  const me = useMe();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['task', id], queryFn: () => api<{ task: TaskView; events: any[]; issues: any[]; pickup: { code: string | null; location: string; hours: string } | null }>(`/tasks/${id}`), refetchInterval: (qq) => (qq.state.data?.task.friendly === 'print' ? 10_000 : false) });
  const [confirm, setConfirm] = useState(false), [msg, setMsg] = useState<{ ok: boolean; t: string; s?: string } | null>(null), [issue, setIssue] = useState(false), [log, setLog] = useState(false);
  const cancel = useMutation({
    mutationFn: () => api<{ cancelled?: boolean; requested?: boolean }>(`/tasks/${id}/cancel`, { body: {} }),
    onSuccess: (r) => { setConfirm(false); qc.invalidateQueries(); setMsg(r.cancelled ? { ok: true, t: '取消好了', s: '预留的积分已经退回' } : { ok: true, t: '已经告诉老师了', s: '正在打印，老师会决定怎么处理' }); },
    onError: (e: any) => { setConfirm(false); setMsg({ ok: false, t: '没取消成功', s: e.message }); },
  });
  const [qr, setQr] = useState<string | null>(null);
  const code = q.data?.pickup?.code;
  useEffect(() => { if (code) QRCode.toDataURL(`TY:${code}`, { width: 240, margin: 1 }).then(setQr); }, [code]);
  useEffect(() => { if (me.role === 'STUDENT' && q.data?.task.fulfillmentType !== 'STOCK') nav('/s/tasks', { replace: true }); }, [me.role, q.data?.task.fulfillmentType, nav]);
  if (q.isLoading || !q.data) return <div className="ty phone"><Topbar title="打印" /><Loading /></div>;
  const { task: t, pickup, events, issues } = q.data;
  if (me.role === 'STUDENT' && t.fulfillmentType !== 'STOCK') return <div className="ty phone"><Loading /></div>;
  const tabsBack = me.role === 'STUDENT' ? '/s/tasks' : '/t';
  const canCancel = me.role !== 'ADMIN' && ['wait', 'queue'].includes(t.friendly);
  const canRequest = me.role === 'STUDENT' && t.friendly === 'print' && !t.cancelRequested;
  const style = SEAL_STYLES.find((s) => s.id === t.base?.style);

  if (t.friendly === 'ready' && me.role === 'STUDENT') {
    return (
      <div className="ty phone">
        <Confetti />
        <Topbar title="可以取了！" onBack={() => nav(tabsBack)} />
        <main className="page" style={{ alignItems: 'center' }}>
          <p className="big" style={{ fontSize: 19 }}>把这个给老师看</p>
          <div className="card col" style={{ padding: 20, alignItems: 'center', gap: 16 }}>
            {qr && <img src={qr} alt={`取件二维码，取件码 ${code}`} style={{ width: 220, height: 220 }} />}
            <div className="row" style={{ gap: 8 }} aria-label={`取件码 ${code}`}>{(code ?? '').split('').map((c, i) => <span key={i} className="codebox a-icon" style={{ animationDelay: `${0.2 + i * 0.08}s` }}>{c}</span>)}</div>
          </div>
          <div className="col big" style={{ alignSelf: 'stretch' }}>
            <div className="row"><Icon n="gift" c="#6E6E6E" />{pickup?.location}</div>
            <div className="row"><Icon n="clock" c="#6E6E6E" />{pickup?.hours}</div>
            <div className="row"><Icon n="seal" c="#6E6E6E" />{itemName(t)}{t.quantity > 1 ? ` × ${t.quantity}` : ''}</div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="ty phone">
      <Topbar title={me.role === 'STUDENT' ? '已兑换印章' : `${t.studentName ?? ''}的打印`} onBack={() => nav(-1)} />
      <main className="page" style={{ gap: 18 }}>
        {t.friendly !== 'cancelled' && t.friendly !== 'oops' && <Steps names={['已提交', '排队', '打印', '可以取']} cur={STEP_OF[t.friendly]} />}
        <StatusCard t={t} />
        <div className="paper row" style={{ borderRadius: 18, padding: '14px 16px', gap: 14 }}>
          <div style={{ width: 80 }}><HandleImg coverKey={t.handle.coverKey} title={t.handle.title} /></div>
          {t.proofKey ? <img src={fileUrl(t.proofKey)} alt="印章校样" style={{ width: 80, height: 80, objectFit: 'contain' }} /> : null}
          <div className="col" style={{ gap: 4, flex: 1 }}><b style={{ fontSize: 18 }}>{itemName(t)}</b><span className="note" style={{ fontSize: 14 }}>{t.quantity} 套 · {t.pointsTotal} 分{t.captured ? '（已扣）' : '（预留中）'}</span></div>
        </div>
        {t.proofKey && <p className="note" style={{ fontSize: 14 }}>右边是印章的最终校样，盖出来就是这样{style ? `（${style.name}）` : ''}</p>}
        {issues.length > 0 && <div className="card col" style={{ padding: 14, gap: 6 }}>{issues.map((i) => <div key={i.id} className="note"><b>{i.reporter}</b> 反馈：{ISSUE_TYPES.find((x) => x.id === i.type)?.label}{i.description ? `，${i.description}` : ''} · {i.status === 'OPEN' ? '管理员处理中' : '已处理'}</div>)}</div>}
        <div className="col" style={{ marginTop: 'auto', alignItems: 'center', gap: 4 }}>
          {me.role === 'TEACHER' && <button className="btn btn-w" style={{ width: '100%' }} onClick={() => setIssue(true)}><Icon n="alert" />有问题？</button>}
          {canCancel && <button className="link" style={{ color: '#6E6E6E' }} onClick={() => setConfirm(true)}>不要了</button>}
          {canRequest && <button className="link" style={{ color: '#6E6E6E' }} onClick={() => setConfirm(true)}>不想要了？告诉老师</button>}
          {t.cancelRequested && <span className="note">已经申请取消，等老师处理</span>}
          <button className="link" style={{ color: '#6E6E6E', fontSize: 15 }} onClick={() => setLog(true)}>查看记录</button>
        </div>
      </main>
      {confirm && <Modal label="确认取消" onClose={() => setConfirm(false)}>
        <h2 style={{ fontSize: 24, fontWeight: 900 }}>{canRequest ? '告诉老师不想要了？' : '确定不要了吗？'}</h2>
        <p className="big">{canRequest ? '已经在打印了，老师会决定是停下来退分，还是打完给你。' : `预留的 ${t.pointsTotal} 分会马上退回。`}</p>
        <div className="row"><button className="btn btn-r" style={{ flex: 2 }} disabled={cancel.isPending} onClick={() => cancel.mutate()}>{canRequest ? '告诉老师' : '不要了'}</button><button className="btn btn-w" style={{ flex: 1 }} onClick={() => setConfirm(false)}>再想想</button></div>
      </Modal>}
      {log && <Modal label="记录" onClose={() => setLog(false)}>
        <h2 style={{ fontSize: 22, fontWeight: 900 }}>记录 · {t.taskNo}</h2>
        <div className="col" style={{ gap: 0 }}>{events.map((e, i) => <div key={i} className="row" style={{ alignItems: 'flex-start', paddingBottom: 12 }}><span className="dot" style={{ width: 14, height: 14, marginTop: 4 }} /><div><b style={{ fontSize: 15 }}>{e.note ?? e.toStatus}</b><div className="note" style={{ fontSize: 13 }}>{timeAgo(e.createdAt)}{e.actorName ? ` · ${e.actorName}` : ''}</div></div></div>)}</div>
        <button className="btn btn-w" onClick={() => setLog(false)}>关上</button>
      </Modal>}
      {issue && <IssueModal taskId={t.id} onClose={() => setIssue(false)} onDone={() => { setIssue(false); qc.invalidateQueries({ queryKey: ['task', id] }); setMsg({ ok: true, t: '已经告诉管理员了', s: '处理进展会显示在这里' }); }} />}
      {msg && <Feedback ok={msg.ok} title={msg.t} sub={msg.s} button="知道了" onClose={() => setMsg(null)} />}
    </div>
  );
}

function StatusCard({ t }: { t: TaskView }) {
  if (t.friendly === 'print') return (
    <div style={{ borderRadius: 20, background: '#1A8FD6', boxShadow: '0 4px 0 #136FA8', padding: 20, color: '#fff' }} className="col">
      <div className="row"><Icon n="printer" s={32} /><b style={{ fontSize: 26, fontWeight: 900 }}>{t.status === 'PAUSED' ? '暂停了' : t.status === 'STARTING' ? '马上开始' : '正在打印'}</b><span style={{ marginLeft: 'auto', fontWeight: 900, fontSize: 20 }}>{t.progress}%</span></div>
      <div className="bar" style={{ background: 'rgba(255,255,255,.3)' }}><i style={{ width: `${t.progress}%`, background: '#fff' }} /></div>
      <span style={{ fontWeight: 800, fontSize: 18 }}>{t.remainingMin != null ? `还要 ${t.remainingMin} 分钟，好了会通知你` : '好了会通知你'}</span>
    </div>
  );
  const map: Record<string, { bg: string; fg: string; icon: string; title: string; sub: string }> = {
    wait: { bg: '#FFF0D5', fg: '#9A5200', icon: 'hour', title: '等老师同意', sub: '老师同意后就排队打印' },
    queue: { bg: '#E0F2FD', fg: '#0B66A0', icon: 'list', title: '排队中', sub: t.queueAhead ? `前面还有 ${t.queueAhead} 个` : '马上就轮到你' },
    ready: { bg: '#E3F6DC', fg: '#2B6E1C', icon: 'gift', title: '可以取了', sub: '学生出示取件码就能领' },
    gone: { bg: '#EFEDE9', fg: '#5A5A5A', icon: 'check', title: '已取走', sub: '' },
    oops: { bg: '#FDE3E1', fg: '#B42A22', icon: 'alert', title: '出了点问题', sub: '老师在处理，结果会通知你' },
    cancelled: { bg: '#EFEDE9', fg: '#5A5A5A', icon: 'x', title: '已取消', sub: '' },
  };
  const s = map[t.friendly];
  return <div className="card row" style={{ padding: 18, background: s.bg, borderColor: s.bg, color: s.fg }}><Icon n={s.icon} s={34} /><div><b style={{ fontSize: 24, fontWeight: 900 }}>{s.title}</b>{s.sub && <div className="big" style={{ fontSize: 16 }}>{s.sub}</div>}</div></div>;
}

function IssueModal({ taskId, onClose, onDone }: { taskId: string; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState<string | null>(null), [desc, setDesc] = useState(''), [err, setErr] = useState<string | null>(null);
  const icons: Record<string, string> = { BAD_PRINT: 'printer', BROKEN: 'broken', WRONG_TEXT: 'type', OTHER: 'more' };
  const send = useMutation({ mutationFn: () => api(`/tasks/${taskId}/issues`, { body: { type, description: desc || undefined } }), onSuccess: onDone, onError: (e: any) => setErr(e.message) });
  return (
    <Modal label="有问题" onClose={onClose}>
      <h2 style={{ fontSize: 24, fontWeight: 900 }}>哪里不对？</h2>
      <div className="grid2">{ISSUE_TYPES.map((i) => <button key={i.id} className={`choice${type === i.id ? ' on' : ''}`} aria-pressed={type === i.id} onClick={() => setType(i.id)} style={{ flexDirection: 'column', justifyContent: 'center', minHeight: 100, gap: 8, fontSize: 18 }}><Icon n={icons[i.id]} s={32} />{i.label}</button>)}</div>
      <div className="field"><label htmlFor="desc">想说点什么？（可以不填）</label><input id="desc" className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="比如：字太细，断开了" maxLength={200} /></div>
      {err && <p className="err">{err}</p>}
      <button className="btn btn-g" disabled={!type || send.isPending} onClick={() => send.mutate()}>告诉管理员</button>
    </Modal>
  );
}

export { Mascot };
