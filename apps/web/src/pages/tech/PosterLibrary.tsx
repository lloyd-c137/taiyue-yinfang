import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fileUrl } from '../../lib/api';
import { Empty, Icon, Loading, Modal, Toast, timeAgo } from '../../components/ui';

export interface PosterAsset {
  id: string;
  title: string;
  fileKey: string;
  note: string;
  uploadedByName: string;
  size: number;
  createdAt: string;
}

function fmtSize(bytes: number) {
  if (!bytes) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * TECH 专属「海报素材库」
 * - 统一上传、命名、预览与管理实验海报
 * - 创建海报对照实验 / 新增实验分组时直接点选素材，无需重复上传
 */
export function PosterLibrary() {
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<PosterAsset | null>(null);
  const [editing, setEditing] = useState<PosterAsset | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNote, setEditNote] = useState('');
  const [toast, setToast] = useState<{ m: string; ok: boolean } | null>(null);

  const q = useQuery({
    queryKey: ['poster-assets'],
    queryFn: () => api<{ items: PosterAsset[] }>('/tech/experiment-logs/posters'),
  });

  const uploadFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => ['image/png', 'image/jpeg', 'image/webp'].includes(f.type));
    if (!list.length) {
      setToast({ m: '请选择 PNG / JPG / WEBP 格式的海报图片', ok: false });
      return;
    }
    setUploading(true);
    let okCount = 0;
    let lastErr = '';
    try {
      for (const file of list) {
        const form = new FormData();
        form.set('file', file);
        if (list.length === 1 && title.trim()) form.set('title', title.trim());
        if (note.trim()) form.set('note', note.trim());
        try {
          await api('/tech/experiment-logs/posters', { form });
          okCount += 1;
        } catch (e: any) {
          lastErr = e.message || '上传失败';
        }
      }
      await qc.invalidateQueries({ queryKey: ['poster-assets'] });
      if (okCount > 0) {
        setTitle('');
        setNote('');
        setToast({ m: list.length === 1 ? '海报素材已上传入库' : `已成功上传 ${okCount} 张海报素材`, ok: true });
      } else if (lastErr) {
        setToast({ m: lastErr, ok: false });
      }
    } finally {
      setUploading(false);
    }
  };

  const renameMut = useMutation({
    mutationFn: () => api(`/tech/experiment-logs/posters/${editing!.id}`, {
      method: 'PATCH',
      body: { title: editTitle.trim(), note: editNote.trim() },
    }),
    onSuccess: () => {
      setEditing(null);
      qc.invalidateQueries({ queryKey: ['poster-assets'] });
      setToast({ m: '海报信息已更新', ok: true });
    },
    onError: (e: any) => setToast({ m: e.message || '保存失败', ok: false }),
  });

  const delMut = useMutation({
    mutationFn: (p: PosterAsset) => api(`/tech/experiment-logs/posters/${p.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setPreview(null);
      qc.invalidateQueries({ queryKey: ['poster-assets'] });
      setToast({ m: '已从素材库移除（不影响历史实验记录）', ok: true });
    },
    onError: (e: any) => setToast({ m: e.message || '删除失败', ok: false }),
  });

  const items = q.data?.items ?? [];

  return (
    <div className="col" style={{ gap: 20 }}>
      <div className="spread" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div className="col" style={{ gap: 4 }}>
          <h1 className="pg-h1">海报素材库</h1>
          <p className="note">在这里提前上传海报方案，创建对照实验或添加分组时直接点选复用，不用反复上传。</p>
        </div>
        <Link to="/tech/experiment-logs" className="btn btn-w btn-sm">
          去创建海报实验 →
        </Link>
      </div>

      {/* 上传卡片（支持拖拽或点选单张/批量上传） */}
      <section className="card col" style={{ padding: 18, gap: 12 }}>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <input
            className="input"
            style={{ flex: '1 1 200px', height: 40, fontSize: 14 }}
            placeholder="海报名称（选填，不填则默认用文件名）"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <input
            className="input"
            style={{ flex: '1 1 220px', height: 40, fontSize: 14 }}
            placeholder="备注说明（选填，如：国风版 A2、突出实物图鉴）"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <label
          className={`poster-dropzone${dragging ? ' drag' : ''}${uploading ? ' busy' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files?.length) void uploadFiles(e.dataTransfer.files);
          }}
        >
          <Icon n="upload" s={22} />
          <div className="col" style={{ gap: 2, alignItems: 'center' }}>
            <b style={{ fontSize: 15 }}>{uploading ? '正在上传海报素材…' : '点击选择或拖拽海报图片到这里'}</b>
            <span className="note" style={{ fontSize: 12.5 }}>支持 PNG / JPG / WEBP，单张 ≤ 15 MB，可一次多选批量上传</span>
          </div>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            hidden
            disabled={uploading}
            onChange={(e) => {
              if (e.target.files?.length) void uploadFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
      </section>

      {/* 素材画廊 */}
      {q.isLoading ? <Loading /> : !items.length ? (
        <Empty text="素材库还没有海报，先在上方上传 1 张海报吧" />
      ) : (
        <div className="col" style={{ gap: 10 }}>
          <div className="spread">
            <span className="eyebrow">已入库海报（{items.length} 张）</span>
          </div>
          <div className="poster-gallery-grid stagger">
            {items.map((p) => (
              <article key={p.id} className="card poster-card">
                <button type="button" className="poster-card-cover" onClick={() => setPreview(p)}>
                  <img src={fileUrl(p.fileKey)} alt={p.title} loading="lazy" />
                </button>
                <div className="col" style={{ padding: '12px 14px 14px', gap: 6, flex: 1 }}>
                  <b className="model-title" title={p.title}>{p.title}</b>
                  {p.note && <span className="note" style={{ fontSize: 12.5 }}>{p.note}</span>}
                  <div className="spread" style={{ marginTop: 'auto', paddingTop: 6 }}>
                    <span className="note num" style={{ fontSize: 11.5 }}>
                      {fmtSize(p.size)}{p.size ? ' · ' : ''}{timeAgo(p.createdAt)}
                    </span>
                    <div className="row" style={{ gap: 10 }}>
                      <button
                        type="button"
                        className="link"
                        style={{ fontSize: 12.5 }}
                        onClick={() => { setEditing(p); setEditTitle(p.title); setEditNote(p.note); }}
                      >
                        重命名
                      </button>
                      <button
                        type="button"
                        className="link"
                        style={{ fontSize: 12.5, color: 'var(--brand-cinnabar)' }}
                        disabled={delMut.isPending}
                        onClick={() => { if (window.confirm(`确定从素材库移除「${p.title}」吗？（不会影响已创建的实验）`)) delMut.mutate(p); }}
                      >
                        移除
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* 大图预览弹窗 */}
      {preview && (
        <Modal label={preview.title} onClose={() => setPreview(null)}>
          <div className="col" style={{ gap: 12 }}>
            <div className="spread">
              <div className="col" style={{ gap: 2 }}>
                <h2 className="sec">{preview.title}</h2>
                {preview.note && <span className="note" style={{ fontSize: 13 }}>{preview.note}</span>}
              </div>
              <a className="btn btn-w btn-sm" href={fileUrl(preview.fileKey)} target="_blank" rel="noreferrer">原图打开</a>
            </div>
            <img src={fileUrl(preview.fileKey)} alt={preview.title} style={{ width: '100%', maxHeight: '65vh', objectFit: 'contain', borderRadius: 12, background: 'var(--bg-canvas)' }} />
          </div>
        </Modal>
      )}

      {/* 重命名弹窗 */}
      {editing && (
        <Modal label="编辑海报信息" onClose={() => setEditing(null)}>
          <div className="col" style={{ gap: 14 }}>
            <h2 className="sec">编辑海报信息</h2>
            <div className="field">
              <label htmlFor="edit-poster-title">海报名称</label>
              <input id="edit-poster-title" className="input" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="edit-poster-note">备注说明（选填）</label>
              <input id="edit-poster-note" className="input" value={editNote} onChange={(e) => setEditNote(e.target.value)} />
            </div>
            <button className="btn btn-primary" disabled={!editTitle.trim() || renameMut.isPending} onClick={() => renameMut.mutate()}>
              {renameMut.isPending ? '保存中…' : '保存'}
            </button>
          </div>
        </Modal>
      )}

      {toast && <Toast msg={toast.m} ok={toast.ok} onDone={() => setToast(null)} />}
    </div>
  );
}
