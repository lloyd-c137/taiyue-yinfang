import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  computeModuleImpact,
  DEFAULT_MODULES,
  MODULE_META,
  MODULE_PRESETS,
  type ModuleKey,
  type StoreModules,
} from '@taiyue/shared';
import { api } from '../../lib/api';
import { Icon, Loading, Toast } from '../../components/ui';

const GROUP_LABELS: Record<string, { title: string; sub: string }> = {
  core_optional: { title: '门店可选业务模块', sub: '按门店实际教学与兑换流程按需开关，关闭不删历史数据。' },
  store_experience: { title: '门店体验与展示', sub: '控制门店端是否展示经营看板与新手练习沙盒。' },
  experiment_print: { title: '实验与打印控制', sub: '控制实验采集入口与打印下发方式。' },
};

export function ModuleToggles() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['modules'], queryFn: () => api<{ modules: StoreModules; printMode: string }>('/tech/modules') });
  const [draft, setDraft] = useState<StoreModules | null>(null);
  const [toast, setToast] = useState<{ m: string; ok: boolean } | null>(null);

  useEffect(() => {
    if (q.data?.modules && !draft) setDraft(q.data.modules);
  }, [q.data?.modules, draft]);

  const saved = q.data?.modules ?? DEFAULT_MODULES;
  const current = draft ?? saved;
  const impact = computeModuleImpact(saved, current);
  const changedKeys = (Object.keys(saved) as ModuleKey[]).filter((k) => saved[k] !== impact.resolved[k]);
  const dirty = changedKeys.length > 0;

  const save = useMutation({
    mutationFn: (next: StoreModules) => api<{ modules: StoreModules; cascadedOff: ModuleKey[]; warnings: string[] }>('/tech/modules', { method: 'PUT', body: next }),
    onSuccess: (res) => {
      setDraft(res.modules);
      setToast({ m: '已保存 · 门店工作台已实时同步生效', ok: true });
      qc.invalidateQueries({ queryKey: ['modules'] });
      qc.invalidateQueries({ queryKey: ['me'] });
      qc.invalidateQueries({ queryKey: ['settings'] });
      qc.invalidateQueries({ queryKey: ['today'] });
    },
    onError: (e: any) => setToast({ m: e.message || '保存失败', ok: false }),
  });

  if (q.isLoading && !draft) return <Loading />;

  const toggle = (key: ModuleKey) => {
    const nextVal = !current[key];
    const { resolved } = computeModuleImpact(current, { [key]: nextVal });
    setDraft(resolved);
  };

  const applyPreset = (mods: StoreModules) => {
    setDraft({ ...mods });
  };

  const metaByKey = new Map(MODULE_META.map((m) => [m.key, m]));

  return (
    <div className="col" style={{ gap: 22 }}>
      <div className="spread" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 14 }}>
        <div className="col" style={{ gap: 6 }}>
          <h1 className="pg-h1">功能开关</h1>
          <p className="note">统一治理门店工作台与平台可选模块。核心基座（分班学生、商品图鉴、兑换下单、打印交付、实验数据记录）始终保持开启。</p>
        </div>
        <div className="row" style={{ gap: 10 }}>
          {dirty && <button className="btn btn-w btn-sm" onClick={() => setDraft({ ...saved })}>还原</button>}
          <button className="btn btn-primary btn-sm" disabled={!dirty || save.isPending} onClick={() => save.mutate(impact.resolved)}>
            {save.isPending ? '正在同步…' : dirty ? `保存变更（${changedKeys.length} 项）` : '已是最新'}
          </button>
        </div>
      </div>

      {/* 快捷预设 */}
      <section className="col" style={{ gap: 10 }}>
        <span className="eyebrow">快捷配置预设</span>
        <div className="preset-grid">
          {MODULE_PRESETS.map((preset) => {
            const active = (Object.keys(preset.modules) as ModuleKey[]).every((k) => current[k] === preset.modules[k]);
            return (
              <button key={preset.id} type="button" className={`card preset-card${active ? ' on' : ''}`} onClick={() => applyPreset(preset.modules)}>
                <div className="spread" style={{ width: '100%' }}>
                  <b style={{ fontSize: 16 }}>{preset.name}</b>
                  {active && <span className="pill p-bam">当前匹配</span>}
                </div>
                <p className="note" style={{ fontSize: 13, textAlign: 'left', lineHeight: 1.5 }}>{preset.subtitle}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 级联与变更提醒 */}
      {dirty && (
        <div className="callout callout-amber a-fade" role="status">
          <Icon n="alert" s={20} />
          <div className="col" style={{ gap: 4, flex: 1 }}>
            <b>待保存变更：{changedKeys.map((k) => `${metaByKey.get(k)?.name}（${impact.resolved[k] ? '开启' : '关闭'}）`).join('、')}</b>
            {impact.warnings.map((w, i) => <span key={i} className="note" style={{ color: 'inherit', opacity: 0.9 }}>{w}</span>)}
          </div>
        </div>
      )}

      {/* 分组开关卡片 */}
      {(['core_optional', 'store_experience', 'experiment_print'] as const).map((groupKey) => {
        const g = GROUP_LABELS[groupKey];
        const items = MODULE_META.filter((m) => m.group === groupKey);
        return (
          <section key={groupKey} className="col" style={{ gap: 10 }}>
            <div>
              <h2 className="sec">{g.title}</h2>
              <p className="note" style={{ fontSize: 13, marginTop: 2 }}>{g.sub}</p>
            </div>
            <div className="card mod-list">
              {items.map((m) => {
                const on = current[m.key];
                const blockedBy = m.hardRequires.filter((req) => !current[req]);
                const disabled = blockedBy.length > 0;
                const changed = saved[m.key] !== on;
                return (
                  <div key={m.key} className={`mod-row${changed ? ' is-dirty' : ''}${disabled ? ' is-locked' : ''}`}>
                    <div className="col" style={{ flex: 1, gap: 4, minWidth: 0 }}>
                      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <b style={{ fontSize: 15.5 }}>{m.name}</b>
                        <code className="code-tag">{m.key}</code>
                        {changed && <span className="pill p-amber">未保存</span>}
                        {disabled && (
                          <span className="pill p-gray">
                            需先开启：{blockedBy.map((b) => metaByKey.get(b)?.name ?? b).join('、')}
                          </span>
                        )}
                      </div>
                      <p className="note" style={{ fontSize: 13.5, lineHeight: 1.5 }}>{m.description}</p>
                      <p className="note" style={{ fontSize: 12.5, opacity: 0.85 }}>关闭影响：{m.offEffect}</p>
                      {m.softDepends.length > 0 && (
                        <span className="note" style={{ fontSize: 12 }}>
                          弱关联：{m.softDepends.map((d) => `${metaByKey.get(d)?.name ?? d}（${current[d] ? '已开' : '已关'}）`).join(' · ')}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-label={m.name}
                      disabled={disabled}
                      className={`ios-switch${on ? ' on' : ''}`}
                      onClick={() => toggle(m.key)}
                    >
                      <span className="ios-knob" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {toast && <Toast msg={toast.m} ok={toast.ok} onDone={() => setToast(null)} />}
    </div>
  );
}
