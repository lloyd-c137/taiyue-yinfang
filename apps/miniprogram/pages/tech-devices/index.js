const PRINTER_STATUS = { IDLE: '空闲', RESERVED: '已分配任务', PRINTING: '打印中', PAUSED: '已暂停', ERROR: '异常', MAINTENANCE: '维护中', NEEDS_BED_CLEAR: '等待清理平台', OFFLINE: '离线' };
const DRIVER = { LAN: '局域网直连', GATEWAY: '网关连接', MANUAL: '人工打印' };
const HMS_LEVEL = { fatal: '严重', serious: '故障', common: '提醒', info: '信息' };
const { requireAuthenticated } = require('../../lib/auth');
const { formatDateTime, formatTime } = require('../../lib/datetime');
const formatStoreTime = (value, timezone) => value ? formatDateTime(value, timezone) : '尚无遥测';

Page({
  data: { printers: [], gateways: [], gatewayOnline: false, loading: false, error: '', refreshLabel: '' },
  onShow() {
    if (!requireAuthenticated(getApp(), wx, ['TECH'], '设备巡检仅 TECH 可用')) return;
    this.load();
  },
  onPullDownRefresh() { return Promise.resolve().then(() => this.load()).finally(() => wx.stopPullDownRefresh()); },
  async load() {
    if (!requireAuthenticated(getApp(), wx, ['TECH'], '设备巡检仅 TECH 可用')) return;
    const requestId = this.loadRequestId = (this.loadRequestId || 0) + 1;
    this.setData({ loading: true, error: '' });
    try {
      const result = await getApp().request('/admin/printers');
      if (requestId !== this.loadRequestId) return;
      const timezone = result.timezone || 'Asia/Shanghai';
      const freshnessWindow = Number.isFinite(result.telemetryFreshSeconds) ? result.telemetryFreshSeconds * 1000 : null;
      const gatewayRows = result.gateways || [];
      const printers = (result.items || []).map((item) => {
        const telemetryAge = item.lastTelemetryAt ? Math.max(0, Date.now() - Date.parse(item.lastTelemetryAt)) : null;
        const gateway = gatewayRows.find((row) => row.id === item.gatewayId);
        const seriousAlerts = (item.telemetry?.hms || []).filter((warning) => ['fatal', 'serious'].includes(warning.severity));
        return {
          ...item,
          statusLabel: PRINTER_STATUS[item.status] || item.status,
          driverLabel: DRIVER[item.driver] || item.driver || '未记录连接方式',
          gatewayLabel: gateway?.name || '未连接网关',
          gatewayStateLabel: !gateway ? '未绑定' : gateway.revokedAt ? '已撤销' : gateway.online ? '在线' : '离线',
          telemetryLabel: formatStoreTime(item.lastTelemetryAt, timezone),
          telemetryStateLabel: telemetryAge == null ? '无遥测' : freshnessWindow == null ? '新鲜度规则未返回' : telemetryAge <= freshnessWindow ? '遥测新鲜' : '遥测已过期',
          nozzleLabel: item.telemetry?.nozzle == null ? '—' : `${item.telemetry.nozzle}°C`,
          bedLabel: item.telemetry?.bed == null ? '—' : `${item.telemetry.bed}°C`,
          progressLabel: item.telemetry?.progress == null ? '—' : `${item.telemetry.progress}%`,
          remainingLabel: item.telemetry?.remainingMin == null ? '—' : `${item.telemetry.remainingMin} 分钟`,
          seriousAlerts: seriousAlerts.map((warning) => ({ ...warning, severityLabel: HMS_LEVEL[warning.severity] || warning.severity, label: warning.text || warning.code || '设备报告异常' })),
          amsRows: (item.telemetry?.ams || []).map((tray) => ({ ...tray, slotLabel: Number.isFinite(tray.slot) ? tray.slot + 1 : '未知', materialLabel: tray.material || '材料未识别', remainingLabel: tray.remain == null ? '余量未知' : `余量 ${tray.remain}` }))
        };
      });
      const gateways = gatewayRows.map((gateway) => ({ ...gateway, seenLabel: gateway.lastSeenAt ? formatStoreTime(gateway.lastSeenAt, timezone) : '尚未连接' }));
      this.setData({ printers, gateways, gatewayOnline: !!result.gatewayOnline, refreshLabel: `最近读取 ${formatTime(new Date())}` });
    } catch (error) {
      if (requestId === this.loadRequestId) this.setData({ error: error.message || '设备状态读取失败' });
    } finally {
      if (requestId === this.loadRequestId) this.setData({ loading: false });
    }
  }
});
