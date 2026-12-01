const ROLE_LABELS = { STUDENT: '学生', TEACHER: '老师', ADMIN: '管理员' };
const { requireAuthenticated } = require('../../lib/auth');

Page({
  data: {
    user: null, classes: [], classOptions: ['不指定班级'], classIndex: 0, accounts: [],
    role: 'STUDENT', roleOptions: ['学生', '老师', '管理员'], roleIndex: 0, filterOptions: ['全部', '学生', '老师', '管理员'],
    login: '', displayName: '', query: '', filterRole: '', uncertainLogin: '', loading: false, busy: false, error: '', notice: ''
  },
  onShow() {
    const app = getApp();
    if (!requireAuthenticated(app, wx, ['ADMIN', 'TECH'], '此页面仅管理员和 TECH 可用')) return;
    this.setData({ user: app.globalData.user });
    this.load();
  },
  onSessionReady() { this.onShow(); },
  onPullDownRefresh() { return Promise.resolve().then(() => this.load()).finally(() => wx.stopPullDownRefresh()); },
  async load() {
    if (!requireAuthenticated(getApp(), wx, ['ADMIN', 'TECH'], '此页面仅管理员和 TECH 可用')) return;
    const requestId = this.loadRequestId = (this.loadRequestId || 0) + 1;
    this.setData({ loading: true, error: '' });
    try {
      const [classes, accounts] = await Promise.all([
        getApp().request('/classes'),
        getApp().request(`/admin/accounts${this.data.filterRole ? `?role=${encodeURIComponent(this.data.filterRole)}` : ''}${this.data.query.trim() ? `${this.data.filterRole ? '&' : '?'}q=${encodeURIComponent(this.data.query.trim())}` : ''}`)
      ]);
      if (requestId !== this.loadRequestId) return;
      const items = classes.items || [];
      const classOptions = ['不指定班级', ...items.map((item) => item.name)];
      this.setData({ classes: items, classOptions, accounts: (accounts.items || []).map((item) => ({
        ...item,
        isSelf: item.id === getApp().globalData.user?.id,
        roleLabel: ROLE_LABELS[item.role] || item.role,
        statusLabel: item.status === 'ACTIVE' ? '正常' : '已停用',
        membershipClasses: items.map((classItem) => ({ ...classItem, checked: (item.classIds || []).includes(classItem.id) }))
      })) });
    } catch (error) {
      if (requestId === this.loadRequestId) this.setData({ error: error.message || '账号与班级加载失败' });
    } finally {
      if (requestId === this.loadRequestId) this.setData({ loading: false });
    }
  },
  onNameInput(e) { this.setData({ displayName: e.detail.value }); },
  onLoginInput(e) { this.setData({ login: e.detail.value }); },
  onQueryInput(e) { this.setData({ query: e.detail.value }); },
  onClassChange(e) { this.setData({ classIndex: Number(e.detail.value) }); },
  onRoleChange(e) { const index = Number(e.detail.value); this.setData({ roleIndex: index, role: ['STUDENT', 'TEACHER', 'ADMIN'][index] || 'STUDENT', classIndex: 0 }); },
  onFilterChange(e) { this.setData({ filterRole: ['', 'STUDENT', 'TEACHER', 'ADMIN'][Number(e.detail.value)] || '' }); this.load(); },
  async search() { this.load(); },
  async createClass() {
    const name = (this.data.newClassName || '').trim();
    if (!name) return this.setData({ error: '先填写班级名称' });
    this.setData({ busy: true, error: '', notice: '' });
    try {
      await getApp().request('/admin/classes', { method: 'POST', data: { name } });
      this.setData({ newClassName: '', notice: `已创建班级「${name}」` });
      await this.load();
    } catch (error) { this.setData({ error: error.message || '创建班级失败' }); }
    finally { this.setData({ busy: false }); }
  },
  onClassNameInput(e) { this.setData({ newClassName: e.detail.value }); },
  async createAccount() {
    if (this.data.uncertainLogin) return this.setData({ error: '请先核对上一次创建结果，避免重复提交。' });
    const login = this.data.login.trim(), displayName = this.data.displayName.trim();
    if (!/^[A-Za-z0-9_.-]{2,32}$/.test(login)) return this.setData({ error: '账号需为 2–32 位字母、数字、点、横线或下划线' });
    if (!displayName) return this.setData({ error: '请填写姓名' });
    const role = this.data.role;
    const classId = this.data.classes[this.data.classIndex - 1]?.id;
    const requestData = { login, displayName, role, classIds: role === 'ADMIN' || !classId ? [] : [classId] };
    this.setData({ busy: true, error: '', notice: '' });
    try {
      const result = await getApp().request('/admin/accounts', { method: 'POST', data: requestData });
      const password = result.tempPassword;
      this.setData({ login: '', displayName: '', classIndex: 0, uncertainLogin: '', notice: password ? '账号已创建。临时密码只显示这一次，请立即交给本人。' : '' });
      if (password) {
        wx.setClipboardData({ data: password });
        wx.showModal({ title: '账号已创建', content: `账号：${result.login}\n临时密码：${password}\n\n密码已复制到剪贴板，请安全转交并提醒妥善保管。`, showCancel: false, confirmText: '知道了' });
      } else if (role !== 'STUDENT') {
        this.setData({ notice: '账号创建请求已完成，但临时密码不会被保存或再次显示。请检查账号列表；如果没有收到首次密码，需要在管理端重设。' });
        wx.showModal({ title: '请核对创建结果', content: '为保护临时密码，系统不会保存或再次返回它。若账号已创建但没有收到首次密码，请在管理端重设。', showCancel: false, confirmText: '知道了' });
      } else {
        this.setData({ notice: '学生记录已创建。学生端不登录，因此没有密码。' });
        wx.showToast({ title: '学生已创建', icon: 'success' });
      }
      await this.load();
    } catch (error) {
      if (!error.statusCode || error.statusCode >= 500) {
        this.setData({ uncertainLogin: login });
        try {
          const result = await getApp().request(`/admin/accounts?q=${encodeURIComponent(login)}`);
          const created = (result.items || []).find((item) => item.login === login);
          if (created) {
            this.setData({ uncertainLogin: '', login: '', displayName: '', classIndex: 0, query: login, filterRole: created.role, error: '', notice: role === 'STUDENT'
              ? `学生账号 ${login} 已创建。学生不登录，因此没有密码。`
              : `账号 ${login} 已创建，但临时密码没有安全送达。请在账号列表中重置临时密码后再交给本人。` });
            await this.load();
            return;
          }
          this.setData({ uncertainLogin: '', error: `${error.message || '创建请求失败'}；已核对账号列表，未找到该账号，可以重新提交。` });
        } catch (_) {
          this.setData({ error: '创建结果暂时无法确认。请先核对账号列表，确认前不要重复创建。' });
        }
      } else this.setData({ error: error.message || '创建账号失败' });
    }
    finally { this.setData({ busy: false }); }
  },
  async verifyCreateResult() {
    const login = this.data.uncertainLogin;
    if (!login || this.data.busy) return;
    this.setData({ busy: true, error: '', notice: '' });
    try {
      const result = await getApp().request(`/admin/accounts?q=${encodeURIComponent(login)}`);
      const created = (result.items || []).find((item) => item.login === login);
      if (created) {
        this.setData({ uncertainLogin: '', login: '', displayName: '', classIndex: 0, query: login, filterRole: created.role, notice: `账号 ${login} 已创建。若未收到临时密码，请在账号列表中重置后安全转交。` });
        await this.load();
      } else {
        this.setData({ uncertainLogin: '', error: `账号列表中未找到 ${login}，现在可以重新提交创建。` });
      }
    } catch (error) { this.setData({ error: error.message || '核对失败；请保持当前页面，稍后重试核对。' }); }
    finally { this.setData({ busy: false }); }
  },
  async toggleStatus(e) {
    const account = this.data.accounts.find((item) => item.id === e.currentTarget.dataset.id);
    if (!account) return;
    const status = account.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    wx.showModal({ title: status === 'DISABLED' ? '停用账号' : '恢复账号', content: `确定${status === 'DISABLED' ? '停用' : '恢复'} ${account.name}（${account.login}）？`, success: async ({ confirm }) => {
      if (!confirm) return;
      this.setData({ busy: true, error: '' });
      try { await getApp().request(`/admin/accounts/${encodeURIComponent(account.id)}`, { method: 'PATCH', data: { status } }); await this.load(); }
      catch (error) { this.setData({ error: error.message || '账号状态更新失败' }); }
      finally { this.setData({ busy: false }); }
    } });
  },
  resetPassword(e) {
    const account = this.data.accounts.find((item) => item.id === e.currentTarget.dataset.id);
    if (!account || account.role === 'STUDENT' || account.isSelf || this.data.busy) return;
    wx.showModal({ title: '重置账号密码？', content: `将为 ${account.name}（${account.login}）生成新的临时密码，并退出该账号的所有会话。临时密码只展示一次。`, confirmText: '重置密码', success: async ({ confirm }) => {
      if (!confirm) return;
      this.setData({ busy: true, error: '', notice: '' });
      try {
        const key = `mini-password-reset-${account.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const result = await getApp().request(`/admin/accounts/${encodeURIComponent(account.id)}/reset-password`, { method: 'POST', headers: { 'idempotency-key': key } });
        if (!result.tempPassword) {
          this.setData({ notice: '密码重置请求已完成，但临时密码不会保存或再次返回。请重新执行重置以生成一组可安全交付的新密码。' });
          return;
        }
        const content = `账号：${account.login}\n临时密码：${result.tempPassword}\n\n`;
        wx.setClipboardData({ data: result.tempPassword,
          success: () => {
            this.setData({ notice: `${account.login} 的临时密码已重置并复制。` });
            wx.showModal({ title: '新临时密码', content: `${content}已复制到剪贴板，请安全转交给本人。`, showCancel: false, confirmText: '知道了' });
          },
          fail: () => {
            this.setData({ notice: `${account.login} 的临时密码已重置，复制失败，请手动复制。` });
            wx.showModal({ title: '新临时密码', content: `${content}复制失败，请手动复制并安全转交。`, showCancel: false, confirmText: '知道了' });
          }
        });
      } catch (error) { this.setData({ error: error.message || '重置密码失败；若请求结果不确定，可再次重置生成新的临时密码。' }); }
      finally { this.setData({ busy: false }); }
    } });
  },
  editMembership(e) {
    const id = e.currentTarget.dataset.id;
    const current = this.data.accounts.find((item) => item.id === id);
    const open = !current?.editingMembership;
    this.setData({ accounts: this.data.accounts.map((item) => ({
      ...item,
      editingMembership: item.id === id && open,
      selectedClassIds: item.id === id && open ? [...(item.classIds || [])] : item.selectedClassIds
    })) });
  },
  onMembershipChange(e) {
    const id = e.currentTarget.dataset.id, selected = new Set(e.detail.value || []);
    this.setData({ accounts: this.data.accounts.map((item) => item.id === id ? {
      ...item, selectedClassIds: [...selected],
      membershipClasses: item.membershipClasses.map((classItem) => ({ ...classItem, checked: selected.has(classItem.id) }))
    } : item) });
  },
  async saveMembership(e) {
    const account = this.data.accounts.find((item) => item.id === e.currentTarget.dataset.id);
    if (!account || this.data.busy) return;
    this.setData({ busy: true, error: '' });
    try {
      await getApp().request(`/admin/accounts/${encodeURIComponent(account.id)}`, { method: 'PATCH', data: { classIds: account.selectedClassIds ?? account.classIds ?? [] } });
      this.setData({ notice: `已更新 ${account.name} 的班级关系。`, accounts: this.data.accounts.map((item) => ({ ...item, editingMembership: false })) });
      await this.load();
    } catch (error) { this.setData({ error: error.message || '班级分配失败，请刷新后重试' }); }
    finally { this.setData({ busy: false }); }
  },
  openStudent(e) {
    const account = this.data.accounts.find((item) => item.id === e.currentTarget.dataset.id);
    if (account?.role === 'STUDENT') wx.navigateTo({ url: `/pages/student-profile/index?id=${encodeURIComponent(account.id)}` });
    else if (account?.role === 'TEACHER') wx.navigateTo({ url: `/pages/teacher-profile/index?id=${encodeURIComponent(account.id)}` });
  },
  goSchedule() { wx.navigateTo({ url: '/pages/schedule/index' }); }
});
