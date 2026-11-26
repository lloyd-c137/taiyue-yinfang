import { Link, useNavigate } from 'react-router-dom';
import { useMe, logout } from '../../lib/auth';
import { Icon, Topbar } from '../../components/ui';
import { useOnboarding } from '../../components/onboarding';

export function Account({ home }: { home: string }) {
  const me = useMe();
  const nav = useNavigate();
  const ob = useOnboarding();
  return (
    <div className="ty phone">
      <Topbar title="我的账号" onBack={() => nav(home)} />
      <main className="page">
        <div className="card col" style={{ padding: 18, gap: 6 }}><b style={{ fontSize: 22 }}>{me.displayName}</b><span className="note">账号：{me.login}{me.classes.length ? ` · ${me.classes.map((c) => c.name).join('、')}` : ''}</span></div>
        <Link to={`${home}/me/password`} className="btn btn-w">改密码</Link>
        <button className="btn btn-w" onClick={async () => { await ob.reset(); nav(home); }}><Icon n="eye" />再看一遍新手教程</button>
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
