import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useMe, logout } from '../../lib/auth';
import { BrandBar, Coin, Empty, FriendlyPill, HandleImg, Icon, Loading, Tabbar, Topbar, timeAgo, useCountUp } from '../../components/ui';
import { TaskView, itemName } from '../shared/TaskDetail';

export const STUDENT_TABS = [
  { to: '/s', icon: 'home', label: '首页', end: true }, { to: '/s/make', icon: 'plus', label: '做一个' },
  { to: '/s/tasks', icon: 'printer', label: '我的打印' }, { to: '/s/points', icon: 'coins', label: '积分' },
];

function PointsChip() {
  const me = useMe();
  const v = useCountUp(me.wallet?.available ?? 0);
  return <Link to="/s/points" className="pill p-gold" style={{ height: 40, fontSize: 17, textDecoration: 'none' }} aria-label={`我的积分 ${v} 分`}><Coin s={22} />{v} 分</Link>;
}

export const useMyTasks = () => useQuery({ queryKey: ['tasks', 'mine'], queryFn: () => api<{ items: TaskView[] }>('/tasks?limit=50') });

export function StudentHome() {
  const me = useMe();
  const nav = useNavigate();
  const q = useMyTasks();
  const active = (q.data?.items ?? []).filter((t) => ['ready', 'print', 'queue', 'wait', 'oops'].includes(t.friendly));
  const [first, ...rest] = active;
  return (
    <div className="ty phone">
      <BrandBar right={<PointsChip />} />
      <main className="page">
        <h1 style={{ fontSize: 26, fontWeight: 900 }}>{me.displayName}，你好！</h1>
        {q.isLoading ? <Loading /> : !first ? <Empty text="还没有在做的东西，做一个吧！" /> : (
          <Link to={`/s/tasks/${first.id}`} className="card col" style={{ padding: 18, textDecoration: 'none', color: '#3C3C3C', borderColor: first.friendly === 'ready' ? '#BFE6B2' : '#B5DDF6' }}>
            <div className="row" style={{ gap: 14 }}><div style={{ width: 76 }}><HandleImg coverKey={first.handle.coverKey} title={first.handle.title} /></div>
              <div className="col" style={{ gap: 8 }}><b style={{ fontSize: 19 }}>{itemName(first)}</b><FriendlyPill f={first.friendly} /></div></div>
            {first.friendly === 'print' && <div className="bar sky"><i style={{ width: `${first.progress}%` }} /></div>}
            <span className="big" style={{ color: first.friendly === 'ready' ? '#2B6E1C' : '#0B66A0' }}>
              {first.friendly === 'ready' ? '可以取了，点这里看取件码' : first.friendly === 'print' ? (first.remainingMin != null ? `还要 ${first.remainingMin} 分钟，好了会通知你` : '正在打印') : first.friendly === 'wait' ? '等老师同意' : first.friendly === 'oops' ? '出了点问题，老师在处理' : '排队中，轮到了会开始打印'}
            </span>
          </Link>
        )}
        {rest.slice(0, 3).map((t) => (
          <Link key={t.id} to={`/s/tasks/${t.id}`} className="card row" style={{ padding: '14px 16px', textDecoration: 'none', color: '#3C3C3C' }}>
            <div style={{ width: 52 }}><HandleImg coverKey={t.handle.coverKey} title={t.handle.title} /></div><b style={{ flex: 1, fontSize: 17 }}>{itemName(t)}</b><FriendlyPill f={t.friendly} /></Link>
        ))}
        <div style={{ marginTop: 'auto' }}><button className="btn btn-p" style={{ width: '100%', minHeight: 64, fontSize: 20 }} onClick={() => nav('/s/make')}><Icon n="plus" s={26} w={3} />做一个新的</button></div>
      </main>
      <Tabbar items={STUDENT_TABS} />
    </div>
  );
}

export function MyTasks() {
  const q = useMyTasks();
  return (
    <div className="ty phone">
      <BrandBar right={<PointsChip />} />
      <main className="page">
        <h1 style={{ fontSize: 26, fontWeight: 900 }}>我的打印</h1>
        {q.isLoading ? <Loading /> : !q.data?.items.length ? <Empty text="还没有打印过" action={<Link to="/s/make" className="btn btn-p">做一个</Link>} /> :
          q.data.items.map((t) => (
            <Link key={t.id} to={`/s/tasks/${t.id}`} className="card row" style={{ padding: '14px 16px', textDecoration: 'none', color: '#3C3C3C' }}>
              <div style={{ width: 56 }}><HandleImg coverKey={t.handle.coverKey} title={t.handle.title} /></div>
              <div className="col" style={{ flex: 1, gap: 4 }}><b style={{ fontSize: 17 }}>{itemName(t)}</b><span className="note" style={{ fontSize: 14 }}>{timeAgo(t.createdAt)}</span></div>
              <FriendlyPill f={t.friendly} /></Link>
          ))}
      </main>
      <Tabbar items={STUDENT_TABS} />
    </div>
  );
}

export function MyPoints() {
  const me = useMe();
  const q = useQuery({ queryKey: ['wallet'], queryFn: () => api<{ balance: number; held: number; available: number; items: any[] }>('/wallet') });
  const v = useCountUp(q.data?.available ?? me.wallet?.available ?? 0);
  const label = (l: any) => {
    if (l.kind === 'GRANT' || l.kind === 'DEDUCT') return `${l.actorName ?? '老师'}：${l.reason ?? ''}`;
    return (l.reason ?? '').replace(/^预留：/, '');
  };
  const color = (l: any) => (l.kind === 'HOLD' || l.kind === 'RELEASE' ? '#9A5200' : l.amount >= 0 ? '#2B6E1C' : '#B42A22');
  return (
    <div className="ty phone">
      <BrandBar right={<Link to="/s/me" className="link">我的账号</Link>} />
      <main className="page" style={{ gap: 12 }}>
        <div className="col" style={{ alignItems: 'center', gap: 6, padding: '10px 0' }}><Coin s={64} /><b style={{ fontSize: 48, fontWeight: 900, lineHeight: 1 }} aria-live="polite">{v} 分</b>
          {(q.data?.held ?? 0) > 0 && <span className="note">另外有 {q.data!.held} 分留给正在做的东西</span>}</div>
        {q.isLoading ? <Loading /> : q.data!.items.length === 0 ? <Empty text="还没有积分记录，好好写字，老师会给你加分！" /> :
          <div className="col" style={{ gap: 0 }}>{q.data!.items.map((l) => (
            <div key={l.id} className="row" style={{ minHeight: 66, borderBottom: '2px solid #F1EEE9' }}>
              <div className="col" style={{ flex: 1, gap: 2 }}><b style={{ fontSize: 17 }}>{label(l)}</b><span className="note" style={{ fontSize: 14 }}>{timeAgo(l.createdAt)}{l.kind === 'HOLD' ? ' · 开始打印时才扣' : ''}</span></div>
              <b style={{ fontSize: 20, color: color(l) }}>{l.kind === 'HOLD' ? `预留 ${l.amount}` : l.kind === 'RELEASE' ? `退回 ${Math.abs(l.amount)}` : `${l.amount > 0 ? '+' : l.amount < 0 ? '−' : ''}${Math.abs(l.amount)}`}</b></div>
          ))}</div>}
      </main>
      <Tabbar items={STUDENT_TABS} />
    </div>
  );
}

export function Account({ home }: { home: string }) {
  const me = useMe();
  const nav = useNavigate();
  return (
    <div className="ty phone">
      <Topbar title="我的账号" onBack={() => nav(home)} />
      <main className="page">
        <div className="card col" style={{ padding: 18, gap: 6 }}><b style={{ fontSize: 22 }}>{me.displayName}</b><span className="note">账号：{me.login}{me.classes.length ? ` · ${me.classes.map((c) => c.name).join('、')}` : ''}</span></div>
        <Link to={`${home}/me/password`} className="btn btn-w">改密码</Link>
        <SoundToggle />
        <button className="btn btn-wr" onClick={logout}><Icon n="logout" />退出登录</button>
      </main>
    </div>
  );
}

function SoundToggle() {
  const on = localStorage.getItem('taiyue.sound') === '1';
  return <button className="btn btn-w" onClick={() => { localStorage.setItem('taiyue.sound', on ? '0' : '1'); location.reload(); }}>{on ? '关掉提示音' : '打开提示音'}</button>;
}
