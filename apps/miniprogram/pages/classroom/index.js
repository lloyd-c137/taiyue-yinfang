const STATUS = [
  { value: 'PRESENT', label: '到课' },
  { value: 'EXCUSED', label: '请假' },
  { value: 'ABSENT', label: '缺课' },
  { value: 'MAKEUP', label: '补课' }
];
const { requireAuthenticated } = require('../../lib/auth');
const { formatTime } = require('../../lib/datetime');

Page({
  data: { sessions: [], selectedId: '', roster: [], unconfirmedCount: 0, statusOptions: STATUS, timezone: 'Asia/Shanghai', loading: false, saving: false, granting: false, error: '', message: '', canRecord: false, canMarkLeave: false, quota: null, grantIds: [], grantAmount: '10', grantReason: '课堂表现好', grantMessage: '', grantError: '', grantKey: '', pendingGrant: null },
  onShow() { this.loadSessions(); },
  onSessionReady() { this.loadSessions(); },
  onPullDownRefresh() { return Promise.resolve().then(() => this.loadSessions()).finally(() => wx.stopPullDownRefresh()); },
  async loadSessions() {
    const app = getApp();
    if (!requireAuthenticated(app, wx, ['TEACHER'], '课堂入口仅对老师开放')) return;
    this.setData({ loading: true, error: '', message: '' });
    try {
      const result = await app.request('/teacher/sessions/today');
      const timezone = result.timezone || 'Asia/Shanghai';
      const sessions = (result.sessions || []).map((item) => ({
        ...item,
        startTimeLabel: formatTime(item.startsAt, timezone)
      }));
      const requestedId = app.globalData.openLessonId;
      const selectedId = sessions.some((item) => item.id === requestedId) ? requestedId
        : sessions.some((item) => item.id === this.data.selectedId) ? this.data.selectedId : (sessions[0] && sessions[0].id) || '';
      if (requestedId && selectedId === requestedId) app.globalData.openLessonId = '';
      this.setData({ sessions, selectedId, timezone });
      this.selectSession(selectedId);
      this.restorePendingClassGrant();
    } catch (error) {
      this.setData({ error: error.message || '课堂加载失败' });
    } finally {
      this.setData({ loading: false });
    }
  },
  selectSession(id) {
    const item = this.data.sessions.find((session) => session.id === id);
    const now = Date.now();
    const grantIds = item && item.status === 'COMPLETED' ? item.roster.filter((row) => ['PRESENT', 'MAKEUP'].includes(row.status)).map((row) => row.studentId) : [];
    const roster = item ? item.roster.map((row) => ({ ...row, originalStatus: row.status, selectedForGrant: grantIds.includes(row.studentId) })) : [];
    const canRecord = !!item && item.status !== 'COMPLETED' && item.status !== 'CANCELLED' && Date.parse(item.startsAt) <= now;
    this.setData({ selectedId: id, roster, unconfirmedCount: roster.filter((row) => row.status === 'UNCONFIRMED').length, canRecord,
      canMarkLeave: !!item && item.status === 'SCHEDULED' && Date.parse(item.startsAt) > now,
      message: '', grantIds, quota: null, grantMessage: '', grantError: '', grantKey: '' });
    if (item && item.status === 'COMPLETED') this.loadQuota();
  },
  async loadQuota() {
    try { this.setData({ quota: await getApp().request('/points/quota') }); }
    catch (error) { this.setData({ grantError: error.message || '积分额度暂时无法读取' }); }
  },
  onSessionChange(e) { if (!this.data.saving) this.selectSession(e.currentTarget.dataset.id); },
  onStatusChange(e) {
    const { studentId, status } = e.currentTarget.dataset;
    const current = this.data.roster.find((row) => row.studentId === studentId);
    if (!this.data.canRecord && (!this.data.canMarkLeave || !current ||
        !((status === 'EXCUSED' && ['UNCONFIRMED', 'EXCUSED'].includes(current.status)) ||
          (status === 'UNCONFIRMED' && current.status === 'EXCUSED')))) return;
    const roster = this.data.roster.map((row) => row.studentId === studentId ? { ...row, status } : row);
    this.setData({ roster, unconfirmedCount: roster.filter((row) => row.status === 'UNCONFIRMED').length });
  },
  markUnconfirmedPresent() {
    const count = this.data.roster.filter((row) => row.status === 'UNCONFIRMED').length;
    if (!this.data.canRecord || this.data.saving || !count) return;
    wx.showModal({ title: '批量标记到课', content: `仅当这 ${count} 位未确认学生都实际到课时继续。请假、缺课和已确认状态不会更改。`, confirmText: '标记为到课', success: ({ confirm }) => {
      if (!confirm) return;
      this.setData({ roster: this.data.roster.map((row) => row.status === 'UNCONFIRMED' ? { ...row, status: 'PRESENT' } : row), unconfirmedCount: 0, message: `已将 ${count} 位未确认学生暂标为到课，请核对后保存。`, error: '' });
    } });
  },
  onGrantAmountInput(e) { this.setData({ grantAmount: e.detail.value, grantKey: '' }); },
  onGrantReasonInput(e) { this.setData({ grantReason: e.detail.value, grantKey: '' }); },
  toggleGrantStudent(e) {
    if (this.data.pendingGrant) return wx.showToast({ title: '请先处理尚未确认的积分发放', icon: 'none' });
    const id = e.currentTarget.dataset.id;
    const selected = new Set(this.data.grantIds);
    selected.has(id) ? selected.delete(id) : selected.add(id);
    const grantIds = [...selected];
    this.setData({ grantIds, roster: this.data.roster.map((row) => ({ ...row, selectedForGrant: selected.has(row.studentId) })), grantKey: '', grantMessage: '', grantError: '' });
  },
  async grantPoints() {
    if (this.data.pendingGrant) return this.continuePendingClassGrant();
    const amount = Number(this.data.grantAmount), studentIds = [...this.data.grantIds].sort();
    const reason = this.data.grantReason.trim();
    if (!studentIds.length) return this.setData({ grantError: '先选择实际到课的学生' });
    if (!Number.isInteger(amount) || amount < 1 || amount > (this.data.quota?.singleGrantMax ?? 500)) return this.setData({ grantError: `每位学生一次最多 ${this.data.quota?.singleGrantMax ?? 500} 分` });
    if (!reason) return this.setData({ grantError: '请填写奖励原因' });
    if (!this.data.quota) return this.setData({ grantError: '积分额度尚未读取，请刷新后重试' });
    if (amount * studentIds.length > this.data.quota.limit - this.data.quota.granted) return this.setData({ grantError: '今日剩余积分额度不足' });
    const actorId = getApp().globalData.user?.id;
    if (!actorId) return this.setData({ grantError: '账号信息尚未加载，请稍后重试。' });
    const key = this.data.grantKey || `mini-class-${this.data.selectedId}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const body = { studentIds, direction: 'ADD', amount, reason };
    const pendingGrant = { attempted: true, key, createdAt: Date.now(), body, studentCount: studentIds.length, sessionId: this.data.selectedId };
    const storageKey = `ty_miniprogram_pending_points:${actorId}:class`;
    try { wx.setStorageSync(storageKey, { ...pendingGrant, storageKey }); }
    catch (_) { return this.setData({ grantError: '无法保存本次积分发放状态，请检查设备存储空间后重试。' }); }
    this.setData({ grantError: '', grantMessage: '', grantKey: key, pendingGrant: { ...pendingGrant, storageKey } });
    await this.sendPendingClassGrant({ ...pendingGrant, storageKey });
  },
  restorePendingClassGrant() {
    const actorId = getApp().globalData.user?.id;
    if (!actorId) return;
    const storageKey = `ty_miniprogram_pending_points:${actorId}:class`;
    const pending = wx.getStorageSync(storageKey);
    if (!pending?.attempted || !pending.body || !pending.key) return;
    const retryBlocked = !!pending.retryBlocked || Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000;
    const restored = { ...pending, storageKey, retryBlocked };
    if (retryBlocked !== !!pending.retryBlocked) wx.setStorageSync(storageKey, restored);
    this.setData({ pendingGrant: restored, grantError: retryBlocked
      ? '发现一笔课堂积分发放结果不确定，已暂停重试。请核对积分流水或联系管理员。'
      : '发现一笔尚未确认的课堂积分发放。重试会使用原请求和幂等键。' });
  },
  async continuePendingClassGrant() {
    const pending = this.data.pendingGrant;
    if (!pending || this.data.granting) return;
    if (pending.retryBlocked) return this.reconcilePendingClassGrant();
    await this.sendPendingClassGrant(pending);
  },
  async sendPendingClassGrant(pending) {
    if (this.data.granting) return;
    if (Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000) {
      const blocked = { ...pending, retryBlocked: true };
      wx.setStorageSync(pending.storageKey, blocked);
      this.setData({ pendingGrant: blocked, grantError: '已暂停自动重试以避免重复记账，请核对积分流水。' });
      return;
    }
    this.setData({ granting: true, grantError: '', grantMessage: '' });
    try {
      const result = await getApp().request('/points/grants', { method: 'POST', data: pending.body, headers: { 'idempotency-key': pending.key } });
      wx.removeStorageSync(pending.storageKey);
      this.setData({ pendingGrant: null, grantKey: '', grantMessage: `已给 ${result.results.length} 位学生各加 ${pending.body.amount} 分。` });
      wx.showToast({ title: '积分已记入', icon: 'success' });
      await this.loadQuota();
    } catch (error) {
      const uncertain = !error.statusCode || error.statusCode >= 500 || error.statusCode === 409;
      if (!uncertain) {
        wx.removeStorageSync(pending.storageKey);
        this.setData({ pendingGrant: null, grantKey: '', grantError: `${error.message || '发放失败'}；本次没有完成记账，可以重新操作。` });
      } else {
        const retryBlocked = ['IDEMPOTENCY_UNKNOWN', 'IDEMPOTENCY_LEGACY'].includes(error.code);
        const saved = { ...pending, retryBlocked };
        wx.setStorageSync(pending.storageKey, saved);
        this.setData({ pendingGrant: saved, grantError: retryBlocked
          ? `${error.message || '发放结果不确定'}，为避免重复记账，请核对积分流水。`
          : error.message || '发放结果暂时无法确认，请保持内容不变后重试。' });
      }
    } finally { this.setData({ granting: false }); }
  },
  async reconcilePendingClassGrant() {
    const pending = this.data.pendingGrant;
    if (!pending || this.data.granting) return;
    this.setData({ granting: true, grantError: '' });
    try {
      const actorId = getApp().globalData.user?.id, from = pending.createdAt - 2 * 60 * 1000;
      const profiles = await Promise.all(pending.body.studentIds.map((id) => getApp().request(`/students/${encodeURIComponent(id)}`)));
      const matches = profiles.map((profile) => (profile.ledger || []).find((item) => item.actorId === actorId && item.kind === 'GRANT' && item.amount === pending.body.amount &&
        item.reason === pending.body.reason && Date.parse(item.createdAt) >= from && Date.parse(item.createdAt) <= Date.now() + 2 * 60 * 1000));
      const batchIds = [...new Set(matches.filter(Boolean).map((item) => item.batchId))];
      if (matches.every(Boolean) && batchIds.length === 1 && batchIds[0]) {
        wx.removeStorageSync(pending.storageKey);
        this.setData({ pendingGrant: null, grantKey: '', grantMessage: `已在全部 ${matches.length} 位学生的流水中找到同一批发放记录，不会重复记账。` });
        await this.loadQuota();
      } else this.setData({ grantError: '积分流水中暂未找到一整批可确认记录。为避免重复记账，请联系管理员核对。' });
    } catch (error) { this.setData({ grantError: error.message || '积分流水核对失败，请联系管理员' }); }
    finally { this.setData({ granting: false }); }
  },
  async saveAttendance() {
    if (!this.data.selectedId || this.data.saving || (!this.data.canRecord && !this.data.canMarkLeave)) return;
    const records = this.data.canMarkLeave
      ? this.data.roster.filter((row) => row.status !== row.originalStatus).map(({ studentId, status }) => ({ studentId, status }))
      : this.data.roster.filter((row) => row.status !== 'UNCONFIRMED').map(({ studentId, status }) => ({ studentId, status }));
    if (!records.length) return this.setData({ error: this.data.canMarkLeave ? '没有待保存的请假变化' : '请先为学生选择到课状态' });
    this.setData({ saving: true, error: '', message: '' });
    try {
      await getApp().request(`/teacher/sessions/${encodeURIComponent(this.data.selectedId)}/attendance`, { method: 'POST', data: { records } });
      const leaveOnly = this.data.canMarkLeave;
      await this.loadSessions();
      this.setData({ message: leaveOnly ? '请假记录已保存，课堂状态保持未开始' : '到课状态已保存' });
    } catch (error) {
      this.setData({ error: error.message || '保存失败，请核对课堂状态后重试' });
    } finally {
      this.setData({ saving: false });
    }
  },
  finishSession() {
    if (!this.data.selectedId || this.data.saving) return;
    if (!this.data.roster.length || this.data.roster.some((row) => row.status === 'UNCONFIRMED')) return this.setData({ error: '请先确认每位学生的到课状态' });
    const sessionId = this.data.selectedId;
    const records = this.data.roster.map(({ studentId, status }) => ({ studentId, status }));
    wx.showModal({
      title: '结束本节课？',
      content: '结束后系统会按门店规则记录课时。请先核对名单和到课状态。',
      confirmText: '结束课堂',
      success: async ({ confirm }) => {
        if (!confirm) return;
        this.setData({ saving: true, error: '', message: '' });
        try {
          await getApp().request(`/teacher/sessions/${encodeURIComponent(sessionId)}/attendance`, { method: 'POST', data: { records } });
          await getApp().request(`/teacher/sessions/${encodeURIComponent(sessionId)}/close`, { method: 'POST' });
          this.setData({ message: '课堂已结束，课时结果已由系统记录' });
          await this.loadSessions();
        } catch (error) {
          await this.loadSessions();
          const latest = this.data.sessions.find((session) => session.id === sessionId);
          if (latest?.status === 'COMPLETED') this.setData({ message: '课堂已结束，课时结果已由系统记录', error: '' });
          else this.setData({ error: error.message || '结束课堂失败，请刷新后重试' });
        } finally {
          this.setData({ saving: false });
        }
      }
    });
  }
});
