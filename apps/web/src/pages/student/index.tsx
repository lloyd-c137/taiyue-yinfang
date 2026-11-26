import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useMe, logout } from '../../lib/auth';
import { BrandBar, Coin, Empty, HandleImg, Icon, Loading, Tabbar, Topbar, timeAgo, useCountUp } from '../../components/ui';
import { TaskView, itemName } from '../shared/TaskDetail';

export const STUDENT_TABS = [
  { to: '/s/mall', icon: 'grid', label: '印章商城' }, { to: '/s/tasks', icon: 'seal', label: '已兑换', end: true }, { to: '/s/points', icon: 'user', label: '我的' },
];

function PointsChip() {
  const me = useMe();
  const v = useCountUp(me.wallet?.available ?? 0);
  return <Link to="/s/points" className="pill p-gold" style={{ height: 40, fontSize: 17, textDecoration: 'none' }} aria-label={`我的积分 ${v} 分`}><Coin s={22} />{v} 分</Link>;
}

export const useMyTasks = () => useQuery({ queryKey: ['tasks', 'mine'], queryFn: () => api<{ items: TaskView[] }>('/tasks?limit=200') });

export function Mall() {
  const qc = useQueryClient();
  const [category, setCategory] = useState('全部');
  const [showFavorites, setShowFavorites] = useState(false);
  const models = useQuery({ queryKey: ['models'], queryFn: () => api<{ items: { id: string; title: string; category: string; coverKey: string | null; price: number }[] }>('/models') });
  const favorites = useQuery({ queryKey: ['favorites'], queryFn: () => api<{ ids: string[] }>('/favorites') });
  const favoriteIds = new Set(favorites.data?.ids ?? []);
  const saveFavorite = useMutation({
    mutationFn: ({ id, saved }: { id: string; saved: boolean }) => api(`/favorites/${id}`, { method: saved ? 'DELETE' : 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['favorites'] }),
  });
  const items = (models.data?.items ?? []).filter((m) => (category === '全部' || m.category === category) && (!showFavorites || favoriteIds.has(m.id)));
  return (
    <div className="ty phone">
      <BrandBar right={<PointsChip />} />
      <main className="page" style={{ gap: 14 }}>
        <div className="spread"><h1 style={{ fontSize: 26, fontWeight: 900, margin: 0 }}>印章商城</h1><button className="link" onClick={() => setShowFavorites(!showFavorites)} aria-pressed={showFavorites}>{showFavorites ? '全部印章' : `我的收藏${favoriteIds.size ? ` · ${favoriteIds.size}` : ''}`}</button></div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>{['全部', '动物', '交通', '经典'].map((c) => <button key={c} className={`chip${category === c ? ' on' : ''}`} onClick={() => setCategory(c)} aria-pressed={category === c}>{c}</button>)}</div>
        {models.isLoading || favorites.isLoading ? <Loading /> : !items.length ? <Empty text={showFavorites ? '还没有收藏印章' : '商城暂时没有上架印章'} /> : (
          <div className="grid2">
            {items.map((m) => {
              const saved = favoriteIds.has(m.id);
              return <article key={m.id} className="card col" style={{ padding: 12, gap: 8 }}>
                <HandleImg coverKey={m.coverKey} title={m.title} />
                <b style={{ fontSize: 17 }}>{m.title}</b>
                <div className="spread"><span className="note">{m.category}</span><span className="coin"><Coin s={18} />{m.price} 分</span></div>
                <button className={saved ? 'btn btn-w' : 'btn btn-p'} disabled={saveFavorite.isPending} aria-pressed={saved} onClick={() => saveFavorite.mutate({ id: m.id, saved })}>{saved ? '已收藏' : '收藏'}</button>
              </article>;
            })}
          </div>
        )}
        <p className="note" style={{ marginTop: 'auto', textAlign: 'center' }}>这里可以浏览和收藏印章，查看积分与已兑换记录请使用下方导航。</p>
      </main>
      <Tabbar items={STUDENT_TABS} />
    </div>
  );
}

export function MyTasks() {
  const q = useMyTasks();
  const redeemed = q.data?.items.filter((t) => t.fulfillmentType === 'STOCK') ?? [];
  return (
    <div className="ty phone">
      <BrandBar right={<PointsChip />} />
      <main className="page">
        <h1 style={{ fontSize: 26, fontWeight: 900 }}>已兑换印章</h1>
        {q.isLoading ? <Loading /> : !redeemed.length ? <Empty text="还没有兑换过印章" /> :
          redeemed.map((t) => (
            <Link key={t.id} to={`/s/tasks/${t.id}`} className="card row" style={{ padding: '14px 16px', textDecoration: 'none', color: '#3C3C3C' }}>
              <div style={{ width: 56 }}><HandleImg coverKey={t.handle.coverKey} title={t.handle.title} /></div>
              <div className="col" style={{ flex: 1, gap: 4 }}><b style={{ fontSize: 17 }}>{itemName(t)}</b><span className="note" style={{ fontSize: 14 }}>{timeAgo(t.createdAt)}</span></div>
              <span className="note" style={{ fontSize: 14 }}>{t.friendlyLabel}</span></Link>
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
        <h1 style={{ fontSize: 26, fontWeight: 900, margin: 0 }}>我的</h1>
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
