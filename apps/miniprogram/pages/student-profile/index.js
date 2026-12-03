const STATUS = { SCHEDULED: '待上课', IN_PROGRESS: '上课中', COMPLETED: '已结束', CANCELLED: '已取消' };
const ATTENDANCE = { PRESENT: '到课', EXCUSED: '请假', ABSENT: '缺课', MAKEUP: '补课', UNCONFIRMED: '待确认', CANCELLED: '取消' };
const ORDER = { QUEUED: '已下单', PREPARING: '正在准备', READY: '等待打印', STARTING: '准备开打', PRINTING: '正在制作', PAUSED: '暂时暂停', COMPLETED: '待交付', PICKED_UP: '已交付', CANCELLED: '已取消', EXCEPTION: '处理中', CLOSED: '已处理', REJECTED: '未通过' };
const FOLLOWUP_TYPE = { CONSECUTIVE_ABSENCE: '连续缺课', PACKAGE_EXPIRING: '课包临近到期' };
const FOLLOWUP_STATUS = { OPEN: '待处理', WAITING: '跟进中', RESOLVED: '已解决', CLOSED: '已关闭' };
const { requireAuthenticated } = require('../../lib/auth');
const { dateInZone, formatDate: dateLabel, localNoonIso } = require('../../lib/datetime');

Page({
  data: { id: '', profile: null, loading: false, error: '', followupLoadError: '', timeline: [], followups: [], followupInsights: [], selectedInsight: null, followupAction: '', followupNextAt: '', creatingFollowup: false, followupKey: '', attendanceCorrectionId: '', attendanceCorrectionOptions: ['到课', '请假', '缺课', '补课', '取消记录'], attendanceCorrectionValues: ['PRESENT', 'EXCUSED', 'ABSENT', 'MAKEUP', 'CANCELLED'], attendanceCorrectionIndex: 0, attendanceCorrectionStatus: 'PRESENT', attendanceCorrectionReason: '', attendanceCorrectionPending: false, attendanceCorrectionRetryBlocked: false, savingAttendanceCorrection: false, savingCourse: false, formOpen: false, retryLocked: false, courseType: '', packageName: '', purchasedCredits: '0', giftedCredits: '0', paidAmount: '', enrolledAt: '', validFrom: '', purchasedAt: '', expiresAt: '', expiryEnabled: false, pendingEnrollmentId: '', enrollmentKey: '', packageKey: '', coursePackagesEnabled: false, packageEntryId: '', packageEntryKind: '', packageEntryDelta: '', packageEntryRefundAmount: '', packageEntryReason: '', packageEntryDirectionIndex: 0, packageEntryDirectionOptions: ['增加', '减少'], packageEntryKey: '', packageEntryPending: false, pendingPackageEntryOther: false, savingPackageEntry: false, savingPackageStatus: '' },
  onLoad(query) { this.setData({ id: query.id || '' }); },
  arrangeMakeup(e) {
    const item = this.data.profile?.attendance.find((row) => row.sessionId === e.currentTarget.dataset.id);
    if (!item?.canArrangeMakeup) return;
    const student = this.data.profile.student;
    wx.navigateTo({ url: `/pages/schedule/index?makeupForSessionId=${encodeURIComponent(item.sessionId)}&studentId=${encodeURIComponent(student.id)}&studentName=${encodeURIComponent(student.name)}&studentLogin=${encodeURIComponent(student.login || '')}&makeupForLabel=${encodeURIComponent(item.dateLabel)}` });
  },
  onShow() {
    const app = getApp();
    if (!requireAuthenticated(app, wx, ['ADMIN', 'TECH'], '学生档案仅管理员和 TECH 可查看')) return;
    this.setData({ coursePackagesEnabled: app.globalData.user.modules?.coursePackages !== false });
    if (this.data.id) this.load();
  },
  onPullDownRefresh() { return Promise.resolve().then(() => this.data.id && this.load()).finally(() => wx.stopPullDownRefresh()); },
  async load() {
    if (!requireAuthenticated(getApp(), wx, ['ADMIN', 'TECH'], '学生档案仅管理员和 TECH 可查看')) return;
    this.setData({ loading: true, error: '' });
    try {
      const [profile, timeline, allFollowups, allInsights] = await Promise.all([
        getApp().request(`/admin/profiles/students/${encodeURIComponent(this.data.id)}`),
        getApp().request(`/admin/profiles/students/${encodeURIComponent(this.data.id)}/timeline?limit=20`),
        getApp().request('/admin/followups').catch((error) => ({ items: [], error })),
        getApp().request('/admin/followups/insights').catch((error) => ({ items: [], error }))
      ]);
      const attendance = (profile.attendance || []).slice(0, 12).map((item) => ({ ...item, attendanceLabel: ATTENDANCE[item.status] || item.status, sessionLabel: STATUS[item.sessionStatus] || item.sessionStatus, dateLabel: dateLabel(item.startsAt, profile.timezone), canCorrect: item.sessionStatus === 'COMPLETED' && Date.parse(item.startsAt) <= Date.now(),
        makeupLabel: item.makeupStatus === 'PLANNED' ? `已安排补课 · ${dateLabel(item.makeupStartsAt, profile.timezone)}` : item.makeupStatus === 'COMPLETED' ? '补课已完成' : item.makeupStatus === 'CANCELLED' ? '原补课已取消' : '',
        canArrangeMakeup: item.sessionStatus === 'COMPLETED' && ['EXCUSED', 'ABSENT'].includes(item.status) && !['PLANNED', 'COMPLETED'].includes(item.makeupStatus) }));
      const packages = (profile.packages || []).map((item) => ({ ...item, statusLabel: ({ ACTIVE: '有效', PAUSED: '已暂停', COMPLETED: '已结课', REFUNDED: '已退款' })[item.status] || item.status, expiryLabel: item.expiresAt ? dateLabel(item.expiresAt, profile.timezone) : '无固定期限', paidLabel: item.paidAmountCents == null ? '未记录' : `¥${(item.paidAmountCents / 100).toFixed(2)}` }));
      const orders = (profile.orders || []).slice(0, 12).map((item) => ({ ...item, statusLabel: ORDER[item.status] || item.status, dateLabel: dateLabel(item.at, profile.timezone), pickupDateLabel: dateLabel(item.pickedUpAt, profile.timezone) }));
      const student = { ...profile.student, createdDateLabel: dateLabel(profile.student.createdAt, profile.timezone) };
      const followups = (allFollowups.items || []).filter((item) => item.studentId === this.data.id).map((item) => ({ ...item,
        typeLabel: FOLLOWUP_TYPE[item.triggerType] || item.triggerType, statusLabel: FOLLOWUP_STATUS[item.status] || item.status,
        createdDateLabel: dateLabel(item.createdAt, profile.timezone), nextDateLabel: dateLabel(item.nextFollowupAt, profile.timezone), resultInput: item.result || '' }));
      const followupInsights = (allInsights.items || []).filter((item) => item.studentId === this.data.id).map((item) => ({ ...item,
        typeLabel: FOLLOWUP_TYPE[item.type] || item.type,
        evidenceLabel: item.type === 'CONSECUTIVE_ABSENCE'
          ? `${dateLabel(item.facts.latestAbsenceAt, profile.timezone)}、${dateLabel(item.facts.previousAbsenceAt, profile.timezone)} 两节已完成课堂记录为缺课`
          : `「${item.facts.packageName}」剩余 ${item.facts.remainingCredits} 节 · 到期 ${dateLabel(item.facts.expiresAt, profile.timezone)}` }));
      this.setData({ profile: { ...profile, student, attendance, packages, orders, classesLabel: (profile.classes || []).map((item) => item.name).join('、') || '未分班' }, timeline: (timeline.items || []).map((item) => ({ ...item, dateLabel: dateLabel(item.at, profile.timezone) })), followups, followupInsights,
        followupLoadError: allFollowups.error || allInsights.error ? '跟进数据暂时无法读取；档案其他内容仍可查看。' : '' });
      this.restorePendingPackageEntry(profile);
      this.restorePendingAttendanceCorrection(profile);
      const today = dateInZone(profile.timezone);
      this.setData({ enrolledAt: this.data.enrolledAt || today, purchasedAt: this.data.purchasedAt || today, validFrom: this.data.validFrom || today });
    } catch (error) { this.setData({ error: error.message || '学生档案加载失败' }); }
    finally { this.setData({ loading: false }); }
  },
  attendanceCorrectionStorageKey() {
    const actorId = getApp().globalData.user?.id;
    return actorId && this.data.id ? `ty_miniprogram_pending_attendance_correction:${actorId}:${this.data.id}` : '';
  },
  restorePendingAttendanceCorrection(profile) {
    const key = this.attendanceCorrectionStorageKey();
    if (!key) return;
    const pending = wx.getStorageSync(key);
    if (!pending?.key || !pending.body || !pending.sessionId) return;
    const index = this.data.attendanceCorrectionValues.indexOf(pending.body.status);
    this.setData({ attendanceCorrectionId: pending.sessionId, attendanceCorrectionStatus: pending.body.status,
      attendanceCorrectionIndex: Math.max(0, index), attendanceCorrectionReason: pending.body.reason,
      attendanceCorrectionPending: true, attendanceCorrectionRetryBlocked: !!pending.retryBlocked,
      error: '发现一笔到课更正结果待确认。重试仅会使用原请求和幂等键。' });
  },
  openAttendanceCorrection(e) {
    const sessionId = e.currentTarget.dataset.id;
    const item = this.data.profile?.attendance.find((row) => row.sessionId === sessionId);
    if (!item?.canCorrect || this.data.savingAttendanceCorrection) return;
    const index = this.data.attendanceCorrectionValues.indexOf(item.status);
    this.setData({ attendanceCorrectionId: sessionId, attendanceCorrectionStatus: item.status,
      attendanceCorrectionIndex: Math.max(0, index), attendanceCorrectionReason: '', attendanceCorrectionPending: false,
      attendanceCorrectionRetryBlocked: false, error: '' });
  },
  closeAttendanceCorrection() {
    if (!this.data.attendanceCorrectionPending && !this.data.savingAttendanceCorrection) this.setData({ attendanceCorrectionId: '', attendanceCorrectionReason: '', error: '' });
  },
  onAttendanceCorrectionStatus(e) {
    if (this.data.attendanceCorrectionPending) return;
    const attendanceCorrectionIndex = Number(e.detail.value) || 0;
    this.setData({ attendanceCorrectionIndex, attendanceCorrectionStatus: this.data.attendanceCorrectionValues[attendanceCorrectionIndex] });
  },
  onAttendanceCorrectionReason(e) { if (!this.data.attendanceCorrectionPending) this.setData({ attendanceCorrectionReason: e.detail.value }); },
  async saveAttendanceCorrection() {
    const storageKey = this.attendanceCorrectionStorageKey();
    if (!storageKey || this.data.savingAttendanceCorrection) return;
    let pending = wx.getStorageSync(storageKey);
    if (pending?.retryBlocked) return this.reconcileAttendanceCorrection(pending);
    if (!pending) {
      const current = this.data.profile?.attendance.find((row) => row.sessionId === this.data.attendanceCorrectionId);
      const reason = this.data.attendanceCorrectionReason.trim();
      if (!current?.canCorrect) return this.setData({ error: '只能更正已结束的历史课堂，请刷新后重试' });
      if (current.status === this.data.attendanceCorrectionStatus) return this.setData({ error: '更正后的状态与当前记录相同' });
      if (reason.length < 2) return this.setData({ error: '请填写至少 2 个字的更正原因' });
      pending = { key: `mini-attcorr-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        createdAt: Date.now(), sessionId: current.sessionId, fromStatus: current.status,
        body: { studentId: this.data.id, status: this.data.attendanceCorrectionStatus, reason } };
      try { wx.setStorageSync(storageKey, pending); }
      catch (_) { return this.setData({ error: '无法保存更正请求状态，请检查设备存储空间后重试' }); }
      this.setData({ attendanceCorrectionPending: true });
    }
    await this.sendAttendanceCorrection(pending, storageKey);
  },
  async sendAttendanceCorrection(pending, storageKey) {
    if (this.data.savingAttendanceCorrection) return;
    if (Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000) {
      const blocked = { ...pending, retryBlocked: true };
      wx.setStorageSync(storageKey, blocked);
      this.setData({ attendanceCorrectionPending: true, attendanceCorrectionRetryBlocked: true,
        error: '更正请求已超过安全重试时限。先核对原课堂记录与课时流水，系统不会自动重复提交。' });
      return;
    }
    this.setData({ savingAttendanceCorrection: true, error: '' });
    try {
      await getApp().request(`/admin/sessions/${encodeURIComponent(pending.sessionId)}/attendance-corrections`, {
        method: 'POST', headers: { 'idempotency-key': pending.key }, data: pending.body
      });
      wx.removeStorageSync(storageKey);
      this.setData({ attendanceCorrectionId: '', attendanceCorrectionReason: '', attendanceCorrectionPending: false,
        attendanceCorrectionRetryBlocked: false, error: '' });
      wx.showToast({ title: '到课和课时记录已纠正', icon: 'success' });
      await this.load();
    } catch (error) {
      const uncertain = !error.statusCode || error.statusCode >= 500 || error.code === 'IDEMPOTENCY_IN_PROGRESS';
      const blocked = ['IDEMPOTENCY_UNKNOWN', 'IDEMPOTENCY_LEGACY'].includes(error.code);
      if (uncertain || blocked) {
        const saved = { ...pending, retryBlocked: blocked };
        wx.setStorageSync(storageKey, saved);
        this.setData({ attendanceCorrectionPending: true, attendanceCorrectionRetryBlocked: blocked,
          error: error.message || '更正结果暂时无法确认，请保持内容不变后重试。' });
      } else {
        wx.removeStorageSync(storageKey);
        this.setData({ attendanceCorrectionPending: false, attendanceCorrectionRetryBlocked: false,
          error: error.message || '更正失败，请刷新课堂记录后重试' });
      }
    } finally { this.setData({ savingAttendanceCorrection: false }); }
  },
  async reconcileAttendanceCorrection(pending) {
    this.setData({ savingAttendanceCorrection: true, error: '' });
    try {
      const profile = await getApp().request(`/admin/profiles/students/${encodeURIComponent(this.data.id)}`);
      const current = (profile.attendance || []).find((item) => item.sessionId === pending.sessionId);
      if (current?.status === pending.body.status) {
        wx.removeStorageSync(this.attendanceCorrectionStorageKey());
        this.setData({ attendanceCorrectionId: '', attendanceCorrectionPending: false, attendanceCorrectionRetryBlocked: false });
        wx.showToast({ title: '已核对：更正已生效', icon: 'success' });
        await this.load();
      } else {
        this.setData({ error: `原课堂当前记录为“${ATTENDANCE[current?.status] || '未找到'}”，与待确认结果不同。为保护课时账本，请管理员核对后再处理。` });
      }
    } catch (error) { this.setData({ error: error.message || '读取最新课堂记录失败，请稍后再核对' }); }
    finally { this.setData({ savingAttendanceCorrection: false }); }
  },
  toggleCourseForm() { this.setData({ formOpen: !this.data.formOpen, error: '' }); },
  startFollowup(e) { this.setData({ selectedInsight: this.data.followupInsights.find((item) => item.id === e.currentTarget.dataset.id) || null, followupAction: '', followupNextAt: '', followupKey: '', error: '' }); },
  cancelFollowup() { this.setData({ selectedInsight: null, followupAction: '', followupNextAt: '', followupKey: '' }); },
  refreshFollowups() { this.setData({ selectedInsight: null, followupKey: '' }); return this.load(); },
  onFollowupAction(e) { this.setData({ followupAction: e.detail.value }); },
  onFollowupNextAt(e) { this.setData({ followupNextAt: e.detail.value }); },
  onFollowupResult(e) { const followups = this.data.followups.slice(); followups[e.currentTarget.dataset.index].resultInput = e.detail.value; this.setData({ followups }); },
  async createFollowup() {
    const { selectedInsight, followupAction, followupNextAt, profile } = this.data;
    if (!selectedInsight || followupAction.trim().length < 2) return this.setData({ error: '请填写具体跟进措施' });
    const key = this.data.followupKey || `mini-followup-${selectedInsight.studentId}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.setData({ followupKey: key, creatingFollowup: true, error: '' });
    try {
      await getApp().request('/admin/followups', { method: 'POST', headers: { 'idempotency-key': key }, data: {
        insightId: selectedInsight.id, action: followupAction.trim(),
        nextFollowupAt: followupNextAt ? localNoonIso(followupNextAt, profile.timezone) : null
      } });
      this.setData({ selectedInsight: null, followupAction: '', followupNextAt: '', followupKey: '' });
      wx.showToast({ title: '跟进已创建', icon: 'success' });
      await this.load();
    } catch (error) {
      const retryable = !error.statusCode || error.statusCode >= 500 || error.statusCode === 409;
      this.setData({ ...(retryable ? {} : { followupKey: '' }), error: error.message || '创建跟进失败' });
    } finally { this.setData({ creatingFollowup: false }); }
  },
  async updateFollowup(e) {
    const item = this.data.followups[e.currentTarget.dataset.index];
    if (!item) return;
    const status = e.currentTarget.dataset.status;
    const result = item.resultInput.trim();
    if (status === 'RESOLVED' && result.length < 2) return this.setData({ error: '标记已解决前，请填写处理结果' });
    try {
      await getApp().request(`/admin/followups/${encodeURIComponent(item.id)}`, { method: 'PATCH', data: {
        status, result: result || null
      } });
      wx.showToast({ title: '跟进已更新', icon: 'success' });
      await this.load();
    } catch (error) { this.setData({ error: error.message || '更新跟进失败' }); }
  },
  onCourseType(e) { this.setData({ courseType: e.detail.value }); },
  onPackageName(e) { this.setData({ packageName: e.detail.value }); },
  onPurchasedCredits(e) { this.setData({ purchasedCredits: e.detail.value }); },
  onGiftedCredits(e) { this.setData({ giftedCredits: e.detail.value }); },
  onPaidAmount(e) { this.setData({ paidAmount: e.detail.value }); },
  onEnrolledAt(e) { this.setData({ enrolledAt: e.detail.value }); },
  onPurchasedAt(e) { this.setData({ purchasedAt: e.detail.value }); },
  onValidFrom(e) { this.setData({ validFrom: e.detail.value }); },
  onExpiryToggle(e) { this.setData({ expiryEnabled: e.detail.value }); },
  onExpiresAt(e) { this.setData({ expiresAt: e.detail.value }); },
  async saveCoursePackage() {
    const { profile, courseType, packageName, purchasedCredits, giftedCredits, paidAmount, enrolledAt, purchasedAt, validFrom, expiresAt, expiryEnabled } = this.data;
    const purchased = Number(purchasedCredits), gifted = Number(giftedCredits);
    const paid = paidAmount.trim() ? Number(paidAmount) : null;
    if (!courseType.trim() || !packageName.trim()) return this.setData({ error: '请填写课程类型和课包名称' });
    if (!Number.isInteger(purchased) || purchased < 0 || !Number.isInteger(gifted) || gifted < 0 || purchased + gifted < 1) return this.setData({ error: '购买课时和赠送课时需为非负整数，且合计至少 1 节' });
    if (paid != null && (!Number.isFinite(paid) || paid < 0 || paid > 1000000)) return this.setData({ error: '实付金额格式不正确' });
    if (!enrolledAt || !purchasedAt || !validFrom || (expiryEnabled && !expiresAt)) return this.setData({ error: '请补齐报名日期、购买日期、有效开始日期和所需的到期日期' });
    if (expiryEnabled && expiresAt <= validFrom) return this.setData({ error: '到期日期必须晚于有效开始日期' });
    this.setData({ savingCourse: true, error: '' });
    try {
      let enrollmentId = this.data.pendingEnrollmentId;
      if (!enrollmentId) {
        const enrollmentKey = this.data.enrollmentKey || ('mini-enrollment-' + this.data.id + '-' + Date.now() + '-' + Math.random().toString(36).slice(2));
        this.setData({ enrollmentKey });
        const enrollment = await getApp().request('/admin/courses/enrollments', { method: 'POST', headers: { 'idempotency-key': enrollmentKey }, data: {
          studentId: this.data.id, courseType: courseType.trim(), enrolledAt: localNoonIso(enrolledAt, profile.timezone)
        } });
        enrollmentId = enrollment.id;
        this.setData({ pendingEnrollmentId: enrollmentId, enrollmentKey: '' });
      }
      const packageKey = this.data.packageKey || ('mini-package-' + this.data.id + '-' + Date.now() + '-' + Math.random().toString(36).slice(2));
      this.setData({ packageKey });
      await getApp().request('/admin/courses/packages', { method: 'POST', headers: { 'idempotency-key': packageKey }, data: {
        studentId: this.data.id, enrollmentId, name: packageName.trim(), purchasedCredits: purchased, giftedCredits: gifted,
        paidAmountCents: paid == null ? null : Math.round(paid * 100),
        purchasedAt: localNoonIso(purchasedAt, profile.timezone), validFrom: localNoonIso(validFrom, profile.timezone),
        expiresAt: expiryEnabled ? localNoonIso(expiresAt, profile.timezone) : null
      } });
      this.setData({ pendingEnrollmentId: '', enrollmentKey: '', packageKey: '', retryLocked: false, formOpen: false, courseType: '', packageName: '', purchasedCredits: '0', giftedCredits: '0', paidAmount: '', expiryEnabled: false, expiresAt: '' });
      wx.showToast({ title: '报名与课包已记录', icon: 'success' });
      await this.load();
    } catch (error) {
      const retryLocked = !error.statusCode || error.statusCode >= 500 || error.statusCode === 409;
      this.setData({ retryLocked, ...(retryLocked ? {} : { enrollmentKey: '', packageKey: '' }), error: error.message || '保存报名和课包失败' });
    }
    finally { this.setData({ savingCourse: false }); }
  },
  openPackageEntry(e) {
    if (this.data.savingPackageEntry || this.data.savingPackageStatus || this.data.packageEntryPending || this.data.pendingPackageEntryOther) return;
    const { id, kind } = e.currentTarget.dataset;
    const item = this.data.profile?.packages.find((pkg) => pkg.id === id);
    if (!item || !['ADJUSTMENT', 'REFUND'].includes(kind) || item.balance <= 0) return;
    this.setData({ packageEntryId: id, packageEntryKind: kind, packageEntryDelta: '', packageEntryRefundAmount: '', packageEntryReason: '', packageEntryDirectionIndex: 0, packageEntryKey: '', error: '' });
  },
  closePackageEntry() {
    if (!this.data.savingPackageEntry && !this.data.packageEntryPending) this.setData({ packageEntryId: '', packageEntryKind: '', packageEntryKey: '', error: '' });
  },
  onPackageEntryDelta(e) { this.setData({ packageEntryDelta: e.detail.value, packageEntryKey: '' }); },
  onPackageEntryDirection(e) { this.setData({ packageEntryDirectionIndex: Number(e.detail.value) || 0, packageEntryKey: '' }); },
  onPackageEntryRefundAmount(e) { this.setData({ packageEntryRefundAmount: e.detail.value, packageEntryKey: '' }); },
  onPackageEntryReason(e) { this.setData({ packageEntryReason: e.detail.value, packageEntryKey: '' }); },
  packageEntryStorageKey() {
    const actorId = getApp().globalData.user?.id;
    return actorId ? `ty_miniprogram_pending_course_entry:${actorId}` : '';
  },
  restorePendingPackageEntry(profile) {
    const key = this.packageEntryStorageKey();
    if (!key) return;
    const pending = wx.getStorageSync(key);
    if (!pending?.key || !pending.body || !pending.packageId) { this.setData({ pendingPackageEntryOther: false }); return; }
    if (pending.studentId !== this.data.id) {
      this.setData({ pendingPackageEntryOther: true, error: '另一个学生的课时流水结果仍待确认。请先打开对应学生档案完成安全重试。' });
      return;
    }
    const pkg = (profile.packages || []).find((item) => item.id === pending.packageId);
    if (!pkg) { this.setData({ pendingPackageEntryOther: true, error: '待确认课时流水对应的课包未在档案中找到，请联系管理员核对。' }); return; }
    const body = pending.body;
    this.setData({ pendingPackageEntryOther: false, packageEntryPending: true, packageEntryId: pkg.id, packageEntryKind: body.kind,
      packageEntryDelta: String(Math.abs(body.creditsDelta)), packageEntryDirectionIndex: body.creditsDelta < 0 ? 1 : 0,
      packageEntryRefundAmount: body.amountCents == null ? '' : String(body.amountCents / 100), packageEntryReason: body.reason,
      packageEntryKey: pending.key, error: '发现一笔未确认的课时流水。重试会使用原课包、金额和幂等键；请勿修改后重复登记。' });
  },
  async savePackageEntry() {
    const { profile, packageEntryId, packageEntryKind, packageEntryDelta, packageEntryRefundAmount, packageEntryReason } = this.data;
    const pkg = profile?.packages.find((item) => item.id === packageEntryId);
    if (!pkg || !['ADJUSTMENT', 'REFUND'].includes(packageEntryKind)) return;
    let body, key;
    const storageKey = this.packageEntryStorageKey();
    if (!storageKey) return this.setData({ error: '账号信息尚未加载，无法安全记录课时变更。' });
    if (this.data.packageEntryPending) {
      const pending = wx.getStorageSync(storageKey);
      if (!pending?.body || !pending.key || pending.packageId !== pkg.id) return this.setData({ error: '待确认请求无法读取，请勿重新登记；请联系管理员核对。' });
      body = pending.body; key = pending.key;
    } else {
      const credits = Math.abs(Number(packageEntryDelta));
      const amount = Number(packageEntryRefundAmount);
      const reason = packageEntryReason.trim();
      if (!Number.isInteger(credits) || credits <= 0) return this.setData({ error: '课时数需为非零整数' });
      if (packageEntryKind === 'ADJUSTMENT' && credits > 10000) return this.setData({ error: '单次调整课时不能超过 10000 节' });
      if (packageEntryKind === 'ADJUSTMENT' && this.data.packageEntryDirectionIndex === 1 && credits > pkg.balance) return this.setData({ error: '减少课时不能超过当前余额' });
      if (packageEntryKind === 'REFUND' && credits > pkg.balance) return this.setData({ error: '退款课时不能超过当前余额' });
      if (packageEntryKind === 'REFUND' && (!Number.isFinite(amount) || amount <= 0 || amount > 1000000)) return this.setData({ error: '请填写真实退款金额（0 至 100 万元）' });
      if (reason.length < 2) return this.setData({ error: '请填写至少 2 个字的业务原因' });
      const delta = packageEntryKind === 'REFUND' ? -credits : (this.data.packageEntryDirectionIndex === 1 ? -credits : credits);
      body = { kind: packageEntryKind, creditsDelta: delta, reason,
        ...(packageEntryKind === 'REFUND' ? { amountCents: Math.round(amount * 100) } : {}) };
      key = this.data.packageEntryKey || `mini-course-entry-${pkg.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      this.setData({ packageEntryKey: key, error: '' });
    }
    wx.showModal({ title: packageEntryKind === 'REFUND' ? '确认登记退款' : '确认调整课时',
      content: packageEntryKind === 'REFUND' ? `课包「${pkg.name}」减少 ${Math.abs(body.creditsDelta)} 节，记录退款 ¥${(body.amountCents / 100).toFixed(2)}。此操作会写入课时账本。` : `课包「${pkg.name}」课时变更 ${body.creditsDelta > 0 ? '+' : ''}${body.creditsDelta} 节。此操作会写入课时账本。`,
      confirmText: '确认记录', success: async ({ confirm }) => {
        if (!confirm || this.data.savingPackageEntry) return;
        if (!this.data.packageEntryPending) {
          try { wx.setStorageSync(storageKey, { studentId: this.data.id, packageId: pkg.id, body, key, createdAt: Date.now() }); }
          catch (_) { return this.setData({ error: '无法安全保存这笔课时操作，请检查设备存储空间后重试。' }); }
          this.setData({ packageEntryPending: true });
        }
        this.setData({ savingPackageEntry: true });
        try {
          await getApp().request(`/admin/courses/packages/${encodeURIComponent(pkg.id)}/entries`, { method: 'POST', headers: { 'idempotency-key': key }, data: body });
          wx.removeStorageSync(storageKey);
          this.setData({ packageEntryId: '', packageEntryKind: '', packageEntryDelta: '', packageEntryRefundAmount: '', packageEntryReason: '', packageEntryKey: '', packageEntryPending: false, error: '' });
          wx.showToast({ title: '课时流水已记录', icon: 'success' });
          await this.load();
        } catch (error) {
          const retryable = !error.statusCode || error.statusCode >= 500 || error.statusCode === 409;
          if (!retryable) { wx.removeStorageSync(storageKey); this.setData({ packageEntryKey: '', packageEntryPending: false }); }
          this.setData({ error: retryable ? `${error.message || '课时记录结果不确定'}；可使用同一请求安全重试。` : `${error.message || '课时记录失败'}；本次未记入，可以修改后重试。` });
        } finally { this.setData({ savingPackageEntry: false }); }
      }
    });
  },
  setPackageStatus(e) {
    const pkg = this.data.profile?.packages.find((item) => item.id === e.currentTarget.dataset.id);
    const status = e.currentTarget.dataset.status;
    if (!pkg || !['PAUSED', 'ACTIVE'].includes(status) || this.data.savingPackageStatus || this.data.savingPackageEntry) return;
    const label = status === 'PAUSED' ? '暂停' : '恢复';
    wx.showModal({ title: `${label}课包？`, content: `确认${label}「${pkg.name}」？${status === 'PAUSED' ? '暂停期间不会用于自动消课。' : '恢复后按原有效期规则继续使用。'}`,
      confirmText: `确认${label}`, success: async ({ confirm }) => {
        if (!confirm || this.data.savingPackageStatus) return;
        this.setData({ savingPackageStatus: pkg.id, error: '' });
        try {
          await getApp().request(`/admin/courses/packages/${encodeURIComponent(pkg.id)}/status`, { method: 'POST', data: { status } });
          wx.showToast({ title: status === 'PAUSED' ? '课包已暂停' : '课包已恢复', icon: 'success' });
          await this.load();
        } catch (error) {
          if (!error.statusCode || error.statusCode >= 500) {
            await this.load();
            this.setData({ error: '状态请求结果不确定，已刷新课包信息，请先核对当前状态。' });
          } else this.setData({ error: error.message || '课包状态更新失败' });
        } finally { this.setData({ savingPackageStatus: '' }); }
      }
    });
  }
});
