import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { COLORS, GRADE_BANDS, MODEL_CATEGORIES, SEAL_STYLES, buildDesign, gradeMatches, validateDesign } from '@taiyue/shared';
import { api, fileUrl } from '../../lib/api';
import { useMe, useModules } from '../../lib/auth';
import { Avatar, Coin, Empty, HandleImg, Icon, Loading, SealPreview, Swatches, Toast } from '../../components/ui';
import { Model, pickFont, shortTitle, socialTag, useFonts, useModels } from '../shared/catalog';
import { newFlowId, track } from '../../lib/track';

/**
 * 极简 1 屏 + 1 右侧滑出定制抽屉「选品下单」工作台
 * - 周老师与各位任课老师共用，操作精确归因于当前登录账号
 * - 压缩原 4 步向导（8-11 次点击）为：选人 → 点实物卡片 → 抽屉内选色/刻专属印章一键下单（3-4 次点击）
 * - 自动适配 modules.points（系统扣分 vs 线下贴纸核销）、modules.sealBase、modules.wishlist
 */
export function RedeemWorkbench() {
  const me = useMe();
  const modules = useModules();
  const qc = useQueryClient();

  const [classId, setClassId] = useState('');
  const [stuQ, setStuQ] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [cat, setCat] = useState('');
  const [grade, setGrade] = useState<'ALL' | 'LOW' | 'HIGH'>('ALL');
  const [kw, setKw] = useState('');
  const [activeModel, setActiveModel] = useState<Model | null>(null);
  const [toast, setToast] = useState<{ m: string; ok: boolean } | null>(null);
  const [flowId] = useState(() => newFlowId());

  const classesQ = useQuery({ queryKey: ['classes'], queryFn: () => api<{ items: { id: string; name: string; students: number }[] }>('/classes') });
  const studentsQ = useQuery({
    queryKey: ['students', classId, stuQ],
    queryFn: () => api<{ items: { id: string; login: string; name: string; available: number; classes: string | null }[] }>(`/students?${new URLSearchParams({ ...(classId ? { classId } : {}), ...(stuQ.trim() ? { q: stuQ.trim() } : {}) })}`),
  });
  const modelsQ = useModels();
  const fontsQ = useFonts();

  const students = studentsQ.data?.items ?? [];
  const selectedStudent = students.find((s) => s.id === selectedStudentId) ?? students[0] ?? null;

  useEffect(() => {
    track('shop_open', { sessionId: flowId });
  }, [flowId]);

  const wishlistQ = useQuery({
    queryKey: ['wishlist', selectedStudent?.id],
    queryFn: () => api<{ studentId: string; available: number; items: { id: string; modelId: string; title: string; price: number; gap: number; isGoal: boolean }[] }>(`/wishlist?studentId=${encodeURIComponent(selectedStudent!.id)}`),
    enabled: modules.wishlist && !!selectedStudent?.id,
  });

  const toggleWish = useMutation({
    mutationFn: async (m: Model) => {
      if (!selectedStudent) return;
      const existing = wishlistQ.data?.items.find((x) => x.modelId === m.id);
      if (existing) await api(`/wishlist/${encodeURIComponent(existing.id)}`, { method: 'DELETE' });
      else await api('/wishlist', { body: { studentId: selectedStudent.id, modelId: m.id } });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['wishlist', selectedStudent?.id] }),
  });

  const filteredModels = useMemo(() => {
    const items = modelsQ.data?.items ?? [];
    const k = kw.trim().toLowerCase();
    return items.filter((m) => {
      if (cat && m.category !== cat) return false;
      if (!gradeMatches(m.gradeBand, grade)) return false;
      if (k && !m.title.toLowerCase().includes(k) && !shortTitle(m.title).toLowerCase().includes(k)) return false;
      return true;
    });
  }, [modelsQ.data?.items, cat, grade, kw]);

  const wishMap = new Map((wishlistQ.data?.items ?? []).map((x) => [x.modelId, x]));

  const openModel = (m: Model, index: number) => {
    if (!selectedStudent) {
      setToast({ m: '请先在上方选择一位学生', ok: false });
      return;
    }
    track('model_pick', {
      sessionId: flowId,
      modelId: m.id,
      props: {
        position: index + 1,
        tag: socialTag(m)?.text ?? '',
        price: m.price,
        affordable: !modules.points || selectedStudent.available >= m.price,
        popular30: m.popular30 ?? 0,
      },
    });
    setActiveModel(m);
  };

  return (
    <div className="col" style={{ gap: 20 }}>
      {/* 页头 */}
      <div className="spread" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div className="col" style={{ gap: 4 }}>
          <h1 className="pg-h1">选品下单</h1>
          <p className="note">选择学生，点击实物模型在右侧抽屉完成选色与专属姓名印章定制，一键提交 3D 打印。</p>
        </div>
        <span className="pill p-gray">经手老师：{me.displayName}</span>
      </div>

      {/* 顶部紧凑选人栏（免除整页 Step 0，移动端横滑胶囊） */}
      <section className="card col" style={{ padding: 14, gap: 10 }}>
        <div className="spread" style={{ gap: 8, flexWrap: 'wrap' }}>
          <div className="search-wrap" style={{ flex: 1, minWidth: 160 }}>
            <span className="search-ico"><Icon n="search" s={16} /></span>
            <input
              className="input search-input"
              placeholder="搜学生姓名或拼音…"
              value={stuQ}
              onChange={(e) => setStuQ(e.target.value)}
            />
            {stuQ && <button type="button" className="search-clear" aria-label="清空搜索" onClick={() => setStuQ('')}>×</button>}
          </div>
          {selectedStudent && (
            <div className="row selected-student-badge">
              <Avatar name={selectedStudent.name} s={26} />
              <b>{selectedStudent.name}</b>
              {modules.points ? (
                <span className="pill p-amber num" style={{ height: 24, fontSize: 12 }}><Coin s={14} />{selectedStudent.available} 分</span>
              ) : (
                <span className="pill p-amber" style={{ height: 24, fontSize: 12 }}>线下贴纸</span>
              )}
            </div>
          )}
        </div>

        {(classesQ.data?.items?.length ?? 0) > 1 && (
          <div className="scroll-strip">
            <button type="button" className={`pill-tab sm${classId === '' ? ' on' : ''}`} onClick={() => { setClassId(''); setSelectedStudentId(''); }}>全部班级</button>
            {(classesQ.data?.items ?? []).map((c) => (
              <button key={c.id} type="button" className={`pill-tab sm${classId === c.id ? ' on' : ''}`} onClick={() => { setClassId(c.id); setSelectedStudentId(''); }}>
                {c.name}
              </button>
            ))}
          </div>
        )}

        <div className="scroll-strip">
          {studentsQ.isLoading ? <span className="note">正在加载学生…</span> : !students.length ? (
            <span className="note">没有匹配的学生，请先添加学生或切换班级。</span>
          ) : students.map((s) => {
            const on = selectedStudent?.id === s.id;
            return (
              <button key={s.id} type="button" className={`chip${on ? ' on' : ''}`} style={{ height: 36, fontSize: 13.5, flex: 'none' }} onClick={() => setSelectedStudentId(s.id)}>
                {s.name}{modules.points ? <span className="num" style={{ marginLeft: 5, opacity: 0.78 }}>{s.available}</span> : null}
              </button>
            );
          })}
        </div>
      </section>

      {/* 筛选栏（移动端横滑不堆叠） */}
      <div className="col" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 8 }}>
          <div className="search-wrap" style={{ flex: 1 }}>
            <span className="search-ico"><Icon n="search" s={16} /></span>
            <input
              className="input search-input"
              placeholder="搜模型，如：恐龙、坦克…"
              value={kw}
              onChange={(e) => { setKw(e.target.value); if (e.target.value.trim()) track('shop_search', { sessionId: flowId, props: { q: e.target.value.trim(), results: filteredModels.length } }); }}
            />
            {kw && <button type="button" className="search-clear" aria-label="清空" onClick={() => setKw('')}>×</button>}
          </div>
          <select className="input" style={{ width: 'auto', height: 40, fontSize: 13.5, padding: '0 10px' }} aria-label="年级筛选" value={grade} onChange={(e) => setGrade(e.target.value as any)}>
            <option value="ALL">全部年级</option>
            {GRADE_BANDS.filter((g) => g.id !== 'BOTH').map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </div>
        <div className="scroll-strip">
          <button className={`chip${!cat ? ' on' : ''}`} style={{ height: 34, fontSize: 13, flex: 'none' }} onClick={() => setCat('')}>全部分类</button>
          {MODEL_CATEGORIES.map((c) => (
            <button key={c} className={`chip${cat === c ? ' on' : ''}`} style={{ height: 34, fontSize: 13, flex: 'none' }} onClick={() => { setCat(cat === c ? '' : c); track('shop_filter', { sessionId: flowId, props: { kind: 'category', value: c } }); }}>{c}</button>
          ))}
        </div>
      </div>

      {/* 实物图鉴卡片墙 */}
      {modelsQ.isLoading ? (
        <div className="catalog-grid">
          {Array.from({ length: 8 }).map((_, i) => <div key={i} className="card skeleton-card" />)}
        </div>
      ) : !filteredModels.length ? (
        <Empty text="没有符合条件的模型" />
      ) : (
        <div className="catalog-grid stagger">
          {filteredModels.map((m, idx) => {
            const tag = socialTag(m);
            const wished = wishMap.get(m.id);
            const short = shortTitle(m.title);
            const gap = selectedStudent && modules.points ? Math.max(0, m.price - selectedStudent.available) : 0;
            return (
              <article key={m.id} className="card model-card" onClick={() => openModel(m, idx)}>
                <div className="model-cover-wrap">
                  <HandleImg coverKey={m.coverKey} title={short} />
                  {tag.text && <span className="pill p-cinnabar model-tag">{tag.text}</span>}
                  {modules.wishlist && selectedStudent && (
                    <button
                      type="button"
                      className={`wish-btn${wished ? ' on' : ''}`}
                      title={wished ? '取消收藏' : '加入心愿收藏'}
                      aria-label={wished ? `取消收藏${short}` : `收藏${short}`}
                      onClick={(e) => { e.stopPropagation(); toggleWish.mutate(m); }}
                    >
                      {wished ? '★' : '☆'}
                    </button>
                  )}
                </div>
                <div className="col" style={{ padding: '12px 14px 14px', gap: 6, flex: 1 }}>
                  <b className="model-title">{short}</b>
                  <div className="spread" style={{ marginTop: 'auto', paddingTop: 4 }}>
                    <span className="row num" style={{ gap: 4, fontWeight: 600, color: 'var(--tone-amber)', fontSize: 15 }}>
                      <Coin s={16} />{m.price} {modules.points ? '分' : '贴纸'}
                    </span>
                    {gap > 0 ? (
                      <span className="note num" style={{ fontSize: 12 }}>还差 {gap} 分</span>
                    ) : (
                      <span className="pill p-bam" style={{ height: 22, fontSize: 11.5, padding: '0 8px' }}>可定制下单</span>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* 右侧滑出定制抽屉（选色 + 专属印章实时落印预览 + 1 键提交） */}
      {activeModel && selectedStudent && (
        <CustomizeOrderDrawer
          student={selectedStudent}
          model={activeModel}
          fonts={fontsQ.data?.items ?? []}
          flowId={flowId}
          onClose={() => setActiveModel(null)}
          onSubmitted={(summary) => {
            setActiveModel(null);
            qc.invalidateQueries({ queryKey: ['students'] });
            qc.invalidateQueries({ queryKey: ['tasks'] });
            qc.invalidateQueries({ queryKey: ['orders'] });
            qc.invalidateQueries({ queryKey: ['today'] });
            setToast({ m: `下单成功：${summary}`, ok: true });
          }}
          onError={(msg) => setToast({ m: msg, ok: false })}
        />
      )}

      {toast && <Toast msg={toast.m} ok={toast.ok} onDone={() => setToast(null)} />}
    </div>
  );
}

function CustomizeOrderDrawer({
  student, model, fonts, flowId, onClose, onSubmitted, onError,
}: {
  student: { id: string; name: string; available: number };
  model: Model;
  fonts: any[];
  flowId: string;
  onClose: () => void;
  onSubmitted: (summary: string) => void;
  onError: (msg: string) => void;
}) {
  const modules = useModules();
  const [handleColor, setHandleColor] = useState(COLORS[0].id);
  const [withSeal, setWithSeal] = useState(modules.sealBase && fonts.length > 0);
  const nameHint = student.name.replace(/[^\u4e00-\u9fa5]/g, '').slice(0, 4);
  const [sealTextVal, setSealTextVal] = useState(nameHint || '太悦');
  const [styleId, setStyleId] = useState(SEAL_STYLES[0].id);
  const [baseColor, setBaseColor] = useState(COLORS[0].id);
  const [qty, setQty] = useState(1);
  const [stampBump, setStampBump] = useState(0);

  const selectedStyle = SEAL_STYLES.find((s) => s.id === styleId) ?? SEAL_STYLES[0];
  const font = pickFont(fonts, selectedStyle.fontTag);
  const textOk = /^[\u4e00-\u9fa5]{1,4}$/.test(sealTextVal);
  const sealDesign = useMemo(
    () => buildDesign(textOk ? sealTextVal : '印', selectedStyle, font?.id ?? 'x'),
    [sealTextVal, textOk, selectedStyle, font?.id],
  );

  const quoteQ = useQuery({
    queryKey: ['quote', model.id, withSeal, styleId, qty],
    queryFn: () => api<{ total: number; handlePoints: number; basePoints: number }>('/tasks/quote', {
      body: { handleModelId: model.id, quantity: qty, ...(withSeal ? { baseDesign: { width: sealDesign.width, height: sealDesign.height, base: sealDesign.base, relief: sealDesign.relief } } : {}) },
      idem: false,
    }),
  });

  const submit = useMutation({
    mutationFn: async () => {
      let baseDesignId: string | null = null;
      if (withSeal && modules.sealBase) {
        if (!textOk) throw new Error('印章文字需为 1 到 4 个汉字');
        const err = validateDesign(sealDesign);
        if (err) throw new Error(err);
        const created = await api<{ id: string }>('/seal-designs', {
          body: { studentId: student.id, name: `${sealTextVal}·${selectedStyle.name}`, design: sealDesign },
        });
        baseDesignId = created.id;
      }
      const total = quoteQ.data?.total ?? model.price * qty;
      return api<{ id: string }>('/tasks', {
        body: {
          studentId: student.id,
          handleModelId: model.id,
          handleColor,
          baseDesignId,
          baseColor: baseDesignId ? baseColor : null,
          quantity: qty,
          expectedTotal: total,
        },
      });
    },
    onSuccess: () => {
      const total = quoteQ.data?.total ?? model.price * qty;
      track('redeem_submit', { sessionId: flowId, modelId: model.id, props: { total, withBase: withSeal, qty } });
      onSubmitted(`${student.name} · ${shortTitle(model.title)}${withSeal ? ` + 「${sealTextVal}」专属印章` : ''}`);
    },
    onError: (e: any) => onError(e.message || '提交失败'),
  });

  const total = quoteQ.data?.total ?? model.price * qty;
  const insufficient = modules.points && student.available < total;

  return (
    <div className="drawer-mask" onClick={onClose}>
      <aside className="drawer-panel" role="dialog" aria-modal="true" aria-label="定制并下单" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-grabber" aria-hidden="true" />
        <header className="drawer-head">
          <div className="col" style={{ gap: 2 }}>
            <b style={{ fontSize: 18 }}>{shortTitle(model.title)}</b>
            <span className="note" style={{ fontSize: 13 }}>为 <b>{student.name}</b> 定制 · 3D 打印专属交付</span>
          </div>
          <button className="iconbtn" aria-label="关闭" onClick={onClose}><Icon n="x" s={20} /></button>
        </header>

        <div className="drawer-body">
          <div className="row" style={{ gap: 14, alignItems: 'center' }}>
            <div style={{ width: 88, borderRadius: 12, overflow: 'hidden', flex: 'none' }}>
              <HandleImg coverKey={model.coverKey} title={shortTitle(model.title)} />
            </div>
            <div className="col" style={{ gap: 4, flex: 1 }}>
              <span className="eyebrow">3D 打印玩具把手</span>
              <div className="row num" style={{ gap: 6, fontSize: 18, fontWeight: 600, color: 'var(--tone-amber)' }}>
                <Coin s={18} />{model.price} {modules.points ? '分 / 件' : '贴纸 / 件'}
              </div>
              {modules.points && <span className="note num" style={{ fontSize: 13 }}>当前可用余额：{student.available} 分</span>}
            </div>
          </div>

          <div className="col" style={{ gap: 8 }}>
            <span className="lbl">把手颜色</span>
            <Swatches label="把手颜色" value={handleColor} onChange={setHandleColor} />
          </div>

          {modules.sealBase && (
            <section className="card col" style={{ padding: 14, gap: 12, background: 'var(--bg-canvas)' }}>
              <div className="spread">
                <div className="col" style={{ gap: 2 }}>
                  <b style={{ fontSize: 15 }}>定制专属姓名印章底座</b>
                  <span className="note" style={{ fontSize: 12.5 }}>卡槽互换，可刻学生专属名字</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={withSeal}
                  disabled={!fonts.length}
                  className={`ios-switch${withSeal ? ' on' : ''}`}
                  onClick={() => { setWithSeal(!withSeal); setStampBump((n) => n + 1); }}
                >
                  <span className="ios-knob" />
                </button>
              </div>

              {!fonts.length && <p className="note" style={{ fontSize: 12.5 }}>尚未上传刻字字体，暂只支持单换玩具把手。</p>}

              {withSeal && fonts.length > 0 && (
                <>
                  <div className="row" style={{ gap: 14, alignItems: 'center' }}>
                    <div key={stampBump} className="stamp-stage">
                      <SealPreview design={sealDesign} size={86} tag={selectedStyle.fontTag} color={COLORS.find((c) => c.id === baseColor)?.hex ?? '#C2352B'} />
                    </div>
                    <div className="col" style={{ flex: 1, gap: 8 }}>
                      <label className="lbl" htmlFor="drawer-seal-text">刻什么字（1–4 个汉字）</label>
                      <input
                        id="drawer-seal-text"
                        className="input"
                        style={{ height: 44, fontSize: 22, letterSpacing: 6, textAlign: 'center' }}
                        value={sealTextVal}
                        maxLength={4}
                        onChange={(e) => { setSealTextVal(e.target.value.replace(/\s/g, '').slice(0, 4)); setStampBump((n) => n + 1); }}
                      />
                      {sealTextVal && !textOk && <span className="err" style={{ fontSize: 12 }}>请输入 1 到 4 个汉字</span>}
                    </div>
                  </div>

                  <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                    {SEAL_STYLES.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        className={`chip${styleId === st.id ? ' on' : ''}`}
                        style={{ height: 32, fontSize: 13 }}
                        onClick={() => { setStyleId(st.id); setStampBump((n) => n + 1); }}
                      >
                        {st.name}
                      </button>
                    ))}
                  </div>

                  <div className="col" style={{ gap: 6 }}>
                    <span className="lbl">印章底座颜色</span>
                    <Swatches label="印章底座颜色" value={baseColor} onChange={(c) => { setBaseColor(c); setStampBump((n) => n + 1); }} />
                  </div>
                </>
              )}
            </section>
          )}

          <div className="spread" style={{ paddingTop: 4 }}>
            <span className="lbl">数量</span>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn btn-w btn-sm" style={{ minWidth: 38, padding: 0 }} disabled={qty <= 1} onClick={() => setQty(qty - 1)}>−</button>
              <b className="num" style={{ minWidth: 26, textAlign: 'center' }}>{qty}</b>
              <button type="button" className="btn btn-w btn-sm" style={{ minWidth: 38, padding: 0 }} disabled={qty >= 8} onClick={() => setQty(qty + 1)}>+</button>
            </div>
          </div>

          {insufficient && (
            <div className="callout callout-red" style={{ fontSize: 13 }}>
              <Icon n="alert" s={16} />
              <span>积分不足：本单需 {total} 分，{student.name} 当前可用 {student.available} 分（还差 {total - student.available} 分）。</span>
            </div>
          )}
        </div>

        <footer className="drawer-foot">
          <div className="col" style={{ gap: 2 }}>
            <span className="note" style={{ fontSize: 12 }}>{modules.points ? '本次扣除积分' : '线下核销贴纸'}</span>
            <b className="num" style={{ fontSize: 20, color: 'var(--brand-cinnabar)' }}>{total} {modules.points ? '分' : '贴纸'}</b>
          </div>
          <button
            className="btn btn-primary"
            style={{ flex: 1 }}
            disabled={insufficient || (withSeal && !textOk) || submit.isPending}
            onClick={() => submit.mutate()}
          >
            {submit.isPending ? '正在提交…' : '确认下单'}
          </button>
        </footer>
      </aside>
    </div>
  );
}
