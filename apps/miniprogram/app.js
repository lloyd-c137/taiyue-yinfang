// Set only to an isolated development API until mini-program acceptance is complete.
const API_BASE = '';
const API_BASE_STORAGE_KEY = 'ty_miniprogram_api_base';
function apiUrl(base, path) {
  const origin = String(base || '').replace(/\/+$/, '');
  if (!origin) throw new Error('请先配置隔离测试环境的 HTTPS API 域名');
  if (!/^https:\/\/[^/@\s?#]+$/i.test(origin)) throw new Error('小程序 API 仅允许配置 HTTPS 域名');
  return `${origin}/api/v1${path}`;
}

function assetUrl(base, key) {
  const origin = String(base || '').replace(/\/+$/, '');
  if (!origin) throw new Error('请先配置隔离测试环境的 HTTPS API 域名');
  if (!/^https:\/\/[^/@\s?#]+$/i.test(origin)) throw new Error('小程序 API 仅允许配置 HTTPS 域名');
  if (key.startsWith('/')) return `${origin}${key}`;
  return `${origin}/api/v1/files/${key.split('/').map(encodeURIComponent).join('/')}`;
}

App({
  globalData: { apiBase: API_BASE, user: null, token: '', authStatus: 'unknown' },

  onLaunch() {
    const savedBase = wx.getStorageSync(API_BASE_STORAGE_KEY);
    if (!this.globalData.apiBase && typeof savedBase === 'string' && /^https:\/\/[^/@\s?#]+$/i.test(savedBase.trim())) {
      this.globalData.apiBase = savedBase.trim();
    }
    const session = wx.getStorageSync('ty_miniprogram_session');
    if (!session || !session.accessToken) {
      this.globalData.authStatus = 'anonymous';
      return;
    }
    this.restoreSession(session);
  },

  setApiBase(origin) {
    const cleaned = String(origin || '').trim().replace(/\/+$/, '');
    if (!/^https:\/\/[^/@\s?#]+$/i.test(cleaned)) throw new Error('请输入有效的 HTTPS 服务器地址（如 https://taiyue.lloydev.site）');
    this.globalData.apiBase = cleaned;
    wx.setStorageSync(API_BASE_STORAGE_KEY, cleaned);
    return cleaned;
  },

  restoreSession(session = wx.getStorageSync('ty_miniprogram_session')) {
    if (!session || !session.accessToken) {
      this.globalData.authStatus = 'anonymous';
      this.globalData.token = '';
      this.globalData.user = null;
      return Promise.resolve();
    }
    this.syncTabBarForRole(session.role);
    this.globalData.token = session.accessToken;
    this.globalData.user = null;
    this.globalData.authStatus = 'checking';
    return this.request('/auth/me').then((result) => {
      if (this.globalData.token !== session.accessToken) return;
      if (!result.user) return this.clearSession(session.accessToken);
      this.globalData.user = result.user;
      this.globalData.token = session.accessToken;
      this.globalData.authStatus = 'authenticated';
      wx.setStorageSync('ty_miniprogram_session', { ...session, role: result.user.role, displayName: result.user.displayName });
      this.syncTabBarForRole(result.user.role);
      getCurrentPages().forEach((page) => {
        if (page.onSessionReady) page.onSessionReady();
        else if (page.onShow) page.onShow();
      });
    }).catch((error) => {
      if (this.globalData.token !== session.accessToken) return;
      if (error.statusCode === 401) this.clearSession(session.accessToken);
      else {
        this.globalData.authStatus = 'unavailable';
        getCurrentPages().forEach((page) => page.onSessionCheckFailed && page.onSessionCheckFailed(error));
      }
    });
  },

  request(path, options = {}) {
    let url;
    try { url = apiUrl(this.globalData.apiBase, path); }
    catch (error) { return Promise.reject(error); }
    const requestToken = this.globalData.token;
    const headers = {
      'x-requested-with': 'taiyue',
      'x-taiyue-client': 'miniprogram',
      ...(requestToken ? { authorization: `Bearer ${requestToken}` } : {}),
      ...(options.data ? { 'content-type': 'application/json' } : {}),
      ...(options.method && options.method !== 'GET' ? { 'idempotency-key': `${Date.now()}-${Math.random().toString(36).slice(2)}` } : {}),
      ...(options.headers || {})
    };
    return new Promise((resolve, reject) => wx.request({
      url,
      method: options.method || 'GET',
      data: options.data,
      header: headers,
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve(res.data);
        const error = new Error(res.data && res.data.message ? res.data.message : '请求失败，请稍后重试');
        error.statusCode = res.statusCode;
        error.code = res.data && res.data.code;
        if (res.statusCode === 401) this.clearSession(requestToken);
        reject(error);
      },
      fail: () => reject(new Error('网络连接失败，请检查网络后重试'))
    }));
  },

  download(path) {
    let url;
    try { url = path.startsWith('/files/') ? apiUrl(this.globalData.apiBase, path) : assetUrl(this.globalData.apiBase, path); }
    catch (error) { return Promise.reject(error); }
    const requestToken = this.globalData.token;
    const isStaticAsset = path.startsWith('/') && !path.startsWith('/files/');
    return new Promise((resolve, reject) => wx.downloadFile({
      url,
      header: isStaticAsset ? {} : { 'x-requested-with': 'taiyue', 'x-taiyue-client': 'miniprogram', ...(requestToken ? { authorization: `Bearer ${requestToken}` } : {}) },
      success: (res) => {
        if (res.statusCode === 200) return resolve(res.tempFilePath);
        if (res.statusCode === 401 && !isStaticAsset) this.clearSession(requestToken);
        const error = new Error(res.statusCode === 401 ? '登录状态已失效，请重新登录' : '图片暂时无法加载');
        error.statusCode = res.statusCode;
        reject(error);
      },
      fail: () => reject(new Error('图片暂时无法加载'))
    }));
  },

  setSession(session) {
    this.globalData.token = session.accessToken;
    // A newly issued token is provisional until /auth/me confirms the account and role.
    this.globalData.user = null;
    this.globalData.authStatus = 'checking';
    this.syncTabBarForRole(session.role);
    wx.setStorageSync('ty_miniprogram_session', session);
  },

  syncTabBarForRole(role) {
    const update = role === 'TEACHER' ? wx.showTabBarItem : wx.hideTabBarItem;
    if (typeof update === 'function') update.call(wx, { index: 1 });
  },

  clearSession(expectedToken) {
    if (expectedToken !== undefined && this.globalData.token !== expectedToken) return;
    this.globalData.token = '';
    this.globalData.user = null;
    this.globalData.authStatus = 'anonymous';
    wx.removeStorageSync('ty_miniprogram_session');
    const pages = getCurrentPages();
    if (pages.length && pages[pages.length - 1].route !== 'pages/login/index') {
      wx.reLaunch({ url: '/pages/login/index' });
    }
  }
});
