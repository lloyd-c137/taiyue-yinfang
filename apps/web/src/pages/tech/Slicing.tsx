import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { Icon, Loading } from '../../components/ui';

type Context = {
  models: { id: string; title: string; sourceKey: string; sourceSize: number; extension: string }[];
  gateways: { id: string; name: string; online: boolean; slicerAvailable: boolean; profiles: { id: string; label: string; filaments: { id: string; label: string }[] }[] }[];
  jobs: { id: string; modelId: string; modelTitle: string; gatewayId: string; gatewayName: string; nozzleId: string; filamentId: string; status: string; outputSize: number | null; errorCode: string | null; createdAt: string; completedAt: string | null; metadata: any }[];
};

const statusLabel: Record<string, string> = { QUEUED: '等待网关', RUNNING: '本机切片中', DONE: '已完成', FAILED: '失败', UNKNOWN: '结果待核实' };
const jobErrorMessage: Record<string, string> = {
  SLICER_EXECUTION_FAILED: '切片器未能处理此模型，请检查模型或切片配置后重试。',
  SLICER_TIMEOUT: '本地切片超时，任务已停止；请检查模型后重试。',
  SLICER_BUSY: '网关正在处理其他切片任务，请稍后重试。',
  SLICER_SOURCE_UNAVAILABLE: '网关无法读取源模型，请联系管理员检查模型文件。',
  SLICER_SOURCE_HASH_MISMATCH: '源模型校验未通过，任务已停止；请联系管理员检查模型文件。',
  SLICER_UPLOAD_FAILED: '网关未能上传切片结果，请检查网络后重试。',
  SLICER_RESULT_INVALID: '切片文件校验未通过，未提供下载；请重新切片或联系技术支持。',
  SLICER_FAILED: '切片任务未能完成，请检查网关后重试。',
};
const formatSize = (size?: number | null) => size == null ? '—' : size < 1024 * 1024 ? `${Math.ceil(size / 1024)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;

export function Slicing() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['model-slicing'], queryFn: () => api<Context>('/tech/slicing/context'), refetchInterval: (query) => query.state.data?.jobs.some((j) => ['QUEUED', 'RUNNING'].includes(j.status)) ? 3000 : 15000 });
  const [modelId, setModelId] = useState(''), [gatewayId, setGatewayId] = useState(''), [nozzleId, setNozzleId] = useState(''), [filamentId, setFilamentId] = useState(''), [error, setError] = useState('');
  const models = q.data?.models ?? [], gateways = q.data?.gateways ?? [];
  const model = models.find((item) => item.id === modelId);
  const gateway = gateways.find((item) => item.id === gatewayId);
  const profile = gateway?.profiles.find((item) => item.id === nozzleId);
  const eligibleGateways = useMemo(() => gateways.filter((item) => item.online && item.slicerAvailable), [gateways]);
  const create = useMutation({
    mutationFn: () => api<{ id: string; status: string }>('/tech/slicing/jobs', { body: { modelId, gatewayId, nozzleId, filamentId } }),
    onSuccess: () => { setError(''); void qc.invalidateQueries({ queryKey: ['model-slicing'] }); },
    onError: (e: Error) => setError(e.message),
  });
  const setGateway = (value: string) => { setGatewayId(value); setNozzleId(''); setFilamentId(''); };
  const setNozzle = (value: string) => { setNozzleId(value); setFilamentId(''); };

  if (!q.data) return <Loading />;
  return <>
    <h1 style={{ fontSize: 32, fontWeight: 900 }}>本地切片</h1>
    <p className="note">使用本店在线网关上的 Bambu Studio 和 P2S 配置生成切片文件。任务会校验源文件哈希和输出 3MF；这里不会启动打印。</p>
    <section className="card col" aria-label="创建本地切片任务" style={{ maxWidth: 900, padding: 24, gap: 18 }}>
      <b className="big">新建切片任务</b>
      {models.length ? <label className="field">源模型
        <select className="input" value={modelId} onChange={(e) => setModelId(e.target.value)}>
          <option value="">选择本店已验证的源模型</option>
          {models.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.extension} · {formatSize(item.sourceSize)}</option>)}
        </select>
      </label> : <p className="note">当前没有符合大小和文件校验条件的源 STL / 3MF。</p>}
      <label className="field">执行网关
        <select className="input" value={gatewayId} onChange={(e) => setGateway(e.target.value)}>
          <option value="">选择在线且已检测到切片器的网关</option>
          {eligibleGateways.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {gateway && !eligibleGateways.includes(gateway) && <p className="note">所选网关当前不可用，请重新选择在线且已检测到切片器的网关。</p>}
      <div className="grid2">
        <label className="field">喷嘴
          <select className="input" value={nozzleId} onChange={(e) => setNozzle(e.target.value)}>
            <option value="">选择已安装配置</option>{gateway?.profiles.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="field">材料
          <select className="input" value={filamentId} onChange={(e) => setFilamentId(e.target.value)} disabled={!profile}>
            <option value="">选择材料配置</option>{profile?.filaments.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
      </div>
      {model && <p className="note">文件：{model.sourceKey} · {formatSize(model.sourceSize)}。网关会重新计算 SHA-256；服务器只接受与 P2S 型号匹配且通过 3MF 解析的输出。</p>}
      {error && <p className="err" role="alert">{error}</p>}
      <button className="btn btn-g" disabled={!modelId || !gateway || !gateway.online || !gateway.slicerAvailable || !nozzleId || !filamentId || create.isPending} onClick={() => create.mutate()}>
        <Icon n="printer" />{create.isPending ? '正在提交…' : '提交切片任务'}
      </button>
      {!eligibleGateways.length && <p className="note">没有可用网关。请先安装并启动新版 Node Connector，在打印机和网关页面完成连接。</p>}
    </section>

    <section className="col" style={{ marginTop: 28, gap: 12 }}>
      <h2 style={{ fontSize: 24, fontWeight: 900 }}>最近任务</h2>
      {!q.data.jobs.length ? <div className="card note" style={{ padding: 20 }}>还没有本地切片任务。</div> : q.data.jobs.map((job) => <article className="card spread" key={job.id} style={{ padding: 18, gap: 16, flexWrap: 'wrap' }}>
        <div className="col" style={{ gap: 4, minWidth: 240 }}><b>{job.modelTitle}</b><span className="note">{job.gatewayName} · {job.nozzleId} mm · {job.filamentId.replace(/\.json$/i, '')}</span><span className="note">{new Date(job.createdAt).toLocaleString('zh-CN')}</span></div>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <span className={`pill ${job.status === 'DONE' ? 'p-bam' : job.status === 'FAILED' ? 'p-red' : 'p-gray'}`}>{statusLabel[job.status] ?? job.status}</span>
          {job.status === 'DONE' && <span className="note">{formatSize(job.outputSize)} · {job.metadata?.plates?.length ?? 0} 个 Plate</span>}
          {job.errorCode && <span className="note">{jobErrorMessage[job.errorCode] ?? '切片任务未能完成，请检查网关状态或联系技术支持。'}</span>}
          {job.status === 'DONE' && <a className="btn btn-b btn-sm" href={`/api/v1/tech/slicing/jobs/${encodeURIComponent(job.id)}/file`}>下载切片文件</a>}
        </div>
      </article>)}
    </section>
  </>;
}
