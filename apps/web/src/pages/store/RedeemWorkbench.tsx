import { isQuickUpSwipe, summarizeSwipe } from '../../lib/swipe';
import { behaviorScore, recommend, type BehaviorSignal } from '../shared/recommend';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { COLORS, GRADE_BANDS, MODEL_CATEGORIES, SEAL_STYLES, buildDesign, gradeMatches, validateDesign } from '@taiyue/shared';
import { api, fileUrl } from '../../lib/api';
import { useMe, useModules } from '../../lib/auth';
import { Avatar, Coin, Empty, HandleImg, Icon, Loading, SealPreview, Swatches, Toast } from '../../components/ui';
import { Model, pickFont, shortTitle, socialTag, useFonts, useModels } from '../shared/catalog';
import { flushTracking, newFlowId, track } from '../../lib/track';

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
  const [recommended, setRecommended] = useState(true);
  const [activeModel, setActiveModel] = useState<Model | null>(null);
  const [toast, setToast] = useState<{ m: string; ok: boolean } | null>(null);
  const [flowId] = useState(() => newFlowId());
  const visits = useRef(new Map<string, number>());
  const gridRef = useRef<HTMLDivElement>(null);
  const flushCardSignals = useRef<() => void>(() => {});
  const behavior = useRef(new Map<string, Map<string, BehaviorSignal>>());
  const readyStudents = useRef(new Set<string>());
  const pending = useRef<Array<{ studentId: string; id: string; modelId: string; cardSeconds: number; detailSeconds: number; detailVisits: number; quickSwipes: number }>>([]);
  const sending = useRef(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [appliedBehavior, setAppliedBehavior] = useState<Record<string, Map<string, BehaviorSignal>>>({});
  const recordBehavior = (studentId: string, modelId: string, patch: Partial<BehaviorSignal>) => {
    // The default first student is not an explicit selection.
    if (selectedStudentId !== studentId) return;
    let byModel = behavior.current.get(studentId);
    if (!byModel) { byModel = new Map(); behavior.current.set(studentId, byModel); }
    const previous = byModel.get(modelId) ?? { cardSeconds: 0, detailSeconds: 0, detailVisits: 0, quickSwipes: 0 };
    // Once a signal reaches its scoring cap, further observations in this visit cannot change the result.
    const change = { cardSeconds: Math.max(0, Math.min(12 - previous.cardSeconds, patch.cardSeconds ?? 0)),
      detailSeconds: Math.max(0, Math.min(30 - previous.detailSeconds, patch.detailSeconds ?? 0)),
      detailVisits: Math.max(0, Math.min(3 - previous.detailVisits, patch.detailVisits ?? 0)),
      quickSwipes: Math.max(0, Math.min(2 - previous.quickSwipes, patch.quickSwipes ?? 0)) };
    if (!Object.values(change).some(value => value > 0)) return;
    byModel.set(modelId, { cardSeconds: previous.cardSeconds + change.cardSeconds, detailSeconds: previous.detailSeconds + change.detailSeconds,
      detailVisits: previous.detailVisits + change.detailVisits, quickSwipes: previous.quickSwipes + change.quickSwipes });
    pending.current.push({ studentId, modelId, id: crypto.randomUUID(), ...change });
    if (document.visibilityState === 'hidden') void savePending();
  };
  const savePending = async () => {
    if (sending.current) return;
    const first = pending.current.find(e => readyStudents.current.has(e.studentId));
    if (!first) return;
    const batch = pending.current.filter(e => e.studentId === first.studentId).slice(0, 50);
    const ids = new Set(batch.map(e => e.id));
    sending.current = true;
    let success = false;
    try {
      const response = await fetch('/api/v1/recommendation/behavior', { method: 'POST', credentials: 'same-origin', keepalive: true,
        headers: { 'content-type': 'application/json', 'x-requested-with': 'taiyue' },
        body: JSON.stringify({ studentId: first.studentId, events: batch.map(({ studentId: _sid, ...event }) => event) }) });
      if (!response.ok) throw new Error('save failed');
      pending.current = pending.current.filter(e => !ids.has(e.id));
      success = true; setSaveFailed(false);
    } catch { setSaveFailed(true); }
    finally { sending.current = false; }
    if (success && pending.current.some(e => readyStudents.current.has(e.studentId))) void savePending();
  };
  const applyBehavior = () => {
    if (!selectedStudent || !behaviorQ.data) return;
    flushCardSignals.current();
    const combined = new Map<string, BehaviorSignal>(behaviorQ.data.items.map(item => [item.modelId, { cardSeconds: item.cardSeconds, detailSeconds: item.detailSeconds, detailVisits: item.detailVisits, quickSwipes: item.quickSwipes }]));
    for (const [id, s] of behavior.current.get(selectedStudent.id) ?? []) {
      const old = combined.get(id) ?? { cardSeconds: 0, detailSeconds: 0, detailVisits: 0, quickSwipes: 0 };
      combined.set(id, { cardSeconds: old.cardSeconds + s.cardSeconds, detailSeconds: old.detailSeconds + s.detailSeconds,
        detailVisits: old.detailVisits + s.detailVisits, quickSwipes: old.quickSwipes + s.quickSwipes });
    }
    setAppliedBehavior(current => {
      const old = current[selectedStudent.id];
      if (old && old.size === combined.size && [...combined].every(([id, value]) => old.has(id) && behaviorScore(old.get(id)) === behaviorScore(value))) return current;
      return { ...current, [selectedStudent.id]: combined };
    });
  };
  const touchStart = useRef<{ x: number; y: number; time: number; modelId: string | null; studentId: string | null } | null>(null);

  const classesQ = useQuery({ queryKey: ['classes'], queryFn: () => api<{ items: { id: string; name: string; students: number }[] }>('/classes') });
  const studentsQ = useQuery({
    queryKey: ['students', classId, stuQ],
    queryFn: () => api<{ items: { id: string; login: string; name: string; available: number; classes: string | null }[] }>(`/students?${new URLSearchParams({ ...(classId ? { classId } : {}), ...(stuQ.trim() ? { q: stuQ.trim() } : {}) })}`),
  });
  const fontsQ = useFonts();

  const students = studentsQ.data?.items ?? [];
  const selectedStudent = students.find((s) => s.id === selectedStudentId) ?? students[0] ?? null;
  const modelsQ = useModels(false, selectedStudent?.id);
  const behaviorQ = useQuery({
    queryKey: ['recommendation-behavior', selectedStudent?.id],
    queryFn: () => api<{ items: Array<BehaviorSignal & { modelId: string }> }>(`/recommendation/behavior?studentId=${encodeURIComponent(selectedStudent!.id)}`),
    enabled: !!selectedStudent?.id, staleTime: Infinity, refetchOnMount: false, refetchOnWindowFocus: false, refetchOnReconnect: true,
  });
  const latest = useRef({ apply: applyBehavior, save: savePending, active: false, studentId: '' });
  latest.current = { apply: applyBehavior, save: savePending, active: !!activeModel, studentId: selectedStudent?.id ?? '' };
  useEffect(() => {
    if (selectedStudent?.id && behaviorQ.data && !behaviorQ.isFetching) { readyStudents.current.add(selectedStudent.id); applyBehavior(); }
  }, [selectedStudent?.id, behaviorQ.data, behaviorQ.isFetching]);
  useEffect(() => {
    let lastActivity = Date.now();
    const activity = () => { lastActivity = Date.now(); };
    for (const name of ['scroll', 'wheel', 'pointerdown', 'touchstart', 'keydown']) window.addEventListener(name, activity, { passive: true, capture: true });
    const timer = window.setInterval(() => {
      void latest.current.save();
      if (document.visibilityState === 'visible' && !latest.current.active && Date.now() - lastActivity >= 3000 && latest.current.studentId) latest.current.apply();
    }, 8000);
    const pagehide = () => { flushCardSignals.current(); void latest.current.save(); };
    window.addEventListener('pagehide', pagehide);
    return () => { clearInterval(timer); for (const name of ['scroll', 'wheel', 'pointerdown', 'touchstart', 'keydown']) window.removeEventListener(name, activity, true); window.removeEventListener('pagehide', pagehide); void latest.current.save(); qc.removeQueries({ queryKey: ['recommendation-behavior'] }); };
  }, []);

  useEffect(() => {
    let started: number | null = document.visibilityState === 'visible' ? performance.now() : null;
    let visibleMs = 0, ended = false;
    track('shop_open', { sessionId: flowId });
    const pause = () => { if (started !== null) { visibleMs += performance.now() - started; started = null; } };
    const visibility = () => { if (document.visibilityState === 'hidden') pause(); else if (started === null && !ended) started = performance.now(); };
    const finish = () => { if (ended) return; ended = true; pause(); track('shop_close', { sessionId: flowId, props: { durationSeconds: Math.min(3600, Math.round(visibleMs / 1000)) } }); };
    const pagehide = () => { finish(); flushTracking(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', pagehide);
    return () => { finish(); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('pagehide', pagehide); };
  }, [flowId]);

  const wishlistQ = useQuery({
    queryKey: ['wishlist', selectedStudent?.id],
    queryFn: () => api<{ studentId: string; available: number; items: { id: string; modelId: string; title: string; price: number; gap: number; isGoal: boolean }[] }>(`/wishlist?studentId=${encodeURIComponent(selectedStudent!.id)}`),
    enabled: modules.wishlist && !!selectedStudent?.id,
  });

  const toggleWish = useMutation({
    mutationFn: async (input: { modelId: string; studentId: string; wishId?: string; position: number; sort: string }) => {
      if (input.wishId) await api(`/wishlist/${encodeURIComponent(input.wishId)}`, { method: 'DELETE' });
      else await api('/wishlist', { body: { studentId: input.studentId, modelId: input.modelId } });
      return input;
    },
    onSuccess: (input) => {
      track('model_wishlist_action', { sessionId: flowId, modelId: input.modelId,
        props: { choice: input.wishId ? 'remove' : 'add', position: input.position, sort: input.sort } });
      qc.invalidateQueries({ queryKey: ['wishlist', input.studentId] });
    },
  });

  const filteredModels = useMemo(() => {
    const items = modelsQ.data?.items ?? [];
    const k = kw.trim().toLowerCase();
    const filtered = items.filter((m) => {
      if (cat && m.category !== cat) return false;
      if (!gradeMatches(m.gradeBand, grade)) return false;
      if (k && !m.title.toLowerCase().includes(k) && !shortTitle(m.title).toLowerCase().includes(k)) return false;
      return true;
    });
    return recommended ? recommend(items, filtered, new Set((wishlistQ.data?.items ?? []).map((x) => x.modelId)), appliedBehavior[selectedStudent?.id ?? '']) : filtered;
  }, [modelsQ.data?.items, wishlistQ.data?.items, cat, grade, kw, recommended, selectedStudent?.id, appliedBehavior]);

  // Count only time when at least half a card is visible and the document is foregrounded.
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || activeModel || !('IntersectionObserver' in window)) return;
    const visible = new Set<Element>(), starts = new Map<Element, number>();
    const cards = new Map<Element, { id: string; position: number }>();
    const sort = recommended ? 'recommended' : 'catalog';
    const filtered = !!(cat || grade !== 'ALL' || kw.trim());
    let maxPosition = 0;
    const start = (el: Element) => { if (document.visibilityState === 'visible' && !starts.has(el)) starts.set(el, performance.now()); };
    const stop = (el: Element) => {
      const at = starts.get(el); if (at === undefined) return;
      starts.delete(el); const elapsed = performance.now() - at;
      const card = cards.get(el);
      if (elapsed >= 500 && card) {
        const position = card.position;
        maxPosition = Math.max(maxPosition, position);
        if (selectedStudent?.id) recordBehavior(selectedStudent.id, card.id, { cardSeconds: elapsed / 1000 });
        track('model_card_view', { sessionId: flowId, modelId: card.id,
          props: { durationSeconds: Math.min(3600, Math.round(elapsed / 1000)), position, sort, filtered } });
      }
    };
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5) { visible.add(entry.target); start(entry.target); }
        else { visible.delete(entry.target); stop(entry.target); }
      }
    }, { threshold: [0, 0.5] });
    grid.querySelectorAll<HTMLElement>('[data-model-id]').forEach((el) => {
      if (!el.dataset.modelId) return;
      cards.set(el, { id: el.dataset.modelId, position: Number(el.dataset.position) });
      observer.observe(el);
    });
    const visibility = () => { if (document.visibilityState === 'hidden') starts.forEach((_, el) => stop(el)); else visible.forEach(start); };
    let depthSent = false;
    const reportDepth = () => { if (!depthSent && maxPosition) { depthSent = true; track('shop_browse_depth', { sessionId: flowId, props: { position: maxPosition, results: filteredModels.length, sort, filtered } }); } };
    const flushCards = () => { starts.forEach((_, el) => stop(el)); visible.forEach(start); };
    flushCardSignals.current = flushCards;
    const pagehide = () => { starts.forEach((_, el) => stop(el)); reportDepth(); flushTracking(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', pagehide);
    return () => { if (flushCardSignals.current === flushCards) flushCardSignals.current = () => {}; observer.disconnect(); starts.forEach((_, el) => stop(el)); reportDepth(); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('pagehide', pagehide); };
  }, [filteredModels, activeModel, flowId, recommended, cat, grade, kw, selectedStudent?.id]);

  useEffect(() => {
    const q = kw.trim();
    if (!q || modelsQ.isLoading) return;
    const timer = window.setTimeout(() => track('shop_search', { sessionId: flowId, props: { q, results: filteredModels.length } }), 800);
    return () => clearTimeout(timer);
  }, [kw, filteredModels.length, flowId, modelsQ.isLoading]);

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
        sort: recommended ? 'recommended' : 'catalog',
        tag: socialTag(m)?.text ?? '',
        price: m.price,
        affordable: !modules.points || selectedStudent.available >= m.price,
        popular30: m.popular30 ?? 0,
      },
    });
    const visitKey = `${selectedStudent.id}:${m.id}`;
    visits.current.set(visitKey, (visits.current.get(visitKey) ?? 0) + 1);
    recordBehavior(selectedStudent.id, m.id, { detailVisits: 1 });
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
              onChange={(e) => setKw(e.target.value)}
            />
            {kw && <button type="button" className="search-clear" aria-label="清空" onClick={() => setKw('')}>×</button>}
          </div>
          <select className="input" style={{ width: 'auto', height: 40, fontSize: 13.5, padding: '0 10px' }} aria-label="年级筛选" value={grade} onChange={(e) => { setGrade(e.target.value as 'ALL' | 'LOW' | 'HIGH'); track('shop_filter', { sessionId: flowId, props: { kind: 'grade', value: e.target.value } }); }}>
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

      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className={`chip${recommended ? ' on' : ''}`} aria-pressed={recommended} onClick={() => { setRecommended(true); track('shop_filter', { sessionId: flowId, props: { kind: 'sort', value: 'recommended' } }); }}>为学生推荐</button>
        <button type="button" className={`chip${!recommended ? ' on' : ''}`} aria-pressed={!recommended} onClick={() => { setRecommended(false); track('shop_filter', { sessionId: flowId, props: { kind: 'sort', value: 'catalog' } }); }}>目录顺序</button>
        {recommended && <span className="note">结合收藏、兑换、热度和浏览记录自动更新；请先点击选择学生，再开始浏览。</span>}
        {(saveFailed || behaviorQ.isError) && <span className="err" role="status">浏览记录暂时无法同步，正在重试；刷新前请检查网络。</span>}
      </div>
      {/* 实物图鉴卡片墙 */}
      {modelsQ.isLoading ? (
        <div className="catalog-grid">
          {Array.from({ length: 8 }).map((_, i) => <div key={i} className="card skeleton-card" />)}
        </div>
      ) : !filteredModels.length ? (
        <Empty text="没有符合条件的模型" />
      ) : (
        <div ref={gridRef} className="catalog-grid stagger"
          onTouchStart={(e) => { const t = e.touches[0], target = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-model-id]') : null; touchStart.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, time: performance.now(), modelId: target?.dataset.modelId ?? null, studentId: selectedStudent?.id ?? null } : null; }}
          onTouchCancel={() => { touchStart.current = null; }}
          onTouchEnd={(e) => {
            const start = touchStart.current; touchStart.current = null;
            if (!start || e.changedTouches.length !== 1 || e.touches.length) return;
            const t = e.changedTouches[0];
            const summary = summarizeSwipe(t.clientX - start.x, t.clientY - start.y, performance.now() - start.time);
            if (summary) {
              track('shop_touch_swipe', { sessionId: flowId, props: summary });
              if (isQuickUpSwipe(summary) && start.modelId && start.studentId === selectedStudent?.id)
                recordBehavior(start.studentId, start.modelId, { quickSwipes: 1 });
            }
          }}>
          {filteredModels.map((m, idx) => {
            const tag = socialTag(m);
            const wished = wishMap.get(m.id);
            const short = shortTitle(m.title);
            const gap = selectedStudent && modules.points ? Math.max(0, m.price - selectedStudent.available) : 0;
            return (
              <article key={m.id} data-model-id={m.id} data-position={idx + 1} className="card model-card" onClick={() => openModel(m, idx)}>
                <div className="model-cover-wrap">
                  <HandleImg coverKey={m.coverKey} title={short} />
                  {tag.text && <span className="pill p-cinnabar model-tag">{tag.text}</span>}
                  {modules.wishlist && selectedStudent && (
                    <button
                      type="button"
                      className={`wish-btn${wished ? ' on' : ''}`}
                      title={wished ? '取消收藏' : '加入心愿收藏'}
                      aria-label={wished ? `取消收藏${short}` : `收藏${short}`}
                      disabled={toggleWish.isPending || wishlistQ.isError}
                      onClick={(e) => { e.stopPropagation(); toggleWish.mutate({ modelId: m.id, studentId: selectedStudent.id, wishId: wished?.id, position: idx + 1, sort: recommended ? 'recommended' : 'catalog' }); }}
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
          visitNumber={visits.current.get(`${selectedStudent.id}:${activeModel.id}`) ?? 1}
          onViewEnd={(studentId, modelId, seconds) => recordBehavior(studentId, modelId, { detailSeconds: seconds })}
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
  student, model, fonts, flowId, visitNumber, onViewEnd, onClose, onSubmitted, onError,
}: {
  student: { id: string; name: string; available: number };
  model: Model;
  fonts: any[];
  flowId: string;
  visitNumber: number;
  onViewEnd: (studentId: string, modelId: string, seconds: number) => void;
  onClose: () => void;
  onSubmitted: (summary: string) => void;
  onError: (msg: string) => void;
}) {
  const modules = useModules();
  useEffect(() => {
    let started: number | null = document.visibilityState === 'visible' ? performance.now() : null;
    let visibleMs = 0, ended = false;
    track('model_view_open', { sessionId: flowId, modelId: model.id, props: { visitNumber } });
    const pause = () => { if (started !== null) { visibleMs += performance.now() - started; started = null; } };
    const visibility = () => { if (document.visibilityState === 'hidden') pause(); else if (started === null && !ended) started = performance.now(); };
    const finish = () => {
      if (ended) return;
      ended = true; pause();
      onViewEnd(student.id, model.id, Math.min(60, visibleMs / 1000));
      track('model_view_close', { sessionId: flowId, modelId: model.id, props: { visitNumber, durationSeconds: Math.min(3600, Math.round(visibleMs / 1000)) } });
    };
    const pagehide = () => { finish(); flushTracking(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', pagehide);
    return () => { finish(); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('pagehide', pagehide); };
  }, [flowId, model.id, student.id, visitNumber]);
  const customize = (kind: string, value: string) => track('model_customize', { sessionId: flowId, modelId: model.id, props: { kind, value } });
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
    onError: (e: any) => { track('redeem_fail', { sessionId: flowId, modelId: model.id, props: { code: 'submit_failed' } }); onError(e.message || '提交失败'); },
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
            <Swatches label="把手颜色" value={handleColor} onChange={(color) => { setHandleColor(color); customize('handle_color', color); }} />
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
                  onClick={() => { setWithSeal(!withSeal); customize('seal_base', withSeal ? 'off' : 'on'); setStampBump((n) => n + 1); }}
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
                        onClick={() => { setStyleId(st.id); customize('seal_style', st.id); setStampBump((n) => n + 1); }}
                      >
                        {st.name}
                      </button>
                    ))}
                  </div>

                  <div className="col" style={{ gap: 6 }}>
                    <span className="lbl">印章底座颜色</span>
                    <Swatches label="印章底座颜色" value={baseColor} onChange={(c) => { setBaseColor(c); customize('base_color', c); setStampBump((n) => n + 1); }} />
                  </div>
                </>
              )}
            </section>
          )}

          <div className="spread" style={{ paddingTop: 4 }}>
            <span className="lbl">数量</span>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn btn-w btn-sm" style={{ minWidth: 38, padding: 0 }} disabled={qty <= 1} onClick={() => { setQty(qty - 1); customize('quantity', String(qty - 1)); }}>−</button>
              <b className="num" style={{ minWidth: 26, textAlign: 'center' }}>{qty}</b>
              <button type="button" className="btn btn-w btn-sm" style={{ minWidth: 38, padding: 0 }} disabled={qty >= 8} onClick={() => { setQty(qty + 1); customize('quantity', String(qty + 1)); }}>+</button>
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
