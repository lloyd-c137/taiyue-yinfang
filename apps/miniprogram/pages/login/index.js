Page({
  data: {
    login: '',
    password: '',
    loading: false,
    error: '',
    sessionCheckError: '',
    sessionCheckState: '',
    showServerConfig: false,
    apiBaseInput: '',
    currentApiBase: ''
  },
  onLoad() { this.syncServerConfig(); this.redirectIfSignedIn(); },
  onShow() {
    const app = getApp();
    this.syncServerConfig();
    if (app.globalData.token && app.globalData.authStatus === 'checking') {
      this.setData({ sessionCheckState: 'checking', sessionCheckError: '正在核验登录状态…', loading: true });
    } else if (app.globalData.token && app.globalData.authStatus === 'unavailable' && !this.data.sessionCheckError) {
      this.setData({ sessionCheckState: 'unavailable', sessionCheckError: '暂时无法确认登录状态，请检查网络后重试。', loading: false });
    }
    this.redirectIfSignedIn();
  },
  syncServerConfig() {
    const base = getApp().globalData.apiBase || '';
    const valid = /^https:\/\/[^/@\s?#]+$/i.test(base);
    this.setData({ currentApiBase: valid ? base : '', apiBaseInput: this.data.apiBaseInput || (valid ? base : '') });
  },
  toggleServerConfig() {
    this.setData({ showServerConfig: !this.data.showServerConfig, error: '' });
  },
  onApiBaseInput(e) {
    this.setData({ apiBaseInput: e.detail.value });
  },
  useProductionOrigin() {
    this.setData({ apiBaseInput: 'https://taiyue.lloydev.site' });
    this.saveApiBase();
  },
  saveApiBase() {
    try {
      const saved = getApp().setApiBase(this.data.apiBaseInput);
      this.setData({ currentApiBase: saved, apiBaseInput: saved, showServerConfig: false, error: '' });
      wx.showToast({ title: '服务器地址已保存', icon: 'success' });
    } catch (error) {
      this.setData({ error: error.message || '服务器地址格式不对' });
    }
  },
  onSessionReady() { this.redirectIfSignedIn(); },
  onSessionCheckFailed(error) {
    this.setData({ loading: false, sessionCheckState: 'unavailable', sessionCheckError: error?.message || '暂时无法确认登录状态，请检查网络后重试。' });
  },
  redirectIfSignedIn() {
    const app = getApp();
    if (app.globalData.authStatus === 'authenticated' && app.globalData.user) wx.switchTab({ url: '/pages/home/index' });
  },
  async retrySessionCheck() {
    const app = getApp();
    if (!app.globalData.token || this.data.loading) return;
    this.setData({ loading: true, sessionCheckState: 'checking', sessionCheckError: '正在核验登录状态…' });
    await app.restoreSession();
    if (app.globalData.authStatus === 'unavailable' && this.data.sessionCheckState !== 'unavailable') this.setData({ sessionCheckState: 'unavailable', sessionCheckError: '暂时无法确认登录状态，请检查网络后重试。' });
    this.setData({ loading: false });
    this.redirectIfSignedIn();
  },
  onLoginInput(e) { this.setData({ login: e.detail.value }); },
  onPasswordInput(e) { this.setData({ password: e.detail.value }); },
  async submit() {
    const app = getApp();
    if (app.globalData.token && app.globalData.authStatus !== 'anonymous') return;
    const login = this.data.login.trim();
    if (!login || !this.data.password) return this.setData({ error: '请输入账号和密码' });
    this.setData({ loading: true, error: '', sessionCheckError: '', sessionCheckState: '' });
    let issuedToken = '';
    try {
      const session = await app.request('/auth/miniprogram/login', { method: 'POST', data: { login, password: this.data.password } });
      issuedToken = session.accessToken;
      app.setSession({ accessToken: session.accessToken, role: session.role, displayName: session.displayName });
      const profile = await app.request('/auth/me');
      if (!profile.user) {
        app.clearSession(session.accessToken);
        throw new Error('登录状态已失效，请重新登录');
      }
      app.globalData.user = profile.user;
      app.globalData.authStatus = 'authenticated';
      app.syncTabBarForRole(profile.user.role);
      this.setData({ password: '' });
      wx.switchTab({ url: '/pages/home/index' });
    } catch (error) {
      if (issuedToken && app.globalData.token === issuedToken) {
        app.globalData.authStatus = 'unavailable';
        this.setData({ sessionCheckState: 'unavailable', sessionCheckError: error.message || '暂时无法确认登录状态，请检查网络后重试。' });
      } else {
        const msg = error.message || '登录失败，请重试';
        this.setData({ error: msg, ...(msg.includes('HTTPS') ? { showServerConfig: true } : {}) });
      }
    } finally {
      this.setData({ loading: false });
    }
  }
});
