Page({
  data: { login: '', password: '', loading: false, error: '', sessionCheckError: '', sessionCheckState: '' },
  onLoad() { this.redirectIfSignedIn(); },
  onShow() {
    const app = getApp();
    if (app.globalData.token && app.globalData.authStatus === 'checking') {
      this.setData({ sessionCheckState: 'checking', sessionCheckError: '正在核验登录状态…', loading: true });
    } else if (app.globalData.token && app.globalData.authStatus === 'unavailable' && !this.data.sessionCheckError) {
      this.setData({ sessionCheckState: 'unavailable', sessionCheckError: '暂时无法确认登录状态，请检查网络后重试。', loading: false });
    }
    this.redirectIfSignedIn();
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
      wx.switchTab({ url: '/pages/home/index' });
    } catch (error) {
      if (issuedToken && app.globalData.token === issuedToken) {
        app.globalData.authStatus = 'unavailable';
        this.setData({ sessionCheckState: 'unavailable', sessionCheckError: error.message || '暂时无法确认登录状态，请检查网络后重试。' });
      } else this.setData({ error: error.message || '登录失败，请重试' });
    } finally {
      this.setData({ loading: false, password: '' });
    }
  }
});
