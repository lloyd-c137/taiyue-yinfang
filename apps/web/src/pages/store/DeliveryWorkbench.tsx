import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, fileUrl } from '../../lib/api';
import { Avatar, Empty, FriendlyPill, HandleImg, Icon, Loading, Toast, timeAgo } from '../../components/ui';
import { itemName } from '../shared/TaskDetail';

type DeliveryTab = 'ready' | 'making' | 'all';

/**
 * 统一「订单与发放」工作台（周老师 + 老师共用）
 * 合并原先分散的「进度查询」「发成品」「问题反馈」，1 次点击即可完成成品交付
 */
export function DeliveryWorkbench() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<DeliveryTab>('ready');
  const [kw, setKw] = useState('');
  const [toast, setToast] = useState<{ m: string; ok: boolean } | null>(null);

  const statusParam = tab === 'ready' ? 'COMPLETED' : tab === 'making' ? 'QUEUED,PREPARING,READY,STARTING,PRINTING,PAUSED' : '';
  const q = useQuery({
    queryKey: ['tasks', 'delivery', tab, kw],
    queryFn: () => api<{ items: any[] }>(`/tasks?${new URLSearchParams({ limit: '100', ...(statusParam ? { status: statusParam } : {}), ...(kw.trim() ? { q: kw.trim() } : {}) })}`),
    refetchInterval: 20_000,
  });

  const confirm = useMutation({
    mutationFn: (t: any) => api('/pickups/confirm', { body: { taskIds: [t.id] } }),
    onSuccess: (_, t) => {
      setToast({ m: `已确认将「${itemName(t)}」交给 ${t.studentName}`, ok: true });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['today'] });
    },
    onError: (e: any) => setToast({ m: e.message || '发放失败', ok: false }),
  });

  const items = q.data?.items ?? [];

  return (
    <div className="col" style={{ gap: 20 }}>
      <div className="spread" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div className="col" style={{ gap: 4 }}>
          <h1 className="pg-h1">订单与发放</h1>
          <p className="note">实时查看 3D 打印制作进度，成品到店后一键标记「交给学生」。</p>
        </div>
        <div style={{ position: 'relative', minWidth: 220 }}>
          <input className="input" style={{ height: 38, fontSize: 14, paddingLeft: 34 }} placeholder="搜学生姓名或订单号…" value={kw} onChange={(e) => setKw(e.target.value)} />
          <span style={{ position: 'absolute', left: 10, top: 9, color: 'var(--ink-muted)' }}><Icon n="search" s={16} /></span>
        </div>
      </div>

      <div className="seg-tabs" role="tablist">
        {([['ready', '待交给学生'], ['making', '正在制作'], ['all', '全部订单']] as [DeliveryTab, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`seg-tab${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {q.isLoading ? <Loading /> : !items.length ? (
        <Empty text={tab === 'ready' ? '暂时没有等待发放的成品' : '这里目前是空的'} />
      ) : (
        <div className="col stagger" style={{ gap: 10 }}>
          {items.map((t) => (
            <div key={t.id} className="card row order-row">
              <div style={{ width: 58, borderRadius: 10, overflow: 'hidden', flex: 'none' }}>
                <HandleImg coverKey={t.handle.coverKey} title={t.handle.title} />
              </div>
              {t.proofKey && <img src={fileUrl(t.proofKey)} alt="印章校样" style={{ width: 48, height: 48, objectFit: 'contain', borderRadius: 8 }} />}
              <div className="col" style={{ flex: 1, minWidth: 200, gap: 4 }}>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <Avatar name={t.studentName} s={24} />
                  <b style={{ fontSize: 15.5 }}>{t.studentName}</b>
                  <span>· {itemName(t)}{t.quantity > 1 ? ` × ${t.quantity}` : ''}</span>
                </div>
                <span className="note num" style={{ fontSize: 12.5 }}>
                  {t.taskNo} · {timeAgo(t.finishedAt || t.createdAt)}
                </span>
              </div>
              <div className="order-row-actions">
                <FriendlyPill f={t.friendly} />
                {t.status === 'COMPLETED' ? (
                  <button className="btn btn-primary btn-sm order-cta-btn" disabled={confirm.isPending} onClick={() => confirm.mutate(t)}>
                    交给 {t.studentName}
                  </button>
                ) : (
                  <Link className="btn btn-w btn-sm" to={`/a/tasks/${t.id}`}>详情</Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {toast && <Toast msg={toast.m} ok={toast.ok} onDone={() => setToast(null)} />}
    </div>
  );
}
