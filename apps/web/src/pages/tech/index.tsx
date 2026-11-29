// 统一技术员控制台：导出 ConsoleShell（合并原双状态）、打印设置、技术员账号、功能开关与实验数据记录
import { ReactNode, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { Avatar, Icon, Loading, Modal, Toast, timeAgo } from '../../components/ui';
import { ConsoleShell } from '../../components/ConsoleShell';
export { ModuleToggles } from './ModuleToggles';
export { ExperimentLogs } from './ExperimentLogs';
export { PosterLibrary } from './PosterLibrary';

const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => api<any>('/admin/settings') });

export function TechShell({ children }: { children: ReactNode }) {
  return <ConsoleShell>{children}</ConsoleShell>;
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
  const create = useMutation({ mutationFn: () => api<{ tempPassword: string }>('/tech/accounts', { body: f }), onSuccess: (r) => { setAdd(false); setSecret({ login: f.login, pwd: r.tempPassword }); setF({ login: '', displayName: '' }); qc.invalidateQueries({ queryKey: ['tech-accounts'] }); }, onError: (e: any) => setErr(e.message) });
  const act = useMutation({ mutationFn: (p: { u: any; a: string }) => api<any>(`/tech/accounts/${p.u.id}/${p.a}`, { method: 'POST' }), onSuccess: (r, p) => { if (r.tempPassword) setSecret({ login: p.u.login, pwd: r.tempPassword }); qc.invalidateQueries({ queryKey: ['tech-accounts'] }); }, onError: (e: any) => setErr(e.message) });
  return (
    <>
      <div className="spread"><h1 style={{ fontSize: 32, fontWeight: 900 }}>技术员账号</h1><button className="btn btn-g btn-sm" onClick={() => { setErr(null); setAdd(true); }}><Icon n="plus" w={3} />加一个技术员</button></div>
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
        <p className="note">发给本人即可直接登录使用。</p>
        <button className="btn btn-g" onClick={() => setSecret(null)}>记下了</button>
      </Modal>}
    </>
  );
}
