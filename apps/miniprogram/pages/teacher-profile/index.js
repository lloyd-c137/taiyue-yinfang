const MEMBER = { STUDENT: '学生', TEACHER: '老师' };
const POINT_KIND = { GRANT: '奖励积分', DEDUCT: '积分调整', REVERSAL: '积分冲正' };
const ORDER = { QUEUED: '已下单', PREPARING: '准备中', READY: '待打印', PRINTING: '制作中', COMPLETED: '待交付', PICKED_UP: '已交付', CANCELLED: '已取消', EXCEPTION: '处理中', CLOSED: '已处理', REJECTED: '未通过', PAUSED: '已暂停', STARTING: '准备开打' };
const { requireAuthenticated } = require('../../lib/auth');
const { formatDate: dateLabel } = require('../../lib/datetime');

Page({
  data: { id: '', profile: null, loading: false, error: '' },
  onLoad(query) { this.setData({ id: query.id || '' }); },
  onShow() {
    if (!requireAuthenticated(getApp(), wx, ['ADMIN', 'TECH'], '教师档案仅管理员和 TECH 可查看')) return;
    if (this.data.id) this.load();
  },
  onPullDownRefresh() { return Promise.resolve().then(() => this.data.id && this.load()).finally(() => wx.stopPullDownRefresh()); },
  async load() {
    if (!requireAuthenticated(getApp(), wx, ['ADMIN', 'TECH'], '教师档案仅管理员和 TECH 可查看')) return;
    this.setData({ loading: true, error: '' });
    try {
      const result = await getApp().request('/admin/profiles/teachers/' + encodeURIComponent(this.data.id));
      const timezone = result.timezone;
      const profile = {
        ...result,
        teacher: { ...result.teacher, createdDate: dateLabel(result.teacher.createdAt, timezone), lastLoginDate: dateLabel(result.teacher.lastLoginAt, timezone) || '暂无登录记录' },
        classes: (result.classes || []).map((item) => ({ ...item, roleLabel: MEMBER[item.role] || item.role })),
        history: (result.history || []).map((item, index) => ({ ...item, rowKey: `${item.classId}-${item.fromAt}-${index}`, dateLabel: dateLabel(item.fromAt, timezone), endLabel: dateLabel(item.untilAt, timezone) })),
        teachingActions: (result.teachingActions || []).slice(0, 40).map((item) => ({ ...item, dateLabel: dateLabel(item.lessonAt, timezone) })),
        attendanceActions: (result.attendanceActions || []).slice(0, 60).map((item) => ({ ...item, dateLabel: dateLabel(item.at, timezone), lessonDate: dateLabel(item.lessonAt, timezone) })),
        points: (result.points || []).slice(0, 80).map((item) => ({ ...item, dateLabel: dateLabel(item.at, timezone), kindLabel: POINT_KIND[item.kind] || item.kind })),
        helpedOrders: (result.helpedOrders || []).slice(0, 40).map((item) => ({ ...item, dateLabel: dateLabel(item.at, timezone), statusLabel: ORDER[item.status] || item.status, pickedUpDate: dateLabel(item.pickedUpAt, timezone) }))
      };
      this.setData({ profile });
    } catch (error) { this.setData({ error: error.message || '教师档案加载失败' }); }
    finally { this.setData({ loading: false }); }
  }
});
