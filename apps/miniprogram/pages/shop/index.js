const { COLORS, SEAL_STYLES, buildDesign } = require('../../lib/business');
const { requireAuthenticated } = require('../../lib/auth');

Page({
  data: {
    classes: [], classOptions: ['全部班级'], classId: '', classIndex: 0, students: [], selectedStudent: null, studentQuery: '', studentResults: [],
    models: [], visibleModels: [], categories: [], selectedCategory: '', modelQuery: '', grade: 'ALL',
    wishlist: [], wishlistEnabled: false, sealBaseEnabled: false, pointsEnabled: true, colors: COLORS, styles: SEAL_STYLES, fonts: [],
    loading: false, error: '', activeModel: null, coverPath: '', favoriteIds: [],
    handleColor: 'red', baseColor: 'red', withSeal: false, sealText: '', styleIndex: 0,
    quantity: 1, orderBusy: false, orderError: '', gradeOptions: ['全部年级', '低年级', '高年级'],
    pendingOrder: null, orderKey: '', visibleCount: 30
  },
  onShow() { if (requireAuthenticated(getApp(), wx, ['TEACHER', 'ADMIN', 'TECH'])) this.loadPage(); },
  onSessionReady() { this.loadPage(); },
  onPullDownRefresh() { return Promise.resolve().then(() => this.loadPage()).finally(() => wx.stopPullDownRefresh()); },
  noop() {},
  async loadPage() {
    const app = getApp();
    if (!requireAuthenticated(app, wx, ['TEACHER', 'ADMIN', 'TECH'])) return;
    this.setData({ loading: true, error: '' });
    try {
      const [classes, fonts] = await Promise.all([app.request('/classes'), app.request('/fonts')]);
      const classItems = classes.items || [];
      const modules = app.globalData.user?.modules || {};
      this.setData({ classes: classItems, classOptions: ['全部班级', ...classItems.map((item) => item.name)], fonts: fonts.items || [], wishlistEnabled: !!modules.wishlist, sealBaseEnabled: !!modules.sealBase, pointsEnabled: !!modules.points });
      await this.loadStudents();
      await this.restorePendingCheckout();
    } catch (error) { this.setData({ error: error.message || '选品页面加载失败' }); }
    finally { this.setData({ loading: false }); }
  },
  async loadStudents(classId = this.data.classId) {
    const requestId = this.studentListRequestId = (this.studentListRequestId || 0) + 1;
    const q = encodeURIComponent(this.data.studentQuery.trim());
    const params = [classId ? `classId=${encodeURIComponent(classId)}` : '', q ? `q=${q}` : ''].filter(Boolean).join('&');
    this.setData({ loading: true, error: '' });
    let result;
    try { result = await getApp().request(`/students${params ? `?${params}` : ''}`); }
    catch (error) {
      if (requestId === this.studentListRequestId) this.setData({ loading: false, error: error.message || '学生列表加载失败' });
      return;
    }
    if (requestId !== this.studentListRequestId) return;
    const students = result.items || [];
    const selectedStudent = students.find((item) => item.id === this.data.selectedStudent?.id) || students[0] || null;
    this.setData({ students, studentResults: students, selectedStudent });
    if (selectedStudent) await this.loadCatalog(selectedStudent.id);
    else this.setData({ models: [], visibleModels: [], wishlist: [], favoriteIds: [], loading: false });
  },
  async loadCatalog(studentId) {
    const requestId = this.catalogRequestId = (this.catalogRequestId || 0) + 1;
    const app = getApp();
    this.setData({ loading: true, error: '' });
    try {
      const [catalog, wishlist] = await Promise.all([
        app.request(`/models?forStudent=${encodeURIComponent(studentId)}`),
        this.data.wishlistEnabled ? app.request(`/wishlist?studentId=${encodeURIComponent(studentId)}`) : Promise.resolve({ items: [] })
      ]);
      if (requestId !== this.catalogRequestId || studentId !== this.data.selectedStudent?.id) return;
      const oldCovers = new Map(this.data.models.filter((item) => item.coverPath).map((item) => [item.id, item.coverPath]));
      const favoriteIds = (wishlist.items || []).map((item) => item.modelId);
      const models = (catalog.items || []).map((item) => ({ ...item, coverPath: oldCovers.get(item.id) || '', isFavorite: favoriteIds.includes(item.id) }));
      this.setData({
        models, categories: [...new Set(models.map((model) => model.category).filter(Boolean))],
        wishlist: wishlist.items || [], favoriteIds, visibleCount: 30
      });
      this.applyFilters();
    } catch (error) {
      if (requestId === this.catalogRequestId && studentId === this.data.selectedStudent?.id) this.setData({ error: error.message || '选品列表加载失败' });
    } finally {
      if (requestId === this.catalogRequestId) this.setData({ loading: false });
    }
  },
  applyFilters() {
    const needle = this.data.modelQuery.trim().toLowerCase();
    const category = this.data.selectedCategory, grade = this.data.grade;
    const filtered = this.data.models.filter((item) => (!category || item.category === category) && (grade === 'ALL' || item.gradeBand === grade || item.gradeBand === 'BOTH') && (!needle || item.title.toLowerCase().includes(needle)));
    const visibleModels = filtered.slice(0, this.data.visibleCount).map((item) => ({ ...item, isFavorite: this.data.favoriteIds.includes(item.id) }));
    this.setData({ filteredCount: filtered.length, visibleModels });
    this.resolveCovers(visibleModels);
  },
  async resolveCovers(items) {
    const app = getApp();
    for (const item of items) {
      this.coverLoads = this.coverLoads || new Set();
      if (!item.coverKey || item.coverPath || this.coverLoads.has(item.id)) continue;
      this.coverLoads.add(item.id);
      try {
        const path = item.coverKey.startsWith('/') ? item.coverKey : `/files/${item.coverKey.split('/').map(encodeURIComponent).join('/')}`;
        const coverPath = await app.download(path);
        const models = this.data.models.map((model) => model.id === item.id ? { ...model, coverPath } : model);
        const visibleModels = this.data.visibleModels.map((model) => model.id === item.id ? { ...model, coverPath } : model);
        this.setData({ models, visibleModels });
      } catch (_) { /* 标题卡片仍可使用 */ }
      finally { this.coverLoads.delete(item.id); }
    }
  },
  onStudentSearch(e) { this.setData({ studentQuery: e.detail.value }); },
  onClassChange(e) {
    const index = Number(e.detail.value);
    const classId = index ? this.data.classes[index - 1]?.id || '' : '';
    this.setData({ classIndex: index, classId, selectedStudent: null, models: [], visibleModels: [], wishlist: [], favoriteIds: [], loading: true, error: '' });
    this.loadStudents(classId);
  },
  async searchStudents() {
    try { await this.loadStudents(); } catch (error) { this.setData({ error: error.message || '学生列表加载失败' }); }
  },
  selectStudent(e) {
    if (this.data.pendingOrder?.attempted) return wx.showToast({ title: '请先完成或核对当前兑换', icon: 'none' });
    const student = this.data.students.find((item) => item.id === e.currentTarget.dataset.id);
    if (!student || student.id === this.data.selectedStudent?.id) return;
    this.setData({ selectedStudent: student, activeModel: null });
    this.loadCatalog(student.id);
  },
  onModelSearch(e) { this.setData({ modelQuery: e.detail.value }); },
  searchModels() { this.applyFilters(); },
  onGradeChange(e) { this.setData({ grade: ['ALL', 'LOW', 'HIGH'][Number(e.detail.value)] || 'ALL' }); this.applyFilters(); },
  onCategoryTap(e) { this.setData({ selectedCategory: e.currentTarget.dataset.category || '' }); this.applyFilters(); },
  loadMore() { this.setData({ visibleCount: this.data.visibleCount + 30 }); this.applyFilters(); },
  openModel(e) {
    if (this.data.pendingOrder?.attempted) return wx.showToast({ title: '有一笔兑换正在核对，请先处理', icon: 'none' });
    const model = this.data.visibleModels.find((item) => item.id === e.currentTarget.dataset.id);
    if (!model) return;
    const name = (this.data.selectedStudent?.name || '').replace(/[^\u4e00-\u9fa5]/g, '').slice(0, 4) || '太悦';
    this.setData({ activeModel: model, coverPath: model.coverPath || '', handleColor: 'red', baseColor: 'red', withSeal: false, sealText: name, styleIndex: 0, quantity: 1, orderError: '', pendingOrder: null, orderKey: '', orderAttempted: false });
  },
  closeModel() {
    if (this.data.orderBusy) return wx.showToast({ title: '正在核价，请稍等', icon: 'none' });
    if (this.data.pendingOrder?.attempted) return wx.showToast({ title: '请先完成或核对这笔兑换', icon: 'none' });
    const pending = this.data.pendingOrder;
    if (pending?.baseDesignId && !this.data.orderAttempted) void this.removeDraft(pending.baseDesignId);
    this.setData({ activeModel: null, pendingOrder: null, orderError: '', orderKey: '' });
  },
  async toggleFavorite(e) {
    const modelId = e.currentTarget.dataset.id, existing = this.data.wishlist.find((item) => item.modelId === modelId);
    if (!this.data.selectedStudent || !this.data.wishlistEnabled) return;
    try {
      if (existing) await getApp().request(`/wishlist/${encodeURIComponent(existing.id)}`, { method: 'DELETE' });
      else await getApp().request('/wishlist', { method: 'POST', data: { studentId: this.data.selectedStudent.id, modelId } });
      await this.loadCatalog(this.data.selectedStudent.id);
    } catch (error) { this.setData({ error: error.message || '收藏操作失败' }); }
  },
  discardPending() {
    if (this.data.orderBusy || this.data.pendingOrder?.attempted) return;
    const pending = this.data.pendingOrder;
    if (pending?.baseDesignId && !this.data.orderAttempted) void getApp().request(`/designs/${encodeURIComponent(pending.baseDesignId)}`, { method: 'DELETE' }).catch(() => {});
    this.setData({ pendingOrder: null, orderKey: '', orderAttempted: false, orderError: '' });
  },
  onHandleColor(e) { if (this.data.orderBusy || this.data.orderAttempted) return; this.discardPending(); this.setData({ handleColor: e.currentTarget.dataset.id }); },
  onBaseColor(e) { if (this.data.orderBusy || this.data.orderAttempted) return; this.discardPending(); this.setData({ baseColor: e.currentTarget.dataset.id }); },
  onWithSeal(e) { if (this.data.orderBusy || this.data.orderAttempted) return; this.discardPending(); this.setData({ withSeal: e.detail.value }); },
  onSealText(e) { if (this.data.orderBusy || this.data.orderAttempted) return; this.discardPending(); this.setData({ sealText: e.detail.value.replace(/\s/g, '').slice(0, 4) }); },
  onStyle(e) { if (this.data.orderBusy || this.data.orderAttempted) return; this.discardPending(); this.setData({ styleIndex: Number(e.detail.value) }); },
  quantityDown() { if (this.data.quantity > 1 && !this.data.orderBusy && !this.data.orderAttempted) { this.discardPending(); this.setData({ quantity: this.data.quantity - 1 }); } },
  quantityUp() { if (this.data.quantity < 8 && !this.data.orderBusy && !this.data.orderAttempted) { this.discardPending(); this.setData({ quantity: this.data.quantity + 1 }); } },
  async quoteOrder() {
    const model = this.data.activeModel, student = this.data.selectedStudent;
    if (!model || !student || this.data.orderBusy) return;
    const withSeal = this.data.withSeal, sealText = this.data.sealText, styleIndex = this.data.styleIndex, quantity = this.data.quantity;
    if (withSeal && !this.data.sealBaseEnabled) return this.setData({ orderError: '门店暂未开放印章底座定制' });
    if (withSeal && !/^[\u4e00-\u9fa5]{1,4}$/.test(sealText)) return this.setData({ orderError: '印章文字需为 1 到 4 个汉字' });
    const fontTag = this.data.styles[styleIndex].fontTag;
    const font = this.data.fonts.find((item) => item.styleTag === fontTag) || this.data.fonts[0];
    if (withSeal && !font) return this.setData({ orderError: '暂时没有可用字体，无法定制印章' });
    this.setData({ orderBusy: true, orderError: '' });
    let baseDesignId = null;
    try {
      if (withSeal) {
        const style = this.data.styles[styleIndex];
        const design = buildDesign(sealText, style, font.id);
        const saved = await getApp().request('/designs', { method: 'POST', data: { studentId: student.id, name: `${sealText}·${style.name}`, design } });
        baseDesignId = saved.id;
      }
      const quote = await getApp().request('/quotes', { method: 'POST', data: { studentId: student.id, handleModelId: model.id, baseDesignId, quantity } });
      if (!quote.enough) {
        if (baseDesignId) await getApp().request(`/designs/${encodeURIComponent(baseDesignId)}`, { method: 'DELETE' }).catch(() => {});
        return this.setData({ orderError: `积分不足：本单需 ${quote.total} 分，当前可用 ${quote.available} 分。` });
      }
      const pendingOrder = { baseDesignId, total: quote.total, studentId: student.id, modelId: model.id, quantity };
      const orderKey = this.data.orderKey || `mini-order-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      this.setData({ pendingOrder, orderKey });
      const paymentNote = this.data.pointsEnabled ? `${quote.total} 积分，提交后会按现有规则扣分。` : '按门店线下贴纸规则核销，不扣积分。';
      wx.showModal({ title: '确认兑换', content: `为 ${student.name} 提交「${model.title}」，${paymentNote}`, confirmText: '确认下单', success: ({ confirm }) => confirm ? this.submitOrder() : this.removeDraft(baseDesignId) });
    } catch (error) {
      if (baseDesignId) await getApp().request(`/designs/${encodeURIComponent(baseDesignId)}`, { method: 'DELETE' }).catch(() => {});
      this.setData({ orderError: error.message || '报价失败，请稍后重试' });
    } finally { this.setData({ orderBusy: false }); }
  },
  async removeDraft(id) {
    if (id) await getApp().request(`/designs/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
    this.setData({ pendingOrder: null, orderKey: '', orderAttempted: false });
  },
  async submitOrder() {
    const pending = this.data.pendingOrder, model = this.data.activeModel;
    if (!pending || !model || this.data.orderBusy || pending.retryBlocked) return;
    const actorId = getApp().globalData.user?.id;
    const storageKey = this.pendingCheckoutStorageKey(actorId);
    if (!pending.attempted) {
      if (!storageKey) return this.setData({ orderError: '账号信息尚未加载，请稍后重试。' });
      const body = {
        studentId: pending.studentId, handleModelId: pending.modelId, handleColor: this.data.handleColor,
        baseDesignId: pending.baseDesignId, baseColor: pending.baseDesignId ? this.data.baseColor : null,
        quantity: pending.quantity, expectedTotal: pending.total
      };
      const durable = { ...pending, attempted: true, createdAt: Date.now(), body, key: this.data.orderKey };
      try { wx.setStorageSync(storageKey, durable); }
      catch (_) { return this.setData({ orderError: '无法安全保存本次兑换状态，请检查设备存储空间后重试。' }); }
      this.setData({ pendingOrder: durable });
    }
    const durable = storageKey ? wx.getStorageSync(storageKey) : null;
    if (!durable?.key || !durable.body) return this.setData({ orderError: '本次兑换状态无法读取，请勿重新下单；请联系管理员核对。' });
    if (durable?.createdAt && Date.now() - durable.createdAt >= 23 * 60 * 60 * 1000) {
      const blocked = { ...durable, retryBlocked: true };
      wx.setStorageSync(storageKey, blocked);
      this.setData({ pendingOrder: blocked, orderError: '这笔兑换等待时间较长，系统已暂停重试以避免重复扣分。请核对订单或联系管理员处理。' });
      return;
    }
    this.setData({ orderBusy: true, orderError: '', orderAttempted: true });
    try {
      await getApp().request('/tasks', { method: 'POST', headers: { 'idempotency-key': durable.key }, data: durable.body });
      if (storageKey) wx.removeStorageSync(storageKey);
      wx.showToast({ title: '兑换已提交', icon: 'success' });
      this.setData({ activeModel: null, pendingOrder: null, orderKey: '', orderAttempted: false });
      await this.loadStudents();
    } catch (error) {
      const message = error.message || '提交结果暂时无法确认；请保持内容不变并用同一请求重试';
      if (error.statusCode >= 400 && error.statusCode < 500 && error.statusCode !== 409) {
        if (storageKey) wx.removeStorageSync(storageKey);
        this.setData({ pendingOrder: null, orderKey: '', orderAttempted: false,
          orderError: `${message}，本次没有创建兑换，可以修改内容后重新核价。` });
        return;
      }
      const uncertain = ['IDEMPOTENCY_UNKNOWN', 'IDEMPOTENCY_LEGACY'].includes(error.code);
      if (uncertain && storageKey) {
        const blocked = { ...durable, retryBlocked: true };
        wx.setStorageSync(storageKey, blocked);
        this.setData({ pendingOrder: blocked });
      }
      this.setData({ orderError: uncertain
        ? `${message} 为避免重复扣分，请核对订单或联系管理员处理。` : message });
    }
    finally { this.setData({ orderBusy: false }); }
  },
  pendingCheckoutStorageKey(actorId = getApp().globalData.user?.id) {
    return actorId ? `ty_miniprogram_pending_redemption:${actorId}` : '';
  },
  async restorePendingCheckout() {
    const key = this.pendingCheckoutStorageKey();
    if (!key || this.data.pendingOrder?.attempted) return;
    const pending = wx.getStorageSync(key);
    if (!pending?.attempted || !pending.body || !pending.key) return;
    const student = this.data.students.find((item) => item.id === pending.studentId) || { id: pending.studentId, name: '所选学生' };
    this.setData({ selectedStudent: student, activeModel: { id: pending.modelId, title: '待核对作品' },
      pendingOrder: pending, orderKey: pending.key, orderAttempted: true,
      handleColor: pending.body.handleColor, baseColor: pending.body.baseColor || 'red', quantity: pending.body.quantity });
    this.setData({ orderError: '检测到一笔尚未确认结果的兑换。重试会使用原请求和原幂等键；若等待超过 23 小时，请先联系管理员核对订单。' });
  },
  async reconcilePendingCheckout() {
    const pending = this.data.pendingOrder;
    if (!pending?.attempted || this.data.orderBusy) return;
    this.setData({ orderBusy: true, orderError: '' });
    try {
      const result = await getApp().request(`/tasks?studentId=${encodeURIComponent(pending.studentId)}&limit=100`);
      const start = (pending.createdAt || Date.now()) - 2 * 60 * 1000;
      const candidates = (result.items || []).filter((task) => task.studentId === pending.studentId &&
        task.handle?.modelId === pending.modelId && task.quantity === pending.quantity && task.pointsTotal === pending.total &&
        Date.parse(task.createdAt) >= start && Date.parse(task.createdAt) <= Date.now() + 2 * 60 * 1000);
      const details = candidates.map((task) => task.taskNo || task.id).join('、');
      this.setData({ orderError: candidates.length
        ? `找到疑似对应订单 ${details}。为避免重复扣分，本页已停止重试；请在“成品”订单列表确认后联系管理员处理。`
        : '暂未找到可确认的对应订单。为避免重复扣分，本页已停止重试，请联系管理员核对订单记录。' });
    } catch (error) { this.setData({ orderError: error.message || '订单核对失败，请联系管理员处理' }); }
    finally { this.setData({ orderBusy: false }); }
  }
});
