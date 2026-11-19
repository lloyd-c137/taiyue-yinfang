import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api, ApiErr } from '../lib/api';
import { useAuth, logout } from '../lib/auth';
import { Feedback, Icon, Mascot } from '../components/ui';

function useShake(): [string, () => void] {
  const [k, setK] = useState(false);
  return [k ? 'a-shake' : '', () => { setK(false); requestAnimationFrame(() => setK(true)); setTimeout(() => setK(false), 500); }];
}

export function Login() {
  const { refresh } = useAuth();
  const [login, setLogin] = useState(''), [pwd, setPwd] = useState(''), [show, setShow] = useState(false);
  const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [shake, doShake] = useShake();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!login || !pwd) { setErr('请填写账号和密码'); doShake(); return; }
    setBusy(true);
    try { await api('/auth/login', { body: { login: login.trim(), password: pwd }, idem: false }); refresh(); }
    catch (e) { setErr((e as ApiErr).message); doShake(); }
    finally { setBusy(false); }
  };
  return (
    <div className="ty phone">
      <main className="page" style={{ alignItems: 'center', paddingTop: 56, gap: 22 }}>
        <Mascot s={132} mood="open" prop="wave" />
        <h1 style={{ fontSize: 28, fontWeight: 900, textAlign: 'center' }}>太悦印坊 · 老师登录</h1>
        <form onSubmit={submit} className={`col ${shake}`} style={{ width: '100%', gap: 16, marginTop: 8 }}>
          <div className="field"><label htmlFor="acc" style={{ fontSize: 16 }}>账号</label>
            <input id="acc" className={`input${err ? ' bad' : ''}`} autoComplete="username" autoCapitalize="none" value={login} onChange={(e) => setLogin(e.target.value)} /></div>
          <div className="field"><label htmlFor="pwd" style={{ fontSize: 16 }}>密码</label>
            <div style={{ position: 'relative' }}>
              <input id="pwd" className={`input${err ? ' bad' : ''}`} type={show ? 'text' : 'password'} autoComplete="current-password" value={pwd} onChange={(e) => setPwd(e.target.value)} style={{ paddingRight: 96 }} />
              <button type="button" className="link" style={{ position: 'absolute', right: 10, top: 4 }} onClick={() => setShow(!show)} aria-pressed={show}><Icon n="eye" s={22} />{show ? '隐藏' : '显示'}</button>
            </div></div>
          <button className="btn btn-g" style={{ marginTop: 10 }} disabled={busy}>{busy ? '正在登录…' : '登录'}</button>
        </form>
        <div className="col" style={{ marginTop: 'auto', gap: 6, alignItems: 'center' }}>
          <p className="note" style={{ textAlign: 'center' }}>老师和管理员在这里登录 · 忘记密码找管理员重置</p>
          <p className="note" style={{ textAlign: 'center', fontSize: 15 }}>同学们不用登录，想兑换模型请找老师</p>
        </div>
      </main>
      {err && <Feedback ok={false} title="没登录成功" sub={err} button="知道了" onClose={() => setErr(null)} />}
    </div>
  );
}

export function Mfa({ mode }: { mode: 'verify' | 'setup' }) {
  const { refresh } = useAuth();
  const [code, setCode] = useState(''), [err, setErr] = useState<string | null>(null), [qr, setQr] = useState<string | null>(null), [secret, setSecret] = useState('');
  const [shake, doShake] = useShake();
  useEffect(() => {
    if (mode !== 'setup') return;
    api<{ secret: string; uri: string }>('/auth/mfa/setup').then(async (r) => { setSecret(r.secret); setQr(await QRCode.toDataURL(r.uri, { width: 220, margin: 1 })); }).catch((e) => setErr(e.message));
  }, [mode]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api('/auth/mfa', { body: { code }, idem: false }); refresh(); }
    catch (e) { setErr((e as ApiErr).message); setCode(''); doShake(); }
  };
  return (
    <div className="ty phone">
      <main className="page" style={{ alignItems: 'center', paddingTop: 40 }}>
        <Mascot s={96} />
        <h1 style={{ fontSize: 26, fontWeight: 900, textAlign: 'center' }}>{mode === 'setup' ? '先绑定手机验证器' : '输入 6 位验证码'}</h1>
        {mode === 'setup' && <>
          <p className="note" style={{ textAlign: 'center' }}>用手机上的验证器 App（如 Google Authenticator、微软验证器）扫这个码</p>
          {qr && <img src={qr} alt="验证器二维码" style={{ width: 220, height: 220 }} />}
          {secret && <p className="note" style={{ fontSize: 13, wordBreak: 'break-all', textAlign: 'center' }}>扫不了？手动输入：{secret}</p>}
        </>}
        <form onSubmit={submit} className={`col ${shake}`} style={{ width: '100%' }}>
          <label htmlFor="code" className="sr">验证码</label>
          <input id="code" className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            style={{ textAlign: 'center', fontSize: 32, letterSpacing: 12, height: 68, fontVariantNumeric: 'tabular-nums' }} autoFocus />
          <button className="btn btn-g" disabled={code.length !== 6}>确认</button>
          <button type="button" className="link" style={{ alignSelf: 'center', color: '#6E6E6E' }} onClick={logout}>换个账号</button>
        </form>
      </main>
      {err && <Feedback ok={false} title="验证码不对" sub={err} button="再试一次" onClose={() => setErr(null)} />}
    </div>
  );
}

export function ChangePassword({ first = true, onDone }: { first?: boolean; onDone?: () => void }) {
  const { refresh, me } = useAuth();
  const [oldP, setOld] = useState(''), [p1, setP1] = useState(''), [p2, setP2] = useState('');
  const [err, setErr] = useState<string | null>(null), [ok, setOk] = useState(false);
  const min = me?.role === 'ADMIN' ? 10 : 8;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (p1.length < min) return setErr(`新密码至少 ${min} 位`);
    if (p1 !== p2) return setErr('两次输入的新密码不一样');
    try { await api('/auth/password', { body: { oldPassword: oldP, newPassword: p1 }, idem: false }); setOk(true); }
    catch (e) { setErr((e as ApiErr).message); }
  };
  return (
    <div className="ty phone">
      <main className="page" style={{ alignItems: 'center', paddingTop: 40 }}>
        <Mascot s={96} mood="open" />
        <h1 style={{ fontSize: 26, fontWeight: 900, textAlign: 'center' }}>{first ? '第一次登录，换个新密码' : '改密码'}</h1>
        <p className="note" style={{ textAlign: 'center' }}>新密码至少 {min} 位，只有你自己知道</p>
        <form onSubmit={submit} className="col" style={{ width: '100%', gap: 14 }}>
          <div className="field"><label htmlFor="o">{first ? '老师给你的临时密码' : '原来的密码'}</label><input id="o" className="input" type="password" autoComplete="current-password" value={oldP} onChange={(e) => setOld(e.target.value)} /></div>
          <div className="field"><label htmlFor="n1">新密码</label><input id="n1" className="input" type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} /></div>
          <div className="field"><label htmlFor="n2">再输一次新密码</label><input id="n2" className="input" type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} /></div>
          <button className="btn btn-g" disabled={!oldP || !p1 || !p2}>换好了</button>
          {first && <button type="button" className="link" style={{ alignSelf: 'center', color: '#6E6E6E' }} onClick={logout}>换个账号</button>}
        </form>
      </main>
      {err && <Feedback ok={false} title="没改成功" sub={err} button="知道了" onClose={() => setErr(null)} />}
      {ok && <Feedback ok title="新密码设置好了" button="继续" onClose={() => { refresh(); onDone?.(); }} />}
    </div>
  );
}
