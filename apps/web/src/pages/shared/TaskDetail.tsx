import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ISSUE_TYPES, SEAL_STYLES, FriendlyStatus } from '@taiyue/shared';
import { api, fileUrl } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { Feedback, FriendlyPill, HandleImg, Icon, Loading, Mascot, Modal, Steps, Topbar, timeAgo } from '../../components/ui';

export interface TaskView {
  id: string; taskNo: string; status: string; friendly: FriendlyStatus; friendlyLabel: string; studentName?: string; studentId: string;
  handle: { title: string; color: string; coverKey: string | null }; base: { name: string; text: string; style: string; shape: string; engraving: string; color: string } | null;
  quantity: number; pointsTotal: number; captured: boolean; progress: number; remainingMin: number | null; proofKey: string | null; cancelRequested: boolean;
  createdAt: string; queueAhead?: number | null; failureCode?: string | null; reviewRequired: boolean;
}

export const itemName = (t: Pick<TaskView, 'handle' | 'base'>) => `${t.handle.title}${t.base ? ` +「${t.base.text}」` : ''}`;
const STEP_OF: Record<FriendlyStatus, number> = { wait: 0, queue: 1, print: 2, ready: 3, gone: 4, oops: 2, cancelled: 0 };

export function TaskDetail({ practice = false }: { practice?: boolean } = {}) {
  const { id } = useParams();
  const me = useMe();
  const nav = useNavigate();
  const qc = useQueryClient();
  const taskKey = practice ? ['task', 'practice', id] : ['task', id];
  const q = useQuery({ queryKey: taskKey, queryFn: () => api<{ task: TaskView; events: any[]; issues: any[]; pickup: { location: string; hours: string } | null }>(`/tasks/${id}`), refetchInterval: (qq) => (qq.state.data?.task.friendly === 'print' && !practice ? 10_000 : false) });
  const [confirm, setConfirm] = useState(false), [msg, setMsg] = useState<{ ok: boolean; t: string; s?: string } | null>(null), [issue, setIssue] = useState(false), [log, setLog] = useState(false);
  const cancel = useMutation({
    mutationFn: () => api<{ cancelled?: boolean; requested?: boolean }>(`/tasks/${id}/cancel`, { body: {} }),
    onSuccess: (r) => { setConfirm(false); practice ? qc.invalidateQueries({ queryKey: taskKey }) : qc.invalidateQueries(); setMsg(r.cancelled ? { ok: true, t: '取消好了', s: practice ? '练习订单已更新，没有退还真实积分。' : '预留的积分已经退回给学生' } : { ok: true, t: '已经告诉管理员了', s: practice ? '仅更新虚构练习记录，没有发送设备命令。' : '正在打印，管理员会决定停下退分还是打完' }); },
    onError: (e: any) => { setConfirm(false); setMsg({ ok: false, t: '没取消成功', s: e.message }); },
  });
  if (q.isLoading || !q.data) return <div className="ty phone"><Topbar title="打印" /><Loading /></div>;
  const { task: t, pickup, events, issues } = q.data;
  const canCancel = me.role !== 'ADMIN' && ['wait', 'queue'].includes(t.friendly);
  const canRequest = me.role === 'TEACHER' && t.friendly === 'print' && !t.cancelRequested;
  const style = SEAL_STYLES.find((s) => s.id === t.base?.style);

  return (
    <div className="ty phone">
      <Topbar title={`${t.studentName ?? ''}的打印`} onBack={() => nav(-1)} />
      <main className="page" style={{ gap: 18 }}>
        {practice && <section className="card col" aria-label="隔离练习环境" style={{ gap: 8, padding: 14, border: '2px solid #3280a8', background: '#eef8fc' }}><b>练习模式 · 订单反馈</b><p className="note" style={{ margin: 0 }}>这里的订单和操作都是虚构练习数据。反馈与取消申请只保存在浏览器内存，不会影响真实订单或打印机；刷新会重置。</p><Link to="/practice/teacher/tasks" className="note">返回练习订单</Link></section>}
        {t.friendly !== 'cancelled' && t.friendly !== 'oops' && <Steps names={['已兑换', '排队', '打印', '做好了']} cur={STEP_OF[t.friendly]} />}
        <StatusCard t={t} />
        <div className="paper row" style={{ borderRadius: 18, padding: '14px 16px', gap: 14 }}>
          <div style={{ width: 80 }}><HandleImg coverKey={t.handle.coverKey} title={t.handle.title} /></div>
          {t.proofKey ? <img src={fileUrl(t.proofKey)} alt="印章校样" style={{ width: 80, height: 80, objectFit: 'contain' }} /> : null}
          <div className="col" style={{ gap: 4, flex: 1 }}><b style={{ fontSize: 18 }}>{itemName(t)}</b><span className="note" style={{ fontSize: 14 }}>{t.quantity} 套 · {t.pointsTotal} 分{t.captured ? '（已扣）' : '（预留中）'}</span></div>
        </div>
        {t.proofKey && <p className="note" style={{ fontSize: 14 }}>右边是印章的最终校样，盖出来就是这样{style ? `（${style.name}）` : ''}</p>}
        {t.friendly === 'ready' && pickup && <div className="col big" style={{ gap: 6 }}><div className="row"><Icon n="gift" c="#6E6E6E" />放在{pickup.location}</div>{me.role === 'TEACHER' && <span className="note">在「发成品」里点学生名字，当面交给他</span>}</div>}
        {issues.length > 0 && <div className="card col" style={{ padding: 14, gap: 6 }}>{issues.map((i) => <div key={i.id} className="note"><b>{i.reporter}</b> 反馈：{ISSUE_TYPES.find((x) => x.id === i.type)?.label}{i.description ? `，${i.description}` : ''} · {i.status === 'OPEN' ? '管理员处理中' : '已处理'}</div>)}</div>}
        <div className="col" style={{ marginTop: 'auto', alignItems: 'center', gap: 4 }}>
          {me.role === 'TEACHER' && <button className="btn btn-w" style={{ width: '100%' }} onClick={() => setIssue(true)}><Icon n="alert" />有问题？</button>}
          {canCancel && <button className="link" style={{ color: '#6E6E6E' }} onClick={() => setConfirm(true)}>不要了</button>}
          {canRequest && <button className="link" style={{ color: '#6E6E6E' }} onClick={() => setConfirm(true)}>学生不想要了？告诉管理员</button>}
          {t.cancelRequested && <span className="note">已经申请取消，等管理员处理</span>}
          <button className="link" style={{ color: '#6E6E6E', fontSize: 15 }} onClick={() => setLog(true)}>查看记录</button>
        </div>
      </main>
      {confirm && <Modal label="确认取消" onClose={() => setConfirm(false)}>
        <h2 style={{ fontSize: 24, fontWeight: 900 }}>{canRequest ? '告诉管理员不要了？' : '确定不要了吗？'}</h2>
        <p className="big">{canRequest ? practice ? '练习会记录取消申请，不会发送设备指令或退还真实积分。' : '已经在打印了，管理员会决定是停下来退分，还是打完。' : practice ? '练习会取消这条虚构订单，不会退还或修改真实积分。' : `预留的 ${t.pointsTotal} 分会马上退回给${t.studentName ?? '学生'}。`}</p>
        <div className="row"><button className="btn btn-r" style={{ flex: 2 }} disabled={cancel.isPending} onClick={() => cancel.mutate()}>{canRequest ? '告诉管理员' : '不要了'}</button><button className="btn btn-w" style={{ flex: 1 }} onClick={() => setConfirm(false)}>再想想</button></div>
      </Modal>}
      {log && <Modal label="记录" onClose={() => setLog(false)}>
        <h2 style={{ fontSize: 22, fontWeight: 900 }}>记录 · {t.taskNo}</h2>
        <div className="col" style={{ gap: 0 }}>{events.map((e, i) => <div key={i} className="row" style={{ alignItems: 'flex-start', paddingBottom: 12 }}><span className="dot" style={{ width: 14, height: 14, marginTop: 4 }} /><div><b style={{ fontSize: 15 }}>{e.note ?? e.toStatus}</b><div className="note" style={{ fontSize: 13 }}>{timeAgo(e.createdAt)}{e.actorName ? ` · ${e.actorName}` : ''}</div></div></div>)}</div>
        <button className="btn btn-w" onClick={() => setLog(false)}>关上</button>
      </Modal>}
      {issue && <IssueModal taskId={t.id} onClose={() => setIssue(false)} onDone={() => { setIssue(false); qc.invalidateQueries({ queryKey: taskKey }); setMsg({ ok: true, t: '已经告诉管理员了', s: practice ? '仅更新练习记录，不会创建真实工单。' : '处理进展会显示在这里' }); }} />}
      {msg && <Feedback ok={msg.ok} title={msg.t} sub={msg.s} button="知道了" onClose={() => setMsg(null)} />}
    </div>
  );
}

function StatusCard({ t }: { t: TaskView }) {
  if (t.friendly === 'print') return (
    <div style={{ borderRadius: 20, background: '#1A8FD6', boxShadow: '0 4px 0 #136FA8', padding: 20, color: '#fff' }} className="col">
      <div className="row"><Icon n="printer" s={32} /><b style={{ fontSize: 26, fontWeight: 900 }}>{t.status === 'PAUSED' ? '暂停了' : t.status === 'STARTING' ? '马上开始' : '正在打印'}</b><span style={{ marginLeft: 'auto', fontWeight: 900, fontSize: 20 }}>{t.progress}%</span></div>
      <div className="bar" style={{ background: 'rgba(255,255,255,.3)' }}><i style={{ width: `${t.progress}%`, background: '#fff' }} /></div>
      <span style={{ fontWeight: 800, fontSize: 18 }}>{t.remainingMin != null ? `还要 ${t.remainingMin} 分钟` : '打好后会出现在「发成品」里'}</span>
    </div>
  );
  const map: Record<string, { bg: string; fg: string; icon: string; title: string; sub: string }> = {
    wait: { bg: '#FFF0D5', fg: '#9A5200', icon: 'hour', title: '等老师同意', sub: '老师同意后就排队打印' },
    queue: { bg: '#E0F2FD', fg: '#0B66A0', icon: 'list', title: '排队中', sub: t.queueAhead ? `前面还有 ${t.queueAhead} 个` : '马上就轮到了' },
    ready: { bg: '#E3F6DC', fg: '#2B6E1C', icon: 'gift', title: '做好了', sub: '可以交给学生了' },
    gone: { bg: '#EFEDE9', fg: '#5A5A5A', icon: 'check', title: '已交给学生', sub: '' },
    oops: { bg: '#FDE3E1', fg: '#B42A22', icon: 'alert', title: '出了点问题', sub: '管理员在处理' },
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
