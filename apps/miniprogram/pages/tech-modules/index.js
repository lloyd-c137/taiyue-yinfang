const { requireAuthenticated } = require('../../lib/auth');

const MODULE_META = [
  { key: 'points', name: '积分激励与账本', desc: '关闭后转为线下贴纸核销，不扣系统积分。' },
  { key: 'sealBase', name: '定制姓名印章底座', desc: '关闭后仅兑换玩具把手，不定制印章底座。' },
  { key: 'wishlist', name: '学生心愿单', desc: '关闭后商城隐藏收藏按钮。' },
  { key: 'schedule', name: '排课与今日课堂', desc: '关闭后隐藏排课、今天上课与到课记账。' },
  { key: 'coursePackages', name: '课包与课时账本', desc: '关闭后跳过自动扣减课时并隐藏课包管理。' },
  { key: 'followups', name: '缺课/续费跟进', desc: '关闭后店长侧隐藏跟进提醒列表。' },
  { key: 'storeAnalytics', name: '经营数据看板', desc: '关闭后仅 TECH 可看实验与数据。' },
  { key: 'autoPrint', name: '自动打印调度', desc: '开启为网关自动打印；关闭为技术员人工接单。' },
  { key: 'classroomExperiment', name: '课堂排版实验', desc: '依赖排课与今日课堂开关。' },
  { key: 'teacherQuickInterest', name: '老师 1 秒记兴趣', desc: '在老师端展示海报实验线下兴趣快录入口。' },
  { key: 'onboarding', name: '新手引导与练习', desc: '关闭后隐藏新手指引与练习模式。' },
];

Page({
  data: {
    items: [],
    printMode: 'MANUAL',
    loading: false,
    savingKey: '',
    error: '',
  },
  onShow() {
    if (!requireAuthenticated(getApp(), wx, ['TECH'], '功能开关仅 TECH 可用')) return;
    this.load();
  },
  onPullDownRefresh() {
    return Promise.resolve().then(() => this.load()).finally(() => wx.stopPullDownRefresh());
  },
  async load() {
    if (!requireAuthenticated(getApp(), wx, ['TECH'], '功能开关仅 TECH 可用')) return;
    this.setData({ loading: true, error: '' });
    try {
      const res = await getApp().request('/tech/modules');
      const modules = res.modules || {};
      const items = MODULE_META.map((m) => ({ ...m, enabled: !!modules[m.key] }));
      this.setData({ items, printMode: res.printMode || 'MANUAL' });
    } catch (error) {
      this.setData({ error: error.message || '功能开关读取失败' });
    } finally {
      this.setData({ loading: false });
    }
  },
  async toggleModule(e) {
    const key = e.currentTarget.dataset.key;
    const enabled = !!e.detail.value;
    if (!key || this.data.savingKey) return;
    this.setData({ savingKey: key, error: '' });
    try {
      const res = await getApp().request('/tech/modules', { method: 'PUT', data: { [key]: enabled } });
      const modules = res.modules || {};
      const items = MODULE_META.map((m) => ({ ...m, enabled: !!modules[m.key] }));
      if (getApp().globalData.user) getApp().globalData.user.modules = modules;
      this.setData({ items, printMode: res.printMode || 'MANUAL' });
      const warn = Array.isArray(res.warnings) && res.warnings.length ? res.warnings[0] : '已保存并热生效';
      wx.showToast({ title: warn, icon: 'none' });
    } catch (error) {
      this.setData({ error: error.message || '更新失败' });
      this.load();
    } finally {
      this.setData({ savingKey: '' });
    }
  },
});
