const STATUS_NAMES = {
  QUEUED: '已下单', PREPARING: '正在准备', READY: '等待打印', STARTING: '准备开打', PRINTING: '正在制作',
  PAUSED: '暂时暂停', COMPLETED: '做好了，待交付', PICKED_UP: '已交给学生', CANCELLED: '已取消并退回积分',
  EXCEPTION: '制作遇到问题', CLOSED: '已处理', REJECTED: '未通过'
};
const ISSUE_TYPES = [
  { value: 'BAD_PRINT', label: '没做好' },
  { value: 'BROKEN', label: '断了 / 坏了' },
  { value: 'WRONG_TEXT', label: '字不对' },
  { value: 'OTHER', label: '其他' }
];
const ISSUE_LABELS = Object.fromEntries(ISSUE_TYPES.map((item) => [item.value, item.label]));
const { requireAuthenticated } = require('../../lib/auth');
const { formatDateTime: formatStoreTime } = require('../../lib/datetime');

Page({
  data: { tab: 'ready', query: '', items: [], loading: false, error: '', busyId: '', covers: {}, selectedTaskId: '', taskDetail: null, issueTypes: ISSUE_TYPES, issueTypeIndex: 0, issueDescription: '', issueKey: '', pendingIssue: null, cancelReason: '', pendingCancel: null, pendingPickup: null, detailLoading: false },
  onShow() { if (requireAuthenticated(getApp(), wx, ['TEACHER', 'ADMIN', 'TECH'])) this.loadItems(); },
  onSessionReady() { this.loadItems(); },
  onPullDownRefresh() { return Promise.resolve().then(() => this.loadItems()).finally(() => wx.stopPullDownRefresh()); },
  onQueryInput(e) { this.setData({ query: e.detail.value }); },
  async search() { await this.loadItems(); },
  changeTab(e) { this.setData({ tab: e.currentTarget.dataset.tab }); this.loadItems(); },
  async openDetail(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ selectedTaskId: id, taskDetail: null, detailLoading: true, error: '', issueTypeIndex: 0, issueDescription: '', issueKey: '', pendingIssue: null, cancelReason: '' });
    try {
      const detail = await getApp().request(`/tasks/${encodeURIComponent(id)}`);
      const timezone = detail.timezone || 'Asia/Shanghai';
      this.setData({ taskDetail: { ...detail, canCancel: ['QUEUED', 'PREPARING', 'READY', 'STARTING', 'PRINTING', 'PAUSED'].includes(detail.task?.status),
        events: (detail.events || []).map((item) => ({ ...item, createdAtLabel: formatStoreTime(item.createdAt, timezone) })),
        issues: (detail.issues || []).map((item) => ({ ...item, typeLabel: ISSUE_LABELS[item.type] || item.type, createdAtLabel: formatStoreTime(item.createdAt, timezone) }))
      } });
      this.restorePendingIssue(id);
    }
    catch (error) { this.setData({ error: error.message || '订单详情加载失败' }); }
    finally { this.setData({ detailLoading: false }); }
  },
  closeDetail() { this.setData({ selectedTaskId: '', taskDetail: null, issueDescription: '', issueKey: '', pendingIssue: null, cancelReason: '' }); },
  onIssueTypeChange(e) { this.setData({ issueTypeIndex: Number(e.detail.value) || 0, issueKey: '' }); },
  onIssueDescription(e) { this.setData({ issueDescription: e.detail.value, issueKey: '' }); },
  onCancelReason(e) { this.setData({ cancelReason: e.detail.value }); },
  async reportIssue() {
    const taskId = this.data.selectedTaskId;
    if (!taskId || this.data.busyId) return;
    if (this.data.pendingIssue?.retryBlocked) return wx.showToast({ title: '请先核对这笔反馈', icon: 'none' });
    let pending = this.data.pendingIssue?.taskId === taskId ? this.data.pendingIssue : null;
    if (!pending) {
      const actorId = getApp().globalData.user?.id;
      if (!actorId) return this.setData({ error: '账号信息尚未加载，请稍后重试。' });
      pending = {
        taskId,
        key: this.data.issueKey || `mini-issue-${taskId}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        body: { type: ISSUE_TYPES[this.data.issueTypeIndex]?.value || 'OTHER', description: this.data.issueDescription.trim() || undefined },
        createdAt: Date.now(),
      };
      try { wx.setStorageSync(this.pendingIssueStorageKey(taskId, actorId), pending); }
      catch (_) { return this.setData({ error: '无法保存本次反馈状态，请检查设备存储空间后重试。' }); }
    }
    this.setData({ pendingIssue: pending, issueKey: pending.key, busyId: taskId, error: '' });
    try {
      if (Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000) {
        const blocked = { ...pending, retryBlocked: true };
        wx.setStorageSync(this.pendingIssueStorageKey(taskId), blocked);
        this.setData({ pendingIssue: blocked, error: '这笔反馈等待时间较长，已暂停重试，请先核对反馈记录。' });
        return;
      }
      await getApp().request(`/tasks/${encodeURIComponent(taskId)}/issues`, { method: 'POST', headers: { 'idempotency-key': pending.key }, data: pending.body });
      wx.removeStorageSync(this.pendingIssueStorageKey(taskId));
      wx.showToast({ title: '问题已反馈', icon: 'success' });
      this.setData({ pendingIssue: null, issueDescription: '', issueKey: '' });
      await this.openDetail({ currentTarget: { dataset: { id: taskId } } });
    } catch (error) {
      if (['IDEMPOTENCY_UNKNOWN', 'IDEMPOTENCY_LEGACY', 'IDEMPOTENCY_CONFLICT'].includes(error.code)) {
        const blocked = { ...pending, retryBlocked: true };
        wx.setStorageSync(this.pendingIssueStorageKey(taskId), blocked);
        this.setData({ pendingIssue: blocked, error: `${error.message || '反馈结果不确定'}。请核对上方反馈记录后，再确认清理本地待办。` });
      } else if (error.statusCode >= 400 && error.statusCode < 500 && error.statusCode !== 409) {
        wx.removeStorageSync(this.pendingIssueStorageKey(taskId));
        this.setData({ pendingIssue: null, issueKey: '', error: `${error.message || '问题反馈失败'}；本次没有完成处理，可以修改后重试。` });
      } else this.setData({ error: error.message || '反馈结果暂时无法确认；可用原请求安全重试。' });
    }
    finally { this.setData({ busyId: '' }); }
  },
  pendingIssueStorageKey(taskId = this.data.selectedTaskId, actorId = getApp().globalData.user?.id) {
    return actorId && taskId ? `ty_miniprogram_pending_issue:${actorId}:${taskId}` : '';
  },
  restorePendingIssue(taskId) {
    const key = this.pendingIssueStorageKey(taskId);
    if (!key) return;
    const pending = wx.getStorageSync(key);
    if (!pending?.key || !pending.body || pending.taskId !== taskId) return;
    const restored = { ...pending, retryBlocked: !!pending.retryBlocked || Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000 };
    if (restored.retryBlocked !== !!pending.retryBlocked) wx.setStorageSync(key, restored);
    this.setData({ pendingIssue: restored, issueKey: restored.key, issueTypeIndex: Math.max(0, ISSUE_TYPES.findIndex((item) => item.value === restored.body.type)), issueDescription: restored.body.description || '' });
  },
  async refreshIssueRecords() {
    const taskId = this.data.pendingIssue?.taskId;
    if (!taskId || this.data.busyId) return;
    await this.openDetail({ currentTarget: { dataset: { id: taskId } } });
    if (this.data.taskDetail) this.setData({ error: '反馈记录已刷新。请核对列表；若仍不能确认，请联系管理员后再清理本机待办。' });
  },
  acknowledgePendingIssue() {
    const pending = this.data.pendingIssue;
    if (!pending?.retryBlocked) return;
    wx.removeStorageSync(this.pendingIssueStorageKey(pending.taskId));
    this.setData({ pendingIssue: null, issueKey: '', error: '' });
  },
  requestCancel(e) {
    const task = this.data.items.find((item) => item.id === e.currentTarget.dataset.id);
    if (!task || task.cancelRequested || this.data.busyId) return;
    if (this.data.pendingCancel) return wx.showToast({ title: '请先处理上一笔取消申请', icon: 'none' });
    const running = ['STARTING', 'PRINTING', 'PAUSED'].includes(task.status);
    const reason = this.data.selectedTaskId === task.id ? this.data.cancelReason.trim().slice(0, 200) : '';
    wx.showModal({ title: running ? '申请停止制作' : '取消这笔兑换', content: running
      ? '订单正在制作。提交后会通知管理员/技术员处理；不会绕过设备安全流程。'
      : '系统将按现有规则取消订单并处理积分。确定要继续吗？', confirmText: running ? '提交申请' : '确认取消', success: async ({ confirm }) => {
      if (!confirm) return;
      const actorId = getApp().globalData.user?.id;
      if (!actorId) return this.setData({ error: '账号信息尚未加载，请稍后重试。' });
      const pending = { taskId: task.id, taskNo: task.taskNo, running, key: `mini-cancel-${task.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        body: reason ? { reason } : {}, createdAt: Date.now() };
      const storageKey = this.pendingCancelStorageKey(actorId);
      try { wx.setStorageSync(storageKey, pending); }
      catch (_) { return this.setData({ error: '无法保存本次取消申请状态，请检查设备存储空间后重试。' }); }
      this.setData({ pendingCancel: pending, error: '' });
      await this.sendPendingCancel(pending);
    } });
  },
  pendingCancelStorageKey(actorId = getApp().globalData.user?.id) {
    return actorId ? `ty_miniprogram_pending_cancel:${actorId}` : '';
  },
  restorePendingCancel() {
    const key = this.pendingCancelStorageKey();
    if (!key) return;
    const pending = wx.getStorageSync(key);
    if (!pending?.taskId || !pending.key || !pending.body) return;
    const restored = { ...pending, retryBlocked: !!pending.retryBlocked || Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000 };
    if (restored.retryBlocked !== !!pending.retryBlocked) wx.setStorageSync(key, restored);
    this.setData({ pendingCancel: restored });
  },
  async continuePendingCancel() {
    const pending = this.data.pendingCancel;
    if (!pending || this.data.busyId) return;
    if (pending.retryBlocked) return this.reconcilePendingCancel();
    await this.sendPendingCancel(pending);
  },
  async sendPendingCancel(pending) {
    if (this.data.busyId) return;
    const storageKey = this.pendingCancelStorageKey();
    if (!storageKey) return this.setData({ error: '无法确认账号信息，请联系管理员核对。' });
    if (Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000) {
      const blocked = { ...pending, retryBlocked: true };
      wx.setStorageSync(storageKey, blocked);
      this.setData({ pendingCancel: blocked, error: '这笔取消申请等待时间较长，已暂停重试，请先核对订单状态。' });
      return;
    }
    this.setData({ busyId: pending.taskId, error: '' });
    try {
      await getApp().request(`/tasks/${encodeURIComponent(pending.taskId)}/cancel`, { method: 'POST', headers: { 'idempotency-key': pending.key }, data: pending.body });
      wx.removeStorageSync(storageKey);
      this.setData({ pendingCancel: null });
      wx.showToast({ title: pending.running ? '已提交停止申请' : '订单已取消', icon: 'success' });
      await this.loadItems();
      if (this.data.selectedTaskId === pending.taskId) await this.openDetail({ currentTarget: { dataset: { id: pending.taskId } } });
    } catch (error) {
      if (error.code === 'IDEMPOTENCY_UNKNOWN' || error.code === 'IDEMPOTENCY_LEGACY') {
        const blocked = { ...pending, retryBlocked: true };
        wx.setStorageSync(storageKey, blocked);
        this.setData({ pendingCancel: blocked, error: `${error.message || '取消申请结果不确定'}，请核对订单状态，不能重复提交。` });
      } else if (error.statusCode >= 400 && error.statusCode < 500 && error.statusCode !== 409) {
        wx.removeStorageSync(storageKey);
        this.setData({ pendingCancel: null, error: `${error.message || '取消申请失败'}；本次没有完成处理，可以检查订单后重新操作。` });
      } else this.setData({ error: error.message || '取消申请结果暂时无法确认；可用原请求安全重试。' });
    } finally { this.setData({ busyId: '' }); }
  },
  async reconcilePendingCancel() {
    const pending = this.data.pendingCancel;
    if (!pending || this.data.busyId) return;
    this.setData({ busyId: pending.taskId, error: '' });
    try {
      const detail = await getApp().request(`/tasks/${encodeURIComponent(pending.taskId)}`);
      const task = detail.task;
      if (task?.cancelRequested || task?.status === 'CANCELLED') {
        wx.removeStorageSync(this.pendingCancelStorageKey());
        this.setData({ pendingCancel: null, error: '' });
        wx.showToast({ title: task.status === 'CANCELLED' ? '订单已取消' : '已提交停止申请', icon: 'success' });
        await this.loadItems();
      } else this.setData({ error: '订单记录中暂未看到取消结果。为避免重复处理，请联系管理员核对。' });
    } catch (error) { this.setData({ error: error.message || '订单状态核对失败，请联系管理员' }); }
    finally { this.setData({ busyId: '' }); }
  },
  async loadItems() {
    const app = getApp();
    if (!requireAuthenticated(app, wx, ['TEACHER', 'ADMIN', 'TECH'])) return;
    const requestedTaskId = app.globalData.openTaskId;
    if (requestedTaskId && this.data.tab !== 'ready') this.setData({ tab: 'ready' });
    const status = this.data.tab === 'ready' ? 'COMPLETED' : this.data.tab === 'making' ? 'QUEUED,PREPARING,READY,STARTING,PRINTING,PAUSED' : '';
    const params = [`limit=100`, ...(status ? [`status=${encodeURIComponent(status)}`] : []), ...(this.data.query.trim() ? [`q=${encodeURIComponent(this.data.query.trim())}`] : [])].join('&');
    this.setData({ loading: true, error: '' });
    try {
      const result = await app.request(`/tasks?${params}`);
      const items = (result.items || []).map((task) => ({ ...task, coverKey: task.handle?.coverKey || '', handleTitle: task.handle?.title || '印章作品', statusLabel: STATUS_NAMES[task.status] || task.status,
        canCancel: ['QUEUED', 'PREPARING', 'READY', 'STARTING', 'PRINTING', 'PAUSED'].includes(task.status) }));
      this.setData({ items });
      this.restorePendingCancel();
      this.restorePendingPickup();
      this.resolveCovers(items);
      if (requestedTaskId) {
        app.globalData.openTaskId = '';
        if (items.some((item) => item.id === requestedTaskId)) {
          await this.openDetail({ currentTarget: { dataset: { id: requestedTaskId } } });
        } else wx.showToast({ title: '这笔订单状态已更新，请查看订单列表', icon: 'none' });
      }
    } catch (error) { this.setData({ error: error.message || '订单加载失败' }); }
    finally { this.setData({ loading: false }); }
  },
  async resolveCovers(items) {
    const app = getApp(), covers = { ...this.data.covers };
    const pending = items.filter((task) => task.coverKey && !covers[task.coverKey]);
    await Promise.all(pending.map(async (task) => {
      const path = task.coverKey.startsWith('/') ? task.coverKey : `/files/${task.coverKey.split('/').map(encodeURIComponent).join('/')}`;
      try { covers[task.coverKey] = await app.download(path); } catch (_) { /* 使用默认图 */ }
    }));
    this.setData({ covers });
  },
  confirmPickup(e) {
    const task = this.data.items.find((item) => item.id === e.currentTarget.dataset.id);
    if (!task || task.status !== 'COMPLETED' || this.data.busyId) return;
    if (this.data.pendingPickup) return wx.showToast({ title: '请先核对上一笔交付记录', icon: 'none' });
    wx.showModal({ title: '确认交付成品', content: `确认已将「${task.handle?.title || '印章作品'}」交给 ${task.studentName}？`, confirmText: '确认交付', success: async ({ confirm }) => {
      if (!confirm) return;
      const actorId = getApp().globalData.user?.id;
      if (!actorId) return this.setData({ error: '账号信息尚未加载，请稍后重试。' });
      const pending = { taskId: task.id, taskNo: task.taskNo, key: `mini-pickup-${task.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        body: { taskIds: [task.id] }, createdAt: Date.now() };
      const storageKey = this.pendingPickupStorageKey(actorId);
      try { wx.setStorageSync(storageKey, pending); }
      catch (_) { return this.setData({ error: '无法保存本次交付状态，请检查设备存储空间后重试。' }); }
      this.setData({ pendingPickup: pending, error: '' });
      await this.sendPendingPickup(pending);
    } });
  },
  pendingPickupStorageKey(actorId = getApp().globalData.user?.id) {
    return actorId ? `ty_miniprogram_pending_pickup:${actorId}` : '';
  },
  restorePendingPickup() {
    const key = this.pendingPickupStorageKey();
    if (!key) return;
    const pending = wx.getStorageSync(key);
    if (!pending?.taskId || !pending.key || !Array.isArray(pending.body?.taskIds)) return;
    const retryBlocked = !!pending.retryBlocked || Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000;
    const restored = { ...pending, retryBlocked };
    if (retryBlocked !== !!pending.retryBlocked) wx.setStorageSync(key, restored);
    this.setData({ pendingPickup: restored });
  },
  async continuePendingPickup() {
    const pending = this.data.pendingPickup;
    if (!pending || this.data.busyId) return;
    if (pending.retryBlocked) return this.reconcilePendingPickup();
    await this.sendPendingPickup(pending);
  },
  async sendPendingPickup(pending) {
    if (this.data.busyId) return;
    const storageKey = this.pendingPickupStorageKey();
    if (!storageKey) return this.setData({ error: '无法确认账号信息，请联系管理员核对。' });
    if (Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000) {
      const blocked = { ...pending, retryBlocked: true };
      wx.setStorageSync(storageKey, blocked);
      this.setData({ pendingPickup: blocked, error: '这笔交付等待时间较长，已暂停重试，请先核对交付状态。' });
      return;
    }
    this.setData({ busyId: pending.taskId, error: '' });
    try {
      await getApp().request('/pickups/confirm', { method: 'POST', headers: { 'idempotency-key': pending.key }, data: pending.body });
      wx.removeStorageSync(storageKey);
      this.setData({ pendingPickup: null });
      wx.showToast({ title: '已记录交付', icon: 'success' });
      await this.loadItems();
    } catch (error) {
      if (error.statusCode >= 400 && error.statusCode < 500 && error.statusCode !== 409) {
        wx.removeStorageSync(storageKey);
        this.setData({ pendingPickup: null, error: `${error.message || '交付记录失败'}；本次没有完成处理，请刷新订单后再操作。` });
      } else {
        const retryBlocked = ['IDEMPOTENCY_UNKNOWN', 'IDEMPOTENCY_LEGACY', 'IDEMPOTENCY_CONFLICT'].includes(error.code) || error.statusCode === 409;
        const saved = { ...pending, retryBlocked };
        wx.setStorageSync(storageKey, saved);
        this.setData({ pendingPickup: saved, error: retryBlocked
          ? `${error.message || '交付结果暂时无法确认'}。请先核对订单状态，不能重复提交。`
          : error.message || '交付结果暂时无法确认；可以用原请求和幂等键安全重试。' });
      }
    } finally { this.setData({ busyId: '' }); }
  },
  async reconcilePendingPickup() {
    const pending = this.data.pendingPickup;
    if (!pending || this.data.busyId) return;
    this.setData({ busyId: pending.taskId, error: '' });
    try {
      const detail = await getApp().request(`/tasks/${encodeURIComponent(pending.taskId)}`);
      if (detail.task?.status === 'PICKED_UP') {
        wx.removeStorageSync(this.pendingPickupStorageKey());
        this.setData({ pendingPickup: null, error: '' });
        wx.showToast({ title: '订单已记录交付', icon: 'success' });
        await this.loadItems();
      } else this.setData({ error: '订单仍显示待交付。系统已停止自动重试，请联系管理员核对后再处理。' });
    } catch (error) { this.setData({ error: error.message || '交付状态核对失败，请联系管理员' }); }
    finally { this.setData({ busyId: '' }); }
  }
});
