const KIND = { GRANT: '奖励', DEDUCT: '扣分', REVERSAL: '撤回', HOLD: '兑换预留', CAPTURE: '兑换扣除', REFUND: '兑换退回', RELEASE: '释放预留' };
const PRESETS = [5, 10, 20, 50];
const { requireAuthenticated } = require('../../lib/auth');
const { formatDateTime } = require('../../lib/datetime');

Page({
  data: {
    classes: [], classOptions: ['全部班级'], classId: '', classIndex: 0,
    query: '', students: [], selectedStudent: null, wallet: null,
    reasonOptions: [], reasonIndex: 0, reason: '课堂表现好', amountOptions: PRESETS, amount: '10', note: '',
    quota: null, loading: false, walletLoading: false, granting: false, undoing: false,
    error: '', notice: '', batchId: '', lastGrantLabel: '', grantKey: '', retryLocked: false, pendingGrant: null
  },
  onShow() {
    const app = getApp();
    if (!requireAuthenticated(app, wx, ['TEACHER'], '单独登分入口仅供老师使用。')) return;
    if (app.globalData.user.modules?.points === false) { this.setData({ error: '当前门店尚未启用积分奖励功能。' }); return; }
    this.loadPage();
  },
  onPullDownRefresh() { return Promise.resolve().then(() => this.loadPage()).finally(() => wx.stopPullDownRefresh()); },
  onSessionReady() { this.onShow(); },
  async loadPage() {
    if (!requireAuthenticated(getApp(), wx, ['TEACHER'], '单独登分入口仅供老师使用。')) return;
    this.setData({ loading: true, error: '' });
    try {
      const [classes, reasons, quota] = await Promise.all([
        getApp().request('/classes'),
        getApp().request('/reason-templates'),
        getApp().request('/points/quota')
      ]);
      const reasonOptions = (reasons.items || []).filter((item) => item.direction === 'ADD');
      this.setData({
        classes: classes.items || [], classOptions: ['全部班级', ...(classes.items || []).map((item) => item.name)],
        reasonOptions, quota, reasonIndex: 0,
        reason: reasonOptions[0]?.label || '课堂表现好',
        amount: String(reasonOptions[0]?.defaultAmount || 10)
      });
      await this.loadStudents();
      this.restorePendingGrant();
    } catch (error) { this.setData({ error: error.message || '登分页面加载失败' }); }
    finally { this.setData({ loading: false }); }
  },
  async loadStudents() {
    const params = [
      this.data.classId ? `classId=${encodeURIComponent(this.data.classId)}` : '',
      this.data.query.trim() ? `q=${encodeURIComponent(this.data.query.trim())}` : ''
    ].filter(Boolean).join('&');
    const result = await getApp().request(`/students${params ? `?${params}` : ''}`);
    const students = result.items || [];
    const selectedStudent = students.find((item) => item.id === this.data.selectedStudent?.id) || null;
    this.setData({ students, selectedStudent });
    if (selectedStudent) await this.loadWallet(selectedStudent.id);
    else this.setData({ wallet: null });
  },
  async searchStudents() {
    if (this.data.retryLocked) return;
    this.setData({ loading: true, error: '' });
    try { await this.loadStudents(); }
    catch (error) { this.setData({ error: error.message || '学生列表加载失败' }); }
    finally { this.setData({ loading: false }); }
  },
  onQuery(e) { this.setData({ query: e.detail.value }); },
  onClassChange(e) {
    if (this.data.retryLocked) return;
    const classIndex = Number(e.detail.value) || 0;
    this.setData({ classIndex, classId: classIndex ? this.data.classes[classIndex - 1]?.id || '' : '', selectedStudent: null, wallet: null });
    this.searchStudents();
  },
  async selectStudent(e) {
    if (this.data.retryLocked || this.data.granting) return;
    const selectedStudent = this.data.students.find((item) => item.id === e.currentTarget.dataset.id);
    if (!selectedStudent) return;
    this.setData({ selectedStudent, wallet: null, error: '' });
    await this.loadWallet(selectedStudent.id);
  },
  async loadWallet(studentId = this.data.selectedStudent?.id) {
    if (!studentId) return;
    this.setData({ walletLoading: true });
    try {
      const wallet = await getApp().request(`/wallet?studentId=${encodeURIComponent(studentId)}`);
      const items = (wallet.items || []).slice(0, 6).map((item) => ({ ...item, kindLabel: KIND[item.kind] || item.kind, timeLabel: item.createdAt ? formatDateTime(item.createdAt) : '' }));
      this.setData({ wallet: { ...wallet, items } });
    } catch (error) { this.setData({ error: error.message || '积分余额读取失败' }); }
    finally { this.setData({ walletLoading: false }); }
  },
  onReasonChange(e) {
    const reasonIndex = Number(e.detail.value) || 0;
    const item = this.data.reasonOptions[reasonIndex];
    this.setData({ reasonIndex, reason: item?.label || '课堂表现好', amount: String(item?.defaultAmount || this.data.amount), grantKey: '', retryLocked: false });
  },
  onAmount(e) { if (!this.data.retryLocked) this.setData({ amount: e.detail.value, grantKey: '' }); },
  chooseAmount(e) { if (!this.data.retryLocked) this.setData({ amount: String(e.currentTarget.dataset.amount), grantKey: '' }); },
  onNote(e) { if (!this.data.retryLocked) this.setData({ note: e.detail.value, grantKey: '' }); },
  async grant() {
    if (this.data.pendingGrant?.retryBlocked) return this.reconcilePendingGrant();
    if (this.data.pendingGrant?.attempted) return this.sendPendingGrant(this.data.pendingGrant);
    const student = this.data.selectedStudent;
    const amount = Number(this.data.amount);
    const reason = this.data.reasonOptions[this.data.reasonIndex]?.label || this.data.reason || '课堂表现好';
    const quota = this.data.quota;
    if (!student) return this.setData({ error: '先选择一位学生' });
    if (!Number.isInteger(amount) || amount < 1 || amount > (quota?.singleGrantMax ?? 500)) return this.setData({ error: `每次可加 1 至 ${quota?.singleGrantMax ?? 500} 分` });
    if (!quota) return this.setData({ error: '今日积分额度未能读取，请刷新后重试' });
    if (quota.granted + amount > quota.limit) return this.setData({ error: `今日剩余额度不足，还可发 ${Math.max(0, quota.limit - quota.granted)} 分` });
    const key = this.pendingGrantStorageKey();
    if (!key) return this.setData({ error: '账号信息尚未加载，请稍后重试。' });
    const grantKey = this.data.grantKey || `mini-single-points-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const body = { studentIds: [student.id], direction: 'ADD', amount, reason, ...(this.data.note.trim() ? { note: this.data.note.trim() } : {}) };
    const pendingGrant = { attempted: true, key: grantKey, storageKey: key, createdAt: Date.now(), body, amount, reason };
    try { wx.setStorageSync(key, pendingGrant); }
    catch (_) { return this.setData({ error: '无法保存本次登分状态，请检查设备存储空间后重试。' }); }
    this.setData({ grantKey, pendingGrant, retryLocked: true, error: '', notice: '' });
    await this.sendPendingGrant(pendingGrant);
  },
  pendingGrantStorageKey() {
    const actorId = getApp().globalData.user?.id;
    return actorId ? `ty_miniprogram_pending_points:${actorId}:single` : '';
  },
  restorePendingGrant() {
    const storageKey = this.pendingGrantStorageKey();
    if (!storageKey) return;
    const pending = wx.getStorageSync(storageKey);
    if (!pending?.attempted || !pending.body || !pending.key) return;
    const student = this.data.students.find((item) => item.id === pending.body.studentIds[0]) || {
      id: pending.body.studentIds[0], name: '所选学生', available: '—'
    };
    const retryBlocked = !!pending.retryBlocked || Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000;
    const restored = retryBlocked === pending.retryBlocked ? pending : { ...pending, retryBlocked: true };
    if (restored !== pending) wx.setStorageSync(storageKey, restored);
    this.setData({ selectedStudent: student, pendingGrant: restored, grantKey: restored.key, retryLocked: true,
      amount: String(restored.amount), reason: restored.reason, error: retryBlocked
        ? '发现一笔结果不确定的积分操作，已暂停重试。请核对积分流水，或联系管理员处理。'
        : '发现一笔结果不确定的积分操作。重试将使用原请求和幂等键。' });
  },
  async sendPendingGrant(pending) {
    if (this.data.granting) return;
    const storageKey = pending.storageKey || this.pendingGrantStorageKey();
    if (!storageKey) return this.setData({ error: '无法确认账号信息，请联系管理员核对。' });
    if (pending.retryBlocked || Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000) {
      const blocked = { ...pending, retryBlocked: true };
      wx.setStorageSync(storageKey, blocked);
      this.setData({ pendingGrant: blocked, retryLocked: true, error: '已暂停自动重试以避免重复记账，请核对积分流水。' });
      return;
    }
    this.setData({ granting: true, grantKey: pending.key, retryLocked: true, error: '', notice: '' });
    try {
      const result = await getApp().request('/points/grants', { method: 'POST', headers: { 'idempotency-key': pending.key }, data: pending.body });
      wx.removeStorageSync(storageKey);
      const studentName = this.data.selectedStudent?.id === pending.body.studentIds[0] ? this.data.selectedStudent.name : '该学生';
      this.setData({ batchId: result.batchId, lastGrantLabel: `${studentName} · ${pending.amount} 分`, grantKey: '', retryLocked: false, pendingGrant: null, notice: `已给 ${studentName} 加 ${pending.amount} 分。` });
      wx.showToast({ title: '积分已记入', icon: 'success' });
      await Promise.all([this.loadWallet(pending.body.studentIds[0]), this.loadQuota()]);
    } catch (error) {
      const uncertain = !error.statusCode || error.statusCode >= 500 || error.statusCode === 409;
      if (!uncertain) {
        wx.removeStorageSync(storageKey);
        this.setData({ pendingGrant: null, retryLocked: false, grantKey: '', error: `${error.message || '登分失败'}；本次没有完成记账，可以重新操作。` });
      } else {
        const retryBlocked = ['IDEMPOTENCY_UNKNOWN', 'IDEMPOTENCY_LEGACY'].includes(error.code);
        const saved = { ...pending, retryBlocked };
        wx.setStorageSync(storageKey, saved);
        this.setData({ pendingGrant: saved, retryLocked: true, error: retryBlocked
          ? `${error.message || '积分操作结果不确定'}，为避免重复记账，请核对积分流水。`
          : error.message || '登分结果暂时无法确认；请保持内容不变后重试。' });
      }
    } finally { this.setData({ granting: false }); }
  },
  async reconcilePendingGrant() {
    const pending = this.data.pendingGrant;
    if (!pending || this.data.granting) return;
    this.setData({ granting: true, error: '' });
    try {
      const result = await getApp().request(`/students/${encodeURIComponent(pending.body.studentIds[0])}`);
      const from = pending.createdAt - 2 * 60 * 1000;
      const match = (result.ledger || []).find((item) => item.actorId === getApp().globalData.user?.id && item.kind === 'GRANT' &&
        item.amount === pending.amount && item.reason === (pending.body.note ? `${pending.reason}：${pending.body.note}` : pending.reason) &&
        Date.parse(item.createdAt) >= from && Date.parse(item.createdAt) <= Date.now() + 2 * 60 * 1000);
      if (match) {
        wx.removeStorageSync(pending.storageKey || this.pendingGrantStorageKey());
        this.setData({ pendingGrant: null, retryLocked: false, grantKey: '', batchId: match.batchId || '',
          lastGrantLabel: `${this.data.selectedStudent?.name || '该学生'} · ${pending.amount} 分`, notice: '积分流水已找到对应发放记录，本次不会重复记账。', error: '' });
        await Promise.all([this.loadWallet(pending.body.studentIds[0]), this.loadQuota()]);
      } else this.setData({ error: '积分流水中暂未找到可确认的记录。为避免重复记账，请联系管理员核对后再继续。' });
    } catch (error) { this.setData({ error: error.message || '积分流水核对失败，请联系管理员' }); }
    finally { this.setData({ granting: false }); }
  },
  async loadQuota() {
    try { this.setData({ quota: await getApp().request('/points/quota') }); }
    catch (error) { this.setData({ error: error.message || '今日积分额度更新失败' }); }
  },
  async undoGrant() {
    if (!this.data.batchId || this.data.undoing) return;
    wx.showModal({ title: '撤回这次登分？', content: '系统会按原积分流水冲正。若学生已使用积分，服务端会拒绝撤回。', confirmText: '撤回', success: async ({ confirm }) => {
      if (!confirm) return;
      this.setData({ undoing: true, error: '' });
      try {
        await getApp().request(`/points/grants/${encodeURIComponent(this.data.batchId)}/undo`, { method: 'POST' });
        this.setData({ batchId: '', lastGrantLabel: '', notice: '这次登分已撤回。' });
        wx.showToast({ title: '已撤回', icon: 'success' });
        await Promise.all([this.loadWallet(), this.loadQuota()]);
      } catch (error) { this.setData({ error: error.message || '撤回失败；请刷新流水确认状态' }); }
      finally { this.setData({ undoing: false }); }
    } });
  }
});
