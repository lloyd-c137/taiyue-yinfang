// 技术员后台：平台开发者可以接订单和管理设备，并通过同一导航进入管理员工作台。
import { ReactNode, useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useMe, logout } from '../../lib/auth';
import { Avatar, Icon, Loading, Mascot, Modal, Toast, timeAgo } from '../../components/ui';
import { SlideArt, Welcome, useOnboarding } from '../../components/onboarding';

const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => api<any>('/admin/settings') });
const useCounts = () => useQuery({ queryKey: ['orders', 'counts'], queryFn: () => api<{ counts: Record<string, number> }>('/tech/orders?tab=new'), refetchInterval: 30_000 });

export function TechShell({ children }: { children: ReactNode }) {
  const me = useMe(); const ob = useOnboarding(); const nav = useNavigate();
  const s = useSettings(); const c = useCounts();
  const auto = s.data?.printMode === 'AUTO';
  const today = useQuery({ queryKey: ['today'], queryFn: () => api<any>('/admin/today'), enabled: auto, refetchInterval: 30_000 });
  const counts = c.data?.counts ?? {};
  const items: [string, string, string, number?][] = [
    ['/tech', 'list', '订单', (counts.new ?? 0) + (counts.problem ?? 0)],
    ...(auto ? [['/tech/print', 'printer', '自动打印调度'] as [string, string, string]] : []),
    ['/tech/printers', 'wrench', '打印机和网关'], ['/tech/settings', 'gear', '打印设置'], ['/tech/experiments', 'chart', '产品实验'], ['/tech/audit', 'clock', '操作记录'], ['/tech/accounts', 'users', '技术员账号'],
  ];
  return (
    <div className="ty adminshell">
      <aside className="side" aria-label="技术员后台导航">
        <div className="col" style={{ padding: '4px 8px 18px', gap: 2 }}><div className="row" style={{ gap: 10 }}><Mascot s={40} /><b style={{ fontSize: 20, fontWeight: 900, color: '#D23B32' }}>太悦印坊</b></div>
          <span className="pill p-wis" style={{ alignSelf: 'flex-start', marginTop: 6 }}>技术员后台</span></div>
        {items.map(([to, icon, label, badge]) => (
          <NavLink key={to} to={to} end={to === '/tech'} className={({ isActive }) => `nav${isActive ? ' on' : ''}`} style={{ fontSize: 17, height: 54 }}>
            <Icon n={icon} s={26} />{label}{badge ? <span className={`pill ${counts.problem ? 'p-red' : 'p-gold'}`} style={{ marginLeft: 'auto' }}>{badge}</span> : null}
          </NavLink>))}
        <NavLink to="/a" className={({ isActive }) => `nav${isActive ? ' on' : ''}`} style={{ fontSize: 17, height: 54 }}><Icon n="home" s={26} />进入门店后台</NavLink>
        <button className="nav" style={{ marginTop: 'auto', fontSize: 15, height: 46, color: '#6E6E6E', background: 'none', border: 0, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 800 }} onClick={async () => { await ob.reset(); nav('/tech'); }}><Icon n="eye" s={22} />再看一遍新手教程</button>
        <div className="row" style={{ marginTop: 8, padding: '12px 8px 0', borderTop: '2px solid #F1EEE9' }}>
          <Avatar name={me.displayName} s={36} /><NavLink to="/tech/me" style={{ fontSize: 15, flex: 1, fontWeight: 800, color: '#3C3C3C', textDecoration: 'none' }}>{me.displayName}</NavLink>
          <button className="iconbtn" aria-label="退出登录" onClick={logout}><Icon n="logout" s={22} /></button>
        </div>
      </aside>
      <div className="adminmain">
        {auto && today.data && !today.data.gatewayOnline && <div className="card row" style={{ padding: '12px 16px', background: '#FDE3E1', borderColor: '#F4B9B4', color: '#B42A22' }}><Icon n="wifi" /><b>自动打印模式下门店网关没连上：打印发不出去。检查店里那台小电脑的电源和网线。</b></div>}
        <Welcome id="k-welcome" finish={{ primary: '去看订单' }} slides={[
          { art: <SlideArt bg="#fff" fg="#D23B32" />, title: `欢迎，${me.displayName}！`, text: <>这是<b>技术员后台</b>，给平台的开发者用：<br />接订单、手动打印、调试。门店的人看不到这里。</> },
          { art: <SlideArt icon="list" bg="#E0F2FD" fg="#1A8FD6" />, title: '订单：老师兑换后马上出现', text: <>看详情 → 下载模型 → 手动打印 → 点「开始打印」<br />→ 做完点「打好了」，老师就会收到提醒去发给学生。</> },
          { art: <SlideArt icon="alert" bg="#FDE3E1" fg="#D23B32" />, title: '没打好也不怕', text: <>点「没打好」转到「有问题」，<br />可以重打（不再扣分）、退分，或就这样结束。</> },
          { art: <SlideArt icon="wrench" bg="#F1EEE9" fg="#5A5A5A" />, title: '调试', text: <>「打印设置」切换手动 / 自动连打印机；<br />「打印机和网关」「操作记录」用来排查问题。</> },
        ]} />
        {children}
      </div>
    </div>
  );
}

/** 打印方式与开机时间段（门店管理员后台不出现这些） */
export function TechSettings() {
  const qc = useQueryClient();
  const q = useSettings();
  const [s, setS] = useState<any>(null), [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (q.data && !s) setS(q.data); }, [q.data, s]);
  const save = useMutation({ mutationFn: () => api('/admin/settings', { method: 'PUT', body: { printMode: s.printMode, printStartFrom: s.printStartFrom, printStartTo: s.printStartTo } }), onSuccess: () => { setToast('保存好了'); qc.invalidateQueries(); } });
  if (!s) return <Loading />;
  const set = (k: string, v: any) => setS({ ...s, [k]: v });
  return (
    <>
      <h1 style={{ fontSize: 32, fontWeight: 900 }}>打印设置</h1>
      <div className="card col" style={{ padding: 24, maxWidth: 760, gap: 18 }}>
        <b className="big">怎么打印</b>
        <div className="grid2">
          <button className={`choice${s.printMode === 'MANUAL' ? ' on' : ''}`} aria-pressed={s.printMode === 'MANUAL'} onClick={() => set('printMode', 'MANUAL')} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}><b>技术员手动打印</b><span className="note" style={{ fontSize: 14 }}>老师下单后出现在「订单」：看详情、下载模型、手动打印。上传把手不用网关检查</span></button>
          <button className={`choice${s.printMode === 'AUTO' ? ' on' : ''}`} aria-pressed={s.printMode === 'AUTO'} onClick={() => set('printMode', 'AUTO')} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}><b>自动连打印机</b><span className="note" style={{ fontSize: 14 }}>门店网关生成 STL、切片，在「自动打印调度」一键下发到 P2S</span></button>
        </div>
        <label className="row" style={{ flexWrap: 'wrap' }}>自动模式只在 <input className="input" type="time" value={s.printStartFrom} onChange={(e) => set('printStartFrom', e.target.value)} style={{ width: 140 }} aria-label="开始时间" /> 到 <input className="input" type="time" value={s.printStartTo} onChange={(e) => set('printStartTo', e.target.value)} style={{ width: 140 }} aria-label="结束时间" /> 允许开始打印（有人看着）</label>
        <p className="note" style={{ fontSize: 14 }}>无论哪种方式，老师提交订单时就扣学生的分；还没开始做之前取消会退回。</p>
        <button className="btn btn-g" style={{ alignSelf: 'flex-start' }} disabled={save.isPending} onClick={() => save.mutate()}>保存</button>
      </div>
      {toast && <Toast msg={toast} onDone={() => setToast(null)} />}
    </>
  );
}

/** 技术员（平台开发者）账号：门店管理员看不到、也管不了 */
export function TechAccounts() {
  const me = useMe(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ['tech-accounts'], queryFn: () => api<{ items: any[] }>('/tech/accounts') });
  const [add, setAdd] = useState(false), [f, setF] = useState({ login: '', displayName: '' }), [secret, setSecret] = useState<{ login: string; pwd: string } | null>(null), [err, setErr] = useState<string | null>(null);
  const [testRole, setTestRole] = useState<'ADMIN' | 'TEACHER' | 'TECH'>('TEACHER');
  const [testSecret, setTestSecret] = useState<{ login: string; name: string; role: string; pwd: string } | null>(null);
  const create = useMutation({ mutationFn: () => api<{ tempPassword: string }>('/tech/accounts', { body: f }), onSuccess: (r) => { setAdd(false); setSecret({ login: f.login, pwd: r.tempPassword }); setF({ login: '', displayName: '' }); qc.invalidateQueries({ queryKey: ['tech-accounts'] }); }, onError: (e: any) => setErr(e.message) });
  const act = useMutation({ mutationFn: (p: { u: any; a: string }) => api<any>(`/tech/accounts/${p.u.id}/${p.a}`, { method: 'POST' }), onSuccess: (r, p) => { if (r.tempPassword) setSecret({ login: p.u.login, pwd: r.tempPassword }); qc.invalidateQueries({ queryKey: ['tech-accounts'] }); }, onError: (e: any) => setErr(e.message) });
  const createTest = useMutation({ mutationFn: () => api<{ login: string; displayName: string; role: string; tempPassword: string }>('/tech/test-accounts', { method: 'POST', body: { role: testRole } }), onSuccess: (r) => setTestSecret({ login: r.login, name: r.displayName, role: r.role, pwd: r.tempPassword }), onError: (e: any) => setErr(e.message) });
  return (
    <>
      <h1 style={{ fontSize: 32, fontWeight: 900 }}>测试账号</h1>
      <section className="card col" style={{ padding: 20, maxWidth: 760, gap: 14 }}>
        <b className="big">生成测试账号和临时密码</b>
        <p className="note" style={{ margin: 0 }}>账号会创建在当前门店，权限与所选角色相同，可访问或修改真实业务数据。请仅用于受控测试，密码只显示一次。</p>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <label htmlFor="test-account-role">角色</label>
          <select id="test-account-role" className="input" value={testRole} onChange={(e) => setTestRole(e.target.value as typeof testRole)} style={{ width: 200 }}>
            <option value="TEACHER">老师</option><option value="ADMIN">管理员</option><option value="TECH">技术员</option>
          </select>
          <button className="btn btn-g btn-sm" disabled={createTest.isPending} onClick={() => { setErr(null); createTest.mutate(); }}>生成账号</button>
        </div>
        {err && <p className="err">{err}</p>}
      </section>
      <h1 style={{ fontSize: 32, fontWeight: 900, marginTop: 32 }}>技术员账号</h1>
      <div className="spread"><p className="note">管理当前门店内的技术员账号。</p><button className="btn btn-g btn-sm" onClick={() => { setErr(null); setAdd(true); }}><Icon n="plus" w={3} />加一个技术员</button></div>
      <p className="note">技术员是平台的开发者，用这个后台接订单、调试。技术员是平台 root：能进门店后台做任何事，门店管理员的「账号」里看不到这些账号。</p>
      {!q.data ? <Loading /> : <div className="card" style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>名字</th><th>账号</th><th>状态</th><th>最近登录</th><th /></tr></thead><tbody>
        {q.data.items.map((u) => <tr key={u.id}><td><span className="row"><Avatar name={u.name} s={32} />{u.name}{u.id === me.id ? <span className="note">（我）</span> : null}</span></td><td>{u.login}</td>
          <td>{u.status === 'ACTIVE' ? <span className="pill p-bam">在用</span> : <span className="pill p-gray">已停用</span>}</td><td className="muted">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : u.mustChange ? '还没登录过' : '—'}</td>
          <td className="row" style={{ gap: 6 }}>{u.id !== me.id && <><button className="btn btn-w btn-sm" onClick={() => act.mutate({ u, a: 'reset' })}>重置密码</button>{u.status === 'ACTIVE' ? <button className="btn btn-wr btn-sm" onClick={() => act.mutate({ u, a: 'disable' })}>停用</button> : <button className="btn btn-b btn-sm" onClick={() => act.mutate({ u, a: 'enable' })}>恢复</button>}</>}</td></tr>)}
      </tbody></table></div>}
      {err && <p className="err">{err}</p>}
      {add && <Modal label="加一个技术员" onClose={() => setAdd(false)}>
        <h2 style={{ fontSize: 24, fontWeight: 900 }}>加一个技术员</h2>
        <div className="field"><label htmlFor="tn">名字</label><input id="tn" className="input" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></div>
        <div className="field"><label htmlFor="tl">账号（字母、数字）</label><input id="tl" className="input" value={f.login} onChange={(e) => setF({ ...f, login: e.target.value.trim() })} /></div>
        {err && <p className="err">{err}</p>}
        <button className="btn btn-g" disabled={!f.login || !f.displayName || create.isPending} onClick={() => create.mutate()}>建好账号</button>
      </Modal>}
      {secret && <Modal label="临时密码" onClose={() => setSecret(null)}>
        <h2 style={{ fontSize: 22, fontWeight: 900 }}>临时密码（只显示这一次）</h2>
        <p>账号 <b>{secret.login}</b> · 临时密码 <code style={{ fontSize: 18, background: '#F8F6F2', padding: '4px 8px', borderRadius: 8 }}>{secret.pwd}</code></p>
        <p className="note">密码只显示这一次，请妥善保存并交给账号使用者。</p>
        <button className="btn btn-g" onClick={() => setSecret(null)}>记下了</button>
      </Modal>}
      {testSecret && <Modal label="测试账号临时密码" onClose={() => setTestSecret(null)}>
        <h2 style={{ fontSize: 22, fontWeight: 900 }}>测试账号已生成</h2>
        <p>{testSecret.name}（{testSecret.role === 'ADMIN' ? '管理员' : testSecret.role === 'TEACHER' ? '老师' : '技术员'}）</p>
        <p>账号 <b>{testSecret.login}</b></p>
        <p>临时密码 <code style={{ fontSize: 18, background: '#F8F6F2', padding: '4px 8px', borderRadius: 8 }}>{testSecret.pwd}</code></p>
        <p className="note">密码只显示这一次。请妥善保存并交给测试人员。</p>
        <button className="btn btn-g" onClick={() => setTestSecret(null)}>记下了</button>
      </Modal>}
    </>
  );
}
