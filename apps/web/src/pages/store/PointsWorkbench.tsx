import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useMe } from '../../lib/auth';
import { Avatar, Coin, Empty, Icon, Loading } from '../../components/ui';

const SCORE_PRESETS = [5, 10, 20, 50];

/**
 * 移动端优先 · 极简直观「给学生登分」工作台（老师端默认首页）
 * - 顶部「登分数值栏」支持预设分值 + 老师直接手动输入任意分值（1–500），全列表主按钮实时同步
 * - 每位学生卡片右侧：大按钮 1 秒按当前分值加分 + 「自填」行内输入框随时给单人输入任意分值
 * - 点击学生左侧头像/选框可多选，底部贴合拇指区弹出批量确认条；记错随时一键撤回
 */
export function PointsWorkbench() {
  const me = useMe();
  const qc = useQueryClient();
  const [classId, setClassId] = useState('');
  const [kw, setKw] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [presetAmt, setPresetAmt] = useState(10);
  const [customAmt, setCustomAmt] = useState('');
  const [reason, setReason] = useState('课堂表现好');

  // 单人行内自定义输入状态（点某位学生的「自填」展开）
  const [inlineId, setInlineId] = useState<string | null>(null);
  const [inlineVal, setInlineVal] = useState('');

  const [burstMap, setBurstMap] = useState<Record<string, { label: string; seq: number }>>({});
  const [toast, setToast] = useState<{ m: string; ok: boolean; undoBatchId?: string } | null>(null);
  const burstSeq = useRef(0);
  const toastTimer = useRef<number | null>(null);
  const inlineInputRef = useRef<HTMLInputElement | null>(null);

  const classesQ = useQuery({ queryKey: ['classes'], queryFn: () => api<{ items: { id: string; name: string; students?: number }[] }>('/classes') });
  const studentsQ = useQuery({
    queryKey: ['students', classId, kw],
    queryFn: () => api<{ items: { id: string; name: string; available: number; classes: string | null }[] }>(`/students?${new URLSearchParams({ ...(classId ? { classId } : {}), ...(kw.trim() ? { q: kw.trim() } : {}) })}`),
  });
  const reasonsQ = useQuery({
    queryKey: ['reasons'],
    queryFn: () => api<{ items: { id: string; direction: string; label: string; defaultAmount: number }[] }>('/reason-templates'),
  });
  const quotaQ = useQuery({ queryKey: ['quota'], queryFn: () => api<{ granted: number; limit: number }>('/points/quota'), enabled: me.role === 'TEACHER' });

  const students = studentsQ.data?.items ?? [];
  const addReasons = useMemo(
    () => (reasonsQ.data?.items ?? []).filter((r) => r.direction === 'ADD'),
    [reasonsQ.data?.items],
  );

  useEffect(() => {
    if (addReasons.length && !addReasons.some((r) => r.label === reason)) {
      setReason(addReasons[0].label);
    }
  }, [addReasons, reason]);

  useEffect(() => {
    if (inlineId) {
      requestAnimationFrame(() => inlineInputRef.current?.focus());
    }
  }, [inlineId]);

  const showToast = (next: { m: string; ok: boolean; undoBatchId?: string }) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast(next);
    toastTimer.current = window.setTimeout(() => setToast(null), 5500);
  };

  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); }, []);

  const grantMut = useMutation({
    mutationFn: (payload: { studentIds: string[]; amount: number; reason: string }) =>
      api<{ batchId: string; total: number; results: { studentId: string; name: string; available: number }[] }>('/points/grants', {
        body: { ...payload, direction: 'ADD' },
      }),
    onSuccess: (res, vars) => {
      setSelectedIds([]);
      setInlineId(null);
      setInlineVal('');
      qc.invalidateQueries({ queryKey: ['students'] });
      qc.invalidateQueries({ queryKey: ['quota'] });
      qc.invalidateQueries({ queryKey: ['points'] });
      const seq = ++burstSeq.current;
      const patch: Record<string, { label: string; seq: number }> = {};
      for (const sid of vars.studentIds) patch[sid] = { label: `+${vars.amount}`, seq };
      setBurstMap((prev) => ({ ...prev, ...patch }));
      window.setTimeout(() => {
        setBurstMap((prev) => {
          const next = { ...prev };
          for (const sid of vars.studentIds) {
            if (next[sid]?.seq === seq) delete next[sid];
          }
          return next;
        });
      }, 1400);
      const who = res.results.length === 1 ? res.results[0].name : `${res.results.length} 位学生`;
      showToast({ m: `${who} +${vars.amount} 分 · ${vars.reason}`, ok: true, undoBatchId: res.batchId });
    },
    onError: (e: any) => showToast({ m: e.message || '登分失败', ok: false }),
  });

  const undoMut = useMutation({
    mutationFn: (batchId: string) => api(`/points/grants/${encodeURIComponent(batchId)}/undo`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['students'] });
      qc.invalidateQueries({ queryKey: ['quota'] });
      qc.invalidateQueries({ queryKey: ['points'] });
      showToast({ m: '已撤回刚才的登分', ok: true });
    },
    onError: (e: any) => showToast({ m: e.message || '撤回失败', ok: false }),
  });

  const toggle = (id: string) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const allSelected = students.length > 0 && selectedIds.length === students.length;

  const activeAmount = customAmt ? Number(customAmt) : presetAmt;
  const activeValid = Number.isInteger(activeAmount) && activeAmount >= 1 && activeAmount <= 500;
  const effectiveReason = reason || '课堂表现好';

  const inlineNum = Number(inlineVal);
  const inlineValid = Number.isInteger(inlineNum) && inlineNum >= 1 && inlineNum <= 500;

  const openInline = (studentId: string) => {
    if (inlineId === studentId) {
      setInlineId(null);
      return;
    }
    setInlineId(studentId);
    setInlineVal('');
  };

  const submitInline = (studentId: string) => {
    if (!inlineValid || grantMut.isPending) return;
    grantMut.mutate({
      studentIds: [studentId],
      amount: inlineNum,
      reason: effectiveReason,
    });
  };

  return (
    <div className={`col pts-page${selectedIds.length > 0 ? ' has-dock' : ''}`} style={{ gap: 12 }}>
      {/* 顶部标题 + 额度 + 全选 */}
      <div className="spread" style={{ alignItems: 'center', gap: 10 }}>
        <div className="col" style={{ gap: 2 }}>
          <h1 className="pg-h1">给学生登分</h1>
          <span className="note" style={{ fontSize: 12.5 }}>选分或手动输入数值，点学生右侧 1 秒加分</span>
        </div>
        <div className="row" style={{ gap: 8, flexShrink: 0 }}>
          {quotaQ.data && (
            <span className="pill p-amber num" style={{ height: 28, fontSize: 12 }}>
              今日 {quotaQ.data.granted}/{quotaQ.data.limit}
            </span>
          )}
          {students.length > 0 && (
            <button
              type="button"
              className={`btn btn-sm ${allSelected ? 'btn-primary' : 'btn-w'}`}
              style={{ minHeight: 34, padding: '0 12px', fontSize: 13 }}
              onClick={() => setSelectedIds(allSelected ? [] : students.map((s) => s.id))}
            >
              {allSelected ? '取消全选' : `全选(${students.length})`}
            </button>
          )}
        </div>
      </div>

      {/* 登分数值与理由控制台（预设分值 + 手动输入任意数值 + 理由胶囊） */}
      <section className="card score-control-card" aria-label="登分分值设置">
        <div className="score-control-row">
          <div className="score-presets-row" style={{ flex: 1 }}>
            {SCORE_PRESETS.map((p) => {
              const on = !customAmt && presetAmt === p;
              return (
                <button
                  key={p}
                  type="button"
                  className={`score-preset-chip num${on ? ' on' : ''}`}
                  onClick={() => { setPresetAmt(p); setCustomAmt(''); }}
                >
                  +{p}
                </button>
              );
            })}
          </div>

          <div className="score-input-box score-input-inline">
            <span className="score-sign">+</span>
            <input
              className={`input num score-manual-input${customAmt ? ' active' : ''}`}
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="自填"
              aria-label="自定义登分数值"
              value={customAmt}
              onChange={(e) => setCustomAmt(e.target.value.replace(/\D/g, '').slice(0, 3))}
            />
            {customAmt ? (
              <button type="button" className="score-clear-btn" aria-label="清空自定义分值" onClick={() => setCustomAmt('')}>×</button>
            ) : (
              <span className="score-unit">分</span>
            )}
          </div>
        </div>

        {addReasons.length > 0 && (
          <div className="reason-strip-wrap">
            <span className="reason-label">理由</span>
            <div className="scroll-strip" style={{ flex: 1 }}>
              {addReasons.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={`reason-pill${reason === r.label ? ' on' : ''}`}
                  onClick={() => setReason(r.label)}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {customAmt && !activeValid && (
          <span className="err" style={{ fontSize: 12 }}>请输入 1 到 500 之间的整数分值</span>
        )}
      </section>

      {/* 班级横滑胶囊 + 紧凑搜索 */}
      <div className="col" style={{ gap: 8 }}>
        <div className="scroll-strip" role="tablist" aria-label="按班级筛选">
          <button
            type="button"
            role="tab"
            aria-selected={classId === ''}
            className={`pill-tab${classId === '' ? ' on' : ''}`}
            onClick={() => { setClassId(''); setSelectedIds([]); }}
          >
            全部班级
          </button>
          {(classesQ.data?.items ?? []).map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={classId === c.id}
              className={`pill-tab${classId === c.id ? ' on' : ''}`}
              onClick={() => { setClassId(c.id); setSelectedIds([]); }}
            >
              {c.name}
              {typeof c.students === 'number' ? <span className="num" style={{ opacity: 0.72, marginLeft: 4 }}>{c.students}</span> : null}
            </button>
          ))}
        </div>

        <div className="search-wrap">
          <span className="search-ico"><Icon n="search" s={16} /></span>
          <input
            className="input search-input"
            placeholder="搜姓名或拼音首字母…"
            value={kw}
            onChange={(e) => setKw(e.target.value)}
          />
          {kw && (
            <button type="button" className="search-clear" aria-label="清空搜索" onClick={() => setKw('')}>×</button>
          )}
        </div>
      </div>

      {/* 学生卡片列表（移动端全宽大触控行，桌面端两列网格） */}
      {studentsQ.isLoading ? <Loading /> : !students.length ? (
        <Empty text={kw ? '没有找到匹配的学生' : '当前班级还没有学生'} />
      ) : (
        <div className="student-grant-grid stagger">
          {students.map((s) => {
            const on = selectedIds.includes(s.id);
            const burst = burstMap[s.id];
            const isInlineOpen = inlineId === s.id;
            return (
              <div key={s.id} className={`card grant-card-wrap${on ? ' on' : ''}${isInlineOpen ? ' editing' : ''}`}>
                <div className="grant-card-main">
                  <button
                    type="button"
                    className="grant-select-hit"
                    aria-pressed={on}
                    onClick={() => toggle(s.id)}
                  >
                    <span className={`grant-check${on ? ' on' : ''}`} aria-hidden="true">
                      {on ? '✓' : ''}
                    </span>
                    <Avatar name={s.name} s={40} />
                    <div className="col" style={{ flex: 1, minWidth: 0, gap: 3, textAlign: 'left' }}>
                      <div className="row" style={{ gap: 6 }}>
                        <b className="grant-name">{s.name}</b>
                        {burst && (
                          <span key={burst.seq} className="pts-burst">
                            {burst.label}
                          </span>
                        )}
                      </div>
                      <span className="grant-balance num">
                        <Coin s={14} />
                        <b>{s.available}</b>
                        <span>分</span>
                      </span>
                    </div>
                  </button>

                  <div className="grant-actions">
                    <button
                      type="button"
                      className="quick-pts-btn primary num"
                      disabled={!activeValid || grantMut.isPending}
                      onClick={() => grantMut.mutate({
                        studentIds: [s.id],
                        amount: activeAmount,
                        reason: effectiveReason,
                      })}
                    >
                      {activeValid ? `+${activeAmount}` : '+?'}
                    </button>
                    <button
                      type="button"
                      className={`quick-pts-btn custom-trigger${isInlineOpen ? ' active' : ''}`}
                      onClick={() => openInline(s.id)}
                    >
                      {isInlineOpen ? '收起' : '自填'}
                    </button>
                  </div>
                </div>

                {/* 单人行内直接输入任意分值（点「自填」展开，键盘直出） */}
                {isInlineOpen && (
                  <form
                    className="inline-score-form"
                    onSubmit={(e) => { e.preventDefault(); submitInline(s.id); }}
                  >
                    <div className="score-input-box">
                      <span className="score-sign">+</span>
                      <input
                        ref={inlineInputRef}
                        className="input num score-manual-input"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder={`给${s.name}输分值`}
                        value={inlineVal}
                        onChange={(e) => setInlineVal(e.target.value.replace(/\D/g, '').slice(0, 3))}
                      />
                      <span className="score-unit">分</span>
                    </div>
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      style={{ minHeight: 40, padding: '0 16px', flexShrink: 0 }}
                      disabled={!inlineValid || grantMut.isPending}
                    >
                      确认{inlineValid ? ` +${inlineNum}` : ''}
                    </button>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 底部拇指区批量登分确认条（与顶部数值联动，也可直接在此改数值） */}
      {selectedIds.length > 0 && (
        <section className="card batch-dock" aria-label="批量登分">
          <div className="spread" style={{ gap: 8 }}>
            <div className="row" style={{ gap: 8 }}>
              <span className="batch-count num">已选 {selectedIds.length} 人</span>
              <span className="note" style={{ fontSize: 12.5 }}>{effectiveReason}</span>
            </div>
            <button type="button" className="link" style={{ fontSize: 13 }} onClick={() => setSelectedIds([])}>清空</button>
          </div>

          <div className="row" style={{ gap: 8 }}>
            <div className="score-input-box" style={{ flex: '0 0 124px' }}>
              <span className="score-sign">+</span>
              <input
                className="input num score-manual-input"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder={String(presetAmt)}
                aria-label="批量分值输入"
                value={customAmt}
                onChange={(e) => setCustomAmt(e.target.value.replace(/\D/g, '').slice(0, 3))}
              />
              <span className="score-unit">分</span>
            </div>

            <button
              type="button"
              className="btn btn-primary batch-submit-btn"
              style={{ flex: 1 }}
              disabled={!activeValid || grantMut.isPending}
              onClick={() => grantMut.mutate({
                studentIds: selectedIds,
                amount: activeAmount,
                reason: effectiveReason,
              })}
            >
              {grantMut.isPending
                ? '提交中…'
                : `给 ${selectedIds.length} 人 +${activeValid ? activeAmount : '?'} 分`}
            </button>
          </div>
        </section>
      )}

      {toast && (
        <div className={`toast-float${toast.ok ? '' : ' bad'}${selectedIds.length > 0 ? ' raised' : ''}`} role="status">
          <span className="toast-msg">{toast.m}</span>
          {toast.undoBatchId && (
            <button type="button" className="toast-action" disabled={undoMut.isPending} onClick={() => undoMut.mutate(toast.undoBatchId!)}>撤回</button>
          )}
          <button type="button" className="toast-close" aria-label="关闭" onClick={() => setToast(null)}>×</button>
        </div>
      )}
    </div>
  );
}
