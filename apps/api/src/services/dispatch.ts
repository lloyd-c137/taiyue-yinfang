import { COLORS, colorById } from '@taiyue/shared';
import { Env, one, all, getSettings, storeTime, storeTz } from '../lib/core';
import type { TaskRow } from './tasks';

export interface PrinterRow {
  id: string; store_id: string; name: string; model: string; serial: string; lan_ip: string; access_code_enc: string | null; driver: string; gateway_id: string | null;
  status: string; maintenance: number; maintenance_note: string | null; needs_bed_clear: number; current_task_id: string | null;
  telemetry_json: string | null; last_telemetry_at: string | null;
}
export interface Telemetry {
  gcodeState?: string; progress?: number; remainingMin?: number; layer?: number; totalLayers?: number; nozzle?: number; bed?: number;
  nozzleTarget?: number | null; bedTarget?: number | null; chamberTemperature?: number | null;
  partFanSpeed?: number | null; auxiliaryFanSpeed?: number | null; chamberFanSpeed?: number | null;
  speedLevel?: number | null; speedMultiplier?: number | null; currentStage?: string | number | null; gcodeFile?: string | null;
  ams?: { slot: number; hex: string; material: string; remain?: number }[]; hms?: { code: string; severity: 'fatal' | 'serious' | 'common' | 'info'; text?: string }[];
  amsDevices?: unknown[]; externalSpool?: unknown; airduct?: unknown; wifiSignal?: string | null; camera?: unknown;
  functions?: unknown; sdcard?: unknown; fieldMeta?: Record<string, { source: string; observedAt: string; type: string }>;
  source?: string; jobName?: string; firmware?: string;
  chamberLight?: 'on' | 'off';
}
export const telemetryOf = (p: PrinterRow): Telemetry => (p.telemetry_json ? JSON.parse(p.telemetry_json) : {});

function hexDist(a: string, b: string) {
  const pa = a.replace('#', ''), pb = b.replace('#', '');
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16) || 0;
  return Math.abs(ch(pa, 0) - ch(pb, 0)) + Math.abs(ch(pa, 2) - ch(pb, 2)) + Math.abs(ch(pa, 4) - ch(pb, 4));
}
/** 料盘里与颜色最接近的槽位（误差足够小才算有） */
export function findSlot(t: Telemetry, colorId: string): number | null {
  const c = colorById(colorId); if (!c) return null;
  let best: { slot: number; d: number } | null = null;
  for (const tray of t.ams ?? []) {
    if ((tray.remain ?? 100) <= 0 || tray.material?.toUpperCase() !== c.material) continue;
    const d = hexDist(tray.hex, c.hex);
    if (!best || d < best.d) best = { slot: tray.slot, d };
  }
  return best && best.d <= 90 ? best.slot : null;
}

export async function gatewayOnline(db: D1Database, storeId: string) {
  const g = await one<{ last_seen_at: string }>(db, 'SELECT last_seen_at FROM gateways WHERE store_id=? AND revoked_at IS NULL ORDER BY last_seen_at DESC LIMIT 1', storeId);
  return !!g?.last_seen_at && Date.now() - Date.parse(g.last_seen_at) < 30_000;
}

export interface Check { id: string; label: string; ok: boolean; detail?: string; fix?: string }

/** 启动前检查（05 文档 §3）。前端展示用，PrinterLock（StoreHub）内会重新计算。 */
export async function startChecks(env: Env, t: TaskRow, p: PrinterRow, gwOnline: boolean): Promise<{ checks: Check[]; slots: { handle: number | null; base: number | null } }> {
  const s = await getSettings(env.DB);
  const tz = await storeTz(env.DB, t.store_id);
  const tel = telemetryOf(p);
  const fresh = !!p.last_telemetry_at && Date.now() - Date.parse(p.last_telemetry_at) < s.telemetryFreshSeconds * 1000;
  const severe = (tel.hms ?? []).filter((h) => h.severity === 'fatal' || h.severity === 'serious');
  const hs = findSlot(tel, t.handle_color);
  const bs = t.base_color ? findSlot(tel, t.base_color) : null;
  const hc = colorById(t.handle_color)?.name ?? t.handle_color, bc = t.base_color ? colorById(t.base_color)?.name : null;
  const time = storeTime(tz);
  const inWindow = time >= s.printStartFrom && time <= s.printStartTo;
  const checks: Check[] = [
    { id: 'gateway', label: '门店网关在线', ok: gwOnline, fix: '检查店里那台小电脑有没有开机、网线有没有插好' },
    { id: 'idle', label: '打印机空着', ok: p.status === 'IDLE' && !p.maintenance && !p.needs_bed_clear && !p.current_task_id,
      detail: p.needs_bed_clear ? '上一件还没清理平台' : p.maintenance ? '在修' : undefined, fix: p.needs_bed_clear ? '先清理平台，再点「平台已清理好」' : '换一台空着的打印机' },
    { id: 'fresh', label: '打印机连得上', ok: fresh, fix: '检查打印机电源和网络' },
    { id: 'hms', label: '没有故障', ok: severe.length === 0, detail: severe.map((h) => h.text ?? h.code).join('；') || undefined, fix: '到打印机屏幕上处理故障后再试' },
    { id: 'colors', label: '料对得上', ok: hs != null && (!t.base_color || bs != null),
      detail: hs == null ? `打印机里没有${hc}料` : t.base_color && bs == null ? `打印机里没有${bc}料` : undefined, fix: '换好料了，再看一下' },
    { id: 'file', label: '打印文件准备好了', ok: !!t.artifact_key, fix: '等一下，系统正在准备' },
    ...(p.driver === 'LAN' && p.model === 'Bambu Lab P2S' ? [{ id: 'print-ready', label: '设备已通过 PRINT_READY 验收', ok: (p as any).activation_level === 'PRINT_READY', detail: '当前 P2S 仅完成 CONNECTED 接入；现场打印验收尚未完成', fix: '完成 P2S PRINT_READY 安全验收后再试' }] : []),
    { id: 'window', label: '在允许打印的时间', ok: inWindow, detail: inWindow ? undefined : `允许时间 ${s.printStartFrom}–${s.printStartTo}`, fix: '营业时间内有人看着再开始' },
  ];
  return { checks, slots: { handle: hs, base: bs } };
}

export async function suggestPrinter(env: Env, t: TaskRow, printers: PrinterRow[], gwOnline: boolean) {
  let best: { printer: PrinterRow; checks: Check[] } | null = null;
  for (const p of printers) {
    const { checks } = await startChecks(env, t, p, gwOnline);
    const okCount = checks.filter((c) => c.ok).length;
    if (!best || okCount > best.checks.filter((c) => c.ok).length) best = { printer: p, checks };
    if (checks.every((c) => c.ok)) return { printer: p, checks };
  }
  return best;
}

export { COLORS, all };
