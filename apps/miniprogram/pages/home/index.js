const { formatTime } = require('../../lib/datetime');

Page({
  data: { user: null, ready: false, authChecking: false, authError: '', today: null, loading: false, error: '', followups: [], followupCount: 0, followupError: '',
    teacherLoading: false, teacherError: '', teacherLessons: [], teacherPendingDeliveries: [], teacherUnconfirmedCount: 0, nextTeacherLesson: null, nextTeacherLessonId: '', deliveryLoadError: '',
    interestOpen: false, interestLoading: false, interestExp: null, interestCohorts: [], interestParticipants: [], interestCohortIdx: 0, interestStudents: [], interestStudentName: '', interestStudentId: null, interestType: 'interest_express', interestBusy: false },
  onShow() { this.syncUser(); },
  onSessionReady() { this.syncUser(); },
  onSessionCheckFailed(error) {
    this.setData({ authChecking: false, authError: error?.message || '暂时无法核验登录状态，请检查网络后重试。' });
  },
  retrySessionCheck() {
    this.setData({ authChecking: true, authError: '' });
    return getApp().restoreSession();
  },
  onPullDownRefresh() {
    const role = this.data.user?.role || getApp().globalData.user?.role;
    const refresh = role === 'TEACHER' ? this.loadTeacherHome : this.loadAdminToday;
    return Promise.resolve().then(() => refresh.call(this)).finally(() => wx.stopPullDownRefresh());
  },
  syncUser() {
    const app = getApp();
    const session = wx.getStorageSync('ty_miniprogram_session');
    if (!session || !session.accessToken) return wx.reLaunch({ url: '/pages/login/index' });
    if (!app.globalData.user || app.globalData.authStatus !== 'authenticated') {
      this.setData({ user: null, ready: false, authChecking: app.globalData.authStatus === 'checking',
        authError: app.globalData.authStatus === 'unavailable' ? '暂时无法核验登录状态，请检查网络后重试。' : '' });
      return;
    }
    const user = app.globalData.user;
    this.setData({ user, ready: true, authChecking: false, authError: '' });
    if (user.role === 'TEACHER') this.loadTeacherHome();
    if (user.role === 'ADMIN' || user.role === 'TECH') this.loadAdminToday();
  },
  goClassroom() { getApp().globalData.openLessonId = ''; wx.switchTab({ url: '/pages/classroom/index' }); },
  openTeacherSession(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    getApp().globalData.openLessonId = id;
    wx.switchTab({ url: '/pages/classroom/index' });
  },
  goPoints() { wx.navigateTo({ url: '/pages/points/index' }); },
  goShop() { wx.switchTab({ url: '/pages/shop/index' }); },
  goDelivery() { getApp().globalData.openTaskId = ''; wx.switchTab({ url: '/pages/delivery/index' }); },
  openTeacherDelivery(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    getApp().globalData.openTaskId = id;
    wx.switchTab({ url: '/pages/delivery/index' });
  },
  goManagement() { wx.navigateTo({ url: '/pages/management/index' }); },
  goDevices() { wx.navigateTo({ url: '/pages/tech-devices/index' }); },
  goTechOrders() { wx.navigateTo({ url: '/pages/tech-orders/index' }); },
  goTechModules() { wx.navigateTo({ url: '/pages/tech-modules/index' }); },
  goSchedule() { wx.navigateTo({ url: '/pages/schedule/index' }); },
  async openQuickInterest() {
    this.setData({ interestOpen: true, interestLoading: true });
    try {
      const res = await getApp().request('/teacher/interest-logs/active');
      const cohorts = res.cohorts || [];
      const participants = res.participants || [];
      const firstId = cohorts[0]?.id || '';
      const interestStudents = participants.filter((p) => !firstId || p.cohortId === firstId);
      this.setData({ interestExp: res.experiment || null, interestCohorts: cohorts, interestParticipants: participants, interestCohortIdx: 0, interestStudents, interestStudentName: '', interestStudentId: null });
    } catch (error) {
      wx.showToast({ title: error.message || '加载实验失败', icon: 'none' });
      this.setData({ interestOpen: false });
    } finally {
      this.setData({ interestLoading: false });
    }
  },
  closeQuickInterest() { this.setData({ interestOpen: false }); },
  noop() {},
  onInterestCohortChange(e) {
    const idx = Number(e.detail.value) || 0;
    const cid = this.data.interestCohorts[idx]?.id || '';
    const interestStudents = this.data.interestParticipants.filter((p) => !cid || p.cohortId === cid);
    this.setData({ interestCohortIdx: idx, interestStudents, interestStudentName: '', interestStudentId: null });
  },
  pickInterestStudent(e) {
    const { name, id } = e.currentTarget.dataset;
    this.setData({ interestStudentName: name, interestStudentId: id || null });
  },
  pickInterestType(e) {
    this.setData({ interestType: e.currentTarget.dataset.type });
  },
  async submitQuickInterest() {
    const cohortId = this.data.interestCohorts[this.data.interestCohortIdx]?.id;
    if (!cohortId || !this.data.interestStudentName || this.data.interestBusy) return;
    this.setData({ interestBusy: true });
    try {
      await getApp().request('/teacher/interest-logs', {
        method: 'POST',
        data: { cohortId, studentId: this.data.interestStudentId, studentName: this.data.interestStudentName, eventType: this.data.interestType, attributionSource: 'UNKNOWN' }
      });
      wx.showToast({ title: '已记入实验台账', icon: 'success' });
      this.setData({ interestOpen: false });
    } catch (error) {
      wx.showToast({ title: error.message || '记录失败', icon: 'none' });
    } finally {
      this.setData({ interestBusy: false });
    }
  },
  openFollowupStudent(e) {
    const studentId = e.currentTarget.dataset.id;
    if (studentId) wx.navigateTo({ url: `/pages/student-profile/index?id=${encodeURIComponent(studentId)}` });
  },
  async loadTeacherHome() {
    if (this.data.teacherLoading) return;
    this.setData({ teacherLoading: true, teacherError: '', deliveryLoadError: '' });
    const app = getApp();
    const settled = (promise) => promise.then((value) => ({ ok: true, value }), (reason) => ({ ok: false, reason }));
    const [lessonsResult, deliveryResult] = await Promise.all([
      settled(app.request('/teacher/sessions/today')),
      settled(app.request('/tasks?status=COMPLETED&limit=20'))
    ]);
    const now = Date.now();
    if (lessonsResult.ok) {
      const result = lessonsResult.value;
      const timezone = result.timezone || 'Asia/Shanghai';
      const sessions = result.sessions || [];
      const teacherLessons = sessions.map((item) => {
        const started = Date.parse(item.startsAt) <= now;
        const unconfirmed = (item.roster || []).filter((row) => row.status === 'UNCONFIRMED').length;
        const statusLabel = item.status === 'COMPLETED' ? '已结束' : item.status === 'CANCELLED' ? '已取消'
          : item.status === 'IN_PROGRESS' ? '进行中' : started ? '待记录' : '未开始';
        return { ...item, timeLabel: formatTime(item.startsAt, timezone), statusLabel, unconfirmed,
          recordLabel: item.status === 'COMPLETED' ? '到课已记录' : item.status === 'CANCELLED' ? '课程已取消'
            : started && unconfirmed ? `待确认 ${unconfirmed} 人` : started ? '可进入课堂' : '尚未开始' };
      });
      const actionable = sessions.filter((item) => !['COMPLETED', 'CANCELLED'].includes(item.status));
      const inProgress = actionable.find((item) => item.status === 'IN_PROGRESS');
      const next = inProgress || actionable.find((item) => Date.parse(item.startsAt) > now) || actionable[0] || null;
      const currentUnconfirmed = sessions.filter((item) => !['COMPLETED', 'CANCELLED'].includes(item.status) && Date.parse(item.startsAt) <= now)
        .reduce((sum, item) => sum + (item.roster || []).filter((row) => row.status === 'UNCONFIRMED').length, 0);
      this.setData({ teacherLessons, teacherUnconfirmedCount: currentUnconfirmed, nextTeacherLessonId: next?.id || '',
        nextTeacherLesson: next ? { ...next, timeLabel: formatTime(next.startsAt, timezone), statusLabel: next.status === 'IN_PROGRESS' ? '进行中' : Date.parse(next.startsAt) > now ? '即将开始' : '待记录' } : null });
    } else this.setData({ teacherError: lessonsResult.reason?.message || '今天的课堂暂时无法加载' });
    if (deliveryResult.ok) {
      this.setData({ teacherPendingDeliveries: (deliveryResult.value.items || []).slice(0, 3) });
    } else this.setData({ deliveryLoadError: deliveryResult.reason?.message || '待交付订单暂时无法加载' });
    this.setData({ teacherLoading: false });
  },
  async loadAdminToday() {
    this.setData({ loading: true, error: '' });
    try {
      const app = getApp();
      const user = this.data.user || app.globalData.user;
      const followupRequest = user?.role === 'ADMIN'
        ? Promise.all([app.request('/admin/followups?status=OPEN'), app.request('/admin/followups/metrics')])
          .then(([list, metrics]) => ({ items: list.items || [], count: Number(metrics.open) || 0 }))
          .catch((error) => ({ items: [], count: 0, error }))
        : Promise.resolve({ items: [], count: 0 });
      const [today, followupResult] = await Promise.all([app.request('/admin/today'), followupRequest]);
      const timezone = today.timezone || 'Asia/Shanghai';
      today.lessons = (today.lessons || []).map((item) => ({ ...item,
        timeLabel: item.startsAt ? formatTime(item.startsAt, timezone) : ''
      }));
      const followupItems = followupResult.items || [];
      this.setData({ today, followupCount: followupResult.count,
        followups: followupItems.slice(0, 5).map((item) => ({ ...item,
          nextFollowupLabel: item.nextFollowupAt ? item.nextFollowupAt.slice(0, 10) : '未设下次时间' })),
        followupError: followupResult.error ? '跟进记录暂时无法加载，请稍后重试。' : '' });
    }
    catch (error) { this.setData({ error: error.message || '经营概览加载失败' }); }
    finally { this.setData({ loading: false }); }
  }
});
