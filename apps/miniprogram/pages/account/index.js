const { requireAuthenticated } = require('../../lib/auth');

const ROLE_LABELS = {
  ADMIN: '店长 / 管理员',
  TEACHER: '任课老师',
  TECH: '技术员（平台管理员）',
};

Page({
  data: { user: null, roleLabel: '', apiBase: '' },
  onShow() {
    const app = getApp();
    if (!requireAuthenticated(app, wx)) return;
    const user = app.globalData.user;
    this.setData({ user, roleLabel: ROLE_LABELS[user?.role] || user?.role || '', apiBase: app.globalData.apiBase || '' });
  },
  async onPullDownRefresh() {
    try {
      const result = await getApp().request('/auth/me');
      if (!result.user) return getApp().clearSession();
      getApp().globalData.user = result.user;
      this.setData({ user: result.user, roleLabel: ROLE_LABELS[result.user.role] || result.user.role || '' });
    } catch (error) { wx.showToast({ title: error.message || '账号信息暂时无法刷新', icon: 'none' }); }
    finally { wx.stopPullDownRefresh(); }
  },
  logout() {
    const app = getApp();
    const actorId = app.globalData.user?.id;
    let pendingCount = 0;
    try {
      const keys = wx.getStorageInfoSync?.().keys || [];
      pendingCount = keys.filter((key) => key.startsWith('ty_miniprogram_pending_')
        && (key.includes(`:${actorId}:`) || key.endsWith(`:${actorId}`))).length;
    } catch (_) { /* Storage inventory is optional; local logout must remain available. */ }
    const pendingNotice = pendingCount
      ? `\n\n发现 ${pendingCount} 项尚未确认的操作。本设备会保留这些请求以便安全核对；退出不会取消服务器操作。请勿重复提交，重新登录后先核对结果。`
      : '';
    wx.showModal({ title: '退出登录', content: `退出后需要重新输入账号和密码。${pendingNotice}`, confirmText: '退出登录', success: async ({ confirm }) => {
      if (!confirm) return;
      try { await app.request('/auth/logout', { method: 'POST' }); } catch (_) { /* 本地退出仍需完成 */ }
      app.clearSession();
    } });
  }
});
