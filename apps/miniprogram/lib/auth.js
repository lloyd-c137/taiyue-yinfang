function requireAuthenticated(app, wx, allowedRoles, deniedMessage = '当前账号无权访问此页面') {
  const session = wx.getStorageSync('ty_miniprogram_session');
  if (!session || !session.accessToken) {
    wx.reLaunch({ url: '/pages/login/index' });
    return false;
  }

  const user = app.globalData.user;
  if (app.globalData.authStatus !== 'authenticated' || !user) {
    if (app.globalData.authStatus === 'unavailable') wx.switchTab({ url: '/pages/home/index' });
    return false;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    wx.showToast({ title: deniedMessage, icon: 'none' });
    wx.switchTab({ url: '/pages/home/index' });
    return false;
  }
  return true;
}

module.exports = { requireAuthenticated };
