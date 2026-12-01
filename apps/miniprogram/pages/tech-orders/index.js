const { requireAuthenticated } = require('../../lib/auth');
const { formatDateTime } = require('../../lib/datetime');

const TABS = [
  { id: 'new', label: '新订单' },
  { id: 'printing', label: '打印中' },
  { id: 'done', label: '待交付' },
  { id: 'problem', label: '有问题' },
];

Page({
  data: {
    tabs: TABS,
    activeTab: 'new',
    counts: { new: 0, printing: 0, done: 0, problem: 0 },
    items: [],
    loading: false,
    busyId: '',
    error: '',
  },
  onShow() {
    if (!requireAuthenticated(getApp(), wx, ['TECH'], '打印接单仅 TECH 可用')) return;
    this.load();
  },
  onPullDownRefresh() {
    return Promise.resolve().then(() => this.load()).finally(() => wx.stopPullDownRefresh());
  },
  switchTab(e) {
    const activeTab = e.currentTarget.dataset.tab;
    if (!activeTab || activeTab === this.data.activeTab) return;
    this.setData({ activeTab });
    this.load();
  },
  async load() {
    if (!requireAuthenticated(getApp(), wx, ['TECH'], '打印接单仅 TECH 可用')) return;
    this.setData({ loading: true, error: '' });
    try {
      const res = await getApp().request(`/tech/orders?tab=${encodeURIComponent(this.data.activeTab)}`);
      const items = (res.items || []).map((o) => ({
        ...o,
        createdLabel: o.createdAt ? formatDateTime(o.createdAt, 'Asia/Shanghai') : '',
        itemSummary: `${o.model?.title || o.handle?.title || '3D 模型'}${o.quantity > 1 ? ` × ${o.quantity}` : ''}`,
        sealSummary: o.seal ? `刻字「${o.seal.text}」· ${o.seal.styleName} · ${o.seal.colorName || ''}` : '仅把手，不刻印章',
      }));
      this.setData({ items, counts: res.counts || { new: 0, printing: 0, done: 0, problem: 0 } });
    } catch (error) {
      this.setData({ error: error.message || '订单加载失败' });
    } finally {
      this.setData({ loading: false });
    }
  },
  async runAction(e) {
    const { id, action } = e.currentTarget.dataset;
    if (!id || !action || this.data.busyId) return;
    this.setData({ busyId: id, error: '' });
    try {
      await getApp().request(`/tech/orders/${encodeURIComponent(id)}/${action}`, { method: 'POST', data: {} });
      wx.showToast({ title: action === 'start' ? '已开始打印' : action === 'finish' ? '已标记打好' : '操作成功', icon: 'success' });
      await this.load();
    } catch (error) {
      this.setData({ error: error.message || '操作失败' });
    } finally {
      this.setData({ busyId: '' });
    }
  },
});
