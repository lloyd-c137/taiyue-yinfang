const DAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const SESSION_STATUS = { SCHEDULED: '待上课', IN_PROGRESS: '上课中', COMPLETED: '已结束', CANCELLED: '已取消' };
const { requireAuthenticated } = require('../../lib/auth');
const { dateInZone, formatMonthDay, formatTime, formatWeekday } = require('../../lib/datetime');
function addDays(date, days) {
  const value = new Date(date + 'T12:00:00.000Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
function formatDate(value, timezone) {
  if (!value) return '';
  return `${formatMonthDay(value, timezone)} ${formatWeekday(value, timezone)}`;
}

Page({
  data: { classes: [], classOptions: [], classIndex: 0, targetOptions: ['班级课程', '单个学生'], targetIndex: 0, targetType: 'CLASS', studentQuery: '', studentResults: [], selectedStudent: null, makeupForSessionId: '', makeupForLabel: '', makeupPending: false, makeupRetryBlocked: false, sessions: [], rules: [], timezone: 'Asia/Shanghai', date: '', time: '16:00', duration: 60, durationOptions: ['45 分钟', '60 分钟', '90 分钟', '120 分钟'], durationValues: [45, 60, 90, 120], durationIndex: 1, sourceOptions: ['临时课程', '补课'], sourceIndex: 0, source: 'EXTRA', weekdayOptions: DAY_NAMES, ruleTime: '16:00', ruleDuration: 60, ruleDurationOptions: ['45 分钟', '60 分钟', '90 分钟', '120 分钟'], ruleDurationValues: [45, 60, 90, 120], ruleDurationIndex: 1, ruleWeekdayIndex: 6, ruleValidFrom: '', ruleValidUntil: '', ruleIndefinite: true, editingRuleId: '', editingRuleNote: '', ruleRevisionPending: false, ruleRevisionRetryBlocked: false, loading: false, busy: false, error: '', notice: '' },
  onLoad(query) {
    if (!query.makeupForSessionId || !query.studentId) return;
    this.setData({ makeupForSessionId: query.makeupForSessionId, makeupForLabel: query.makeupForLabel || '原课堂',
      targetType: 'STUDENT', targetIndex: 1, selectedStudent: { id: query.studentId, name: query.studentName || '学生', login: query.studentLogin || '' },
      source: 'MAKEUP', sourceIndex: 1 });
    this.restorePendingMakeup();
  },
  onShow() {
    if (!requireAuthenticated(getApp(), wx, ['ADMIN', 'TECH'], '排课管理仅管理员和 TECH 可用')) return;
    this.load();
  },
  onPullDownRefresh() { return Promise.resolve().then(() => this.load()).finally(() => wx.stopPullDownRefresh()); },
  async load() {
    if (!requireAuthenticated(getApp(), wx, ['ADMIN', 'TECH'], '排课管理仅管理员和 TECH 可用')) return;
    this.setData({ loading: true, error: '' });
    try {
      const [classes, schedule, upcoming] = await Promise.all([
        getApp().request('/classes'),
        getApp().request('/admin/schedule-rules'),
        getApp().request('/admin/sessions/upcoming?days=14')
      ]);
      const timezone = schedule.timezone || 'Asia/Shanghai';
      const sessions = (upcoming.sessions || []).map((item) => ({
        ...item,
        dateLabel: formatDate(item.startsAt, timezone),
        timeLabel: formatTime(item.startsAt, timezone),
        statusLabel: SESSION_STATUS[item.status] || item.status,
        targetLabel: item.className || item.studentName || '未命名课程',
        sourceLabel: item.source === 'SCHEDULE' ? '固定排课' : item.source === 'MAKEUP' ? '补课' : '临时课程'
      }));
      const rules = (schedule.rules || []).map((item) => ({ ...item, dayLabel: DAY_NAMES[item.weekday] || '', targetLabel: item.className || item.studentName || '未命名课程', periodLabel: item.validUntil ? `${item.validFrom} 至 ${item.validUntil}` : `${item.validFrom} 起` }));
      const items = classes.items || [];
      const today = dateInZone(timezone);
      this.setData({ classes: items, classOptions: items.map((item) => item.name), timezone, sessions, rules, date: this.data.date || today, ruleValidFrom: this.data.ruleValidFrom || today });
      this.restorePendingRuleRevision();
    } catch (error) { this.setData({ error: error.message || '排课数据加载失败' }); }
    finally { this.setData({ loading: false }); }
  },
  onDateChange(e) { this.setData({ date: e.detail.value }); },
  onTimeChange(e) { this.setData({ time: e.detail.value }); },
  onClassChange(e) { if (!this.data.busy) this.setData({ classIndex: Number(e.detail.value) }); },
  onTargetChange(e) {
    if (this.data.busy || this.data.makeupForSessionId) return;
    const targetIndex = Number(e.detail.value) || 0;
    this.setData({ targetIndex, targetType: targetIndex ? 'STUDENT' : 'CLASS', selectedStudent: null, studentResults: [], studentQuery: '' });
  },
  onStudentQueryInput(e) { if (!this.data.busy) this.setData({ studentQuery: e.detail.value, studentResults: [], selectedStudent: null }); },
  async searchStudents() {
    if (this.data.busy || this.data.loading) return;
    const query = this.data.studentQuery.trim();
    if (!query) return this.setData({ error: '输入学生姓名、账号或拼音首字母后再搜索' });
    this.setData({ loading: true, error: '' });
    try {
      const result = await getApp().request(`/students?q=${encodeURIComponent(query)}`);
      this.setData({ studentResults: result.items || [] });
    } catch (error) { this.setData({ error: error.message || '学生搜索失败' }); }
    finally { this.setData({ loading: false }); }
  },
  selectStudent(e) {
    if (this.data.busy) return;
    const student = this.data.studentResults.find((item) => item.id === e.currentTarget.dataset.id);
    if (!student) return;
    this.setData({ selectedStudent: student, studentResults: [] });
  },
  onDurationChange(e) { this.setData({ durationIndex: Number(e.detail.value), duration: this.data.durationValues[Number(e.detail.value)] || 60 }); },
  onSourceChange(e) { if (this.data.makeupForSessionId) return; const sourceIndex = Number(e.detail.value) || 0; this.setData({ sourceIndex, source: sourceIndex === 1 ? 'MAKEUP' : 'EXTRA' }); },
  onRuleTimeChange(e) { this.setData({ ruleTime: e.detail.value }); },
  onRuleDurationChange(e) { const ruleDurationIndex = Number(e.detail.value); this.setData({ ruleDurationIndex, ruleDuration: this.data.ruleDurationValues[ruleDurationIndex] || 60 }); },
  onWeekdayChange(e) { this.setData({ ruleWeekdayIndex: Number(e.detail.value) }); },
  onValidFromChange(e) { this.setData({ ruleValidFrom: e.detail.value }); },
  onValidUntilChange(e) { this.setData({ ruleValidUntil: e.detail.value }); },
  onIndefiniteChange(e) { this.setData({ ruleIndefinite: e.detail.value }); },
  makeupStorageKey() {
    const actorId = getApp().globalData.user?.id;
    return actorId && this.data.makeupForSessionId ? `ty_miniprogram_pending_makeup:${actorId}:${this.data.makeupForSessionId}` : '';
  },
  restorePendingMakeup() {
    const key = this.makeupStorageKey(), pending = key && wx.getStorageSync(key);
    if (!pending?.key || !pending.body) return;
    const blocked = !!pending.retryBlocked || Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000;
    this.setData({ makeupPending: true, makeupRetryBlocked: blocked, date: pending.body.localDate,
      time: pending.body.startsLocal, duration: pending.body.durationMinutes,
      durationIndex: Math.max(0, this.data.durationValues.indexOf(pending.body.durationMinutes)),
      error: blocked ? '补课创建结果待核对，已停止自动重试。请先刷新学生档案确认补课是否已安排。' : '发现一笔补课创建结果待确认；安全重试会使用原请求和幂等键。' });
  },
  async createSession() {
    const selectedClass = this.data.classes[this.data.classIndex];
    const target = this.data.targetType === 'STUDENT'
      ? (this.data.selectedStudent ? { studentId: this.data.selectedStudent.id } : null)
      : (selectedClass ? { classId: selectedClass.id } : null);
    if (!target) return this.setData({ error: this.data.targetType === 'STUDENT' ? '请先搜索并选择一位学生' : '请先创建并选择一个班级' });
    if (!this.data.date || !this.data.time) return this.setData({ error: '请选择课程日期和时间' });
    const timezone = this.data.timezone, localDate = this.data.date, startsLocal = this.data.time, durationMinutes = this.data.duration;
    const targetName = this.data.targetType === 'STUDENT' ? this.data.selectedStudent.name : selectedClass.name;
    if (localDate < dateInZone(timezone)) return this.setData({ error: '课程日期不能早于门店当天' });
    if (this.data.makeupRetryBlocked) return this.setData({ error: '请求已超过安全重试时限。请返回学生档案刷新并核对补课状态。' });
    this.setData({ busy: true, error: '', notice: '' });
    try {
      const source = this.data.source;
      let key = '', body = { ...target, localDate, startsLocal, durationMinutes, source,
        ...(this.data.makeupForSessionId ? { makeupForSessionId: this.data.makeupForSessionId } : {}) };
      const storageKey = this.makeupStorageKey();
      let pending = storageKey ? wx.getStorageSync(storageKey) : null;
      if (pending?.body) { key = pending.key; body = pending.body; }
      else if (storageKey) {
        key = `mini-makeup-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        pending = { key, body, createdAt: Date.now() };
        try { wx.setStorageSync(storageKey, pending); }
        catch (_) { this.setData({ busy: false, error: '无法安全保存补课请求，请检查设备存储空间后重试。' }); return; }
      }
      this.setData({ makeupPending: !!storageKey });
      await getApp().request('/admin/sessions', { method: 'POST', data: body, ...(key ? { headers: { 'idempotency-key': key } } : {}) });
      if (storageKey) wx.removeStorageSync(storageKey);
      this.setData({ makeupPending: false, makeupRetryBlocked: false, notice: `已为「${targetName}」创建${source === 'MAKEUP' ? '补课，并关联原请假/缺课记录' : '临时课程'}。` });
      await this.load();
    } catch (error) {
      if (this.data.makeupForSessionId) {
        const storageKey = this.makeupStorageKey(), pending = storageKey && wx.getStorageSync(storageKey);
        const uncertain = !error.statusCode || error.statusCode >= 500 || error.code === 'IDEMPOTENCY_IN_PROGRESS';
        const blocked = ['IDEMPOTENCY_UNKNOWN', 'IDEMPOTENCY_LEGACY'].includes(error.code) || (pending && Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000);
        if (uncertain || blocked) {
          if (pending) wx.setStorageSync(storageKey, { ...pending, retryBlocked: blocked });
          this.setData({ makeupPending: true, makeupRetryBlocked: blocked });
        } else {
          wx.removeStorageSync(storageKey);
          this.setData({ makeupPending: false, makeupRetryBlocked: false });
        }
      }
      this.setData({ error: error.message || '创建课程失败；请核对时间冲突' });
    }
    finally { this.setData({ busy: false }); }
  },
  async createRule() {
    if (!this.data.ruleValidFrom || (!this.data.ruleIndefinite && !this.data.ruleValidUntil)) return this.setData({ error: '请填写固定排课的开始和结束日期' });
    const timezone = this.data.timezone, today = dateInZone(timezone);
    const validFrom = this.data.ruleValidFrom, validUntil = this.data.ruleIndefinite ? null : this.data.ruleValidUntil;
    const startsLocal = this.data.ruleTime, durationMinutes = this.data.ruleDuration, weekday = this.data.ruleWeekdayIndex;
    if (validUntil && validUntil < validFrom) return this.setData({ error: '结束日期不能早于开始日期' });
    const fields = { weekday, startsLocal, durationMinutes, validFrom, validUntil };
    if (this.data.editingRuleId) {
      wx.showModal({ title: '调整固定课表？', content: '已发生的课堂会保留；新规则生效日及之后、尚未开始的旧课堂会取消，再按新规则生成。', confirmText: '确认调整', success: async ({ confirm }) => {
        if (confirm) await this.saveRuleRevision(fields, today);
      } });
      return;
    }
    const selectedClass = this.data.classes[this.data.classIndex];
    const target = this.data.targetType === 'STUDENT'
      ? (this.data.selectedStudent ? { studentId: this.data.selectedStudent.id } : null)
      : (selectedClass ? { classId: selectedClass.id } : null);
    if (!target) return this.setData({ error: this.data.targetType === 'STUDENT' ? '请先搜索并选择一位学生' : '请先选择班级' });
    const targetName = this.data.targetType === 'STUDENT' ? this.data.selectedStudent.name : selectedClass.name;
    this.setData({ busy: true, error: '', notice: '' });
    try {
      const created = await getApp().request('/admin/schedule-rules', { method: 'POST', data: { ...target, ...fields } });
      let generatedNotice = '';
      const from = validFrom > today ? validFrom : today;
      const through = addDays(today, 13);
      const boundedThrough = !validUntil || validUntil > through ? through : validUntil;
      if (from <= boundedThrough) {
        try {
          const result = await getApp().request('/admin/schedule-rules/' + encodeURIComponent(created.id) + '/generate', { method: 'POST', data: { from, through: boundedThrough } });
          generatedNotice = '，并生成未来 14 天内 ' + result.created + ' 节课堂';
        } catch (error) { generatedNotice = '。课表已保存，但未来课程生成失败：' + (error.message || '请稍后从规则中补生成'); }
      }
      this.setData({ notice: '已为「' + targetName + '」保存每周固定课表' + generatedNotice + '。' });
      await this.load();
    } catch (error) { this.setData({ error: error.message || '创建固定课表失败' }); }
    finally { this.setData({ busy: false }); }
  },
  ruleRevisionStorageKey(ruleId) {
    const actorId = getApp().globalData.user?.id;
    return actorId && ruleId ? `ty_miniprogram_pending_schedule_revision:${actorId}:${ruleId}` : '';
  },
  restorePendingRuleRevision() {
    const pendingRule = this.data.rules.find((item) => {
      const key = this.ruleRevisionStorageKey(item.id);
      return key && wx.getStorageSync(key)?.key;
    });
    if (!pendingRule) return;
    this.startEditRule({ currentTarget: { dataset: { id: pendingRule.id } } });
    this.setData({ error: '发现一笔固定课表调整结果待确认。重试将使用原请求内容和幂等键。' });
  },
  startEditRule(e) {
    if (this.data.busy) return;
    const rule = this.data.rules.find((item) => item.id === e.currentTarget.dataset.id);
    const storageKey = rule && this.ruleRevisionStorageKey(rule.id);
    const pending = storageKey ? wx.getStorageSync(storageKey) : null;
    if (!rule || (rule.status !== 'ACTIVE' && !pending)) return;
    const revision = pending?.body || rule;
    const today = dateInZone(this.data.timezone);
    const ruleValidFrom = revision.validFrom < today && !pending ? today : revision.validFrom;
    const ruleDurationValues = this.data.durationValues.includes(Number(revision.durationMinutes)) ? this.data.durationValues : [...this.data.durationValues, Number(revision.durationMinutes)];
    const ruleDurationOptions = ruleDurationValues.map((minutes) => `${minutes} 分钟`);
    if (rule.classId) {
      const classIndex = this.data.classes.findIndex((item) => item.id === rule.classId);
      if (classIndex < 0) return this.setData({ error: '原课表班级已不可用，无法调整' });
      this.setData({ targetType: 'CLASS', targetIndex: 0, classIndex, selectedStudent: null });
    } else {
      this.setData({ targetType: 'STUDENT', targetIndex: 1, selectedStudent: { id: rule.studentId, name: rule.studentName } });
    }
    const ruleDurationIndex = ruleDurationValues.indexOf(Number(revision.durationMinutes));
    this.setData({ editingRuleId: rule.id, ruleWeekdayIndex: revision.weekday, ruleTime: revision.startsLocal,
      ruleDurationValues, ruleDurationOptions, ruleDurationIndex, ruleDuration: Number(revision.durationMinutes),
      ruleValidFrom, ruleValidUntil: revision.validUntil || '', ruleIndefinite: !revision.validUntil, editingRuleNote: revision.note || '',
      ruleRevisionPending: !!pending, ruleRevisionRetryBlocked: !!pending?.retryBlocked, error: '', notice: '' });
  },
  cancelEditRule() {
    if (this.data.busy || this.data.ruleRevisionPending) return;
    this.setData({ editingRuleId: '', editingRuleNote: '', ruleRevisionPending: false, ruleRevisionRetryBlocked: false, error: '', notice: '' });
  },
  async saveRuleRevision(fields, today) {
    const previous = this.data.rules.find((item) => item.id === this.data.editingRuleId);
    if (!previous) return this.setData({ error: '原固定课表已不存在，请刷新后重试' });
    const storageKey = this.ruleRevisionStorageKey(previous.id);
    if (!storageKey) return this.setData({ error: '账号信息尚未加载，无法安全保存课表调整请求。' });
    let pending = wx.getStorageSync(storageKey);
    if (pending?.retryBlocked || (pending && Date.now() - pending.createdAt >= 23 * 60 * 60 * 1000)) {
      if (pending) wx.setStorageSync(storageKey, { ...pending, retryBlocked: true });
      this.setData({ ruleRevisionPending: true, ruleRevisionRetryBlocked: true,
        error: '课表调整请求已超过安全重试时限。请先刷新并核对当前固定课表，系统不会自动重复提交。' });
      return;
    }
    if (pending?.body) fields = pending.body;
    else {
      pending = { key: `mini-schedule-revision-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        createdAt: Date.now(), ruleId: previous.id, body: { ...fields, note: this.data.editingRuleNote || null } };
      try { wx.setStorageSync(storageKey, pending); }
      catch (_) { return this.setData({ error: '无法保存课表调整请求状态，请检查设备存储空间后重试' }); }
      this.setData({ ruleRevisionPending: true });
    }
    if (this.data.ruleRevisionRetryBlocked) return;
    this.setData({ busy: true, error: '', notice: '' });
    try {
      const result = await getApp().request(`/admin/schedule-rules/${encodeURIComponent(previous.id)}/replace`, {
        method: 'POST', headers: { 'idempotency-key': pending.key }, data: pending.body
      });
      wx.removeStorageSync(storageKey);
      this.setData({ ruleRevisionPending: false, ruleRevisionRetryBlocked: false });
      let generatedNotice = '';
      const from = fields.validFrom > today ? fields.validFrom : today;
      const through = addDays(today, 13);
      const boundedThrough = !fields.validUntil || fields.validUntil > through ? through : fields.validUntil;
      if (from <= boundedThrough) {
        try {
          const generated = await getApp().request(`/admin/schedule-rules/${encodeURIComponent(result.id)}/generate`, { method: 'POST', data: { from, through: boundedThrough } });
          generatedNotice = ` 已生成未来 14 天内 ${generated.created} 节课堂。`;
        } catch (error) { generatedNotice = ` 新规则已保存，但课堂生成失败：${error.message || '请稍后手动生成'}`; }
      }
      this.setData({ editingRuleId: '', editingRuleNote: '', ruleRevisionPending: false, ruleRevisionRetryBlocked: false,
        notice: `固定课表已调整，取消 ${result.cancelledSessions || 0} 节被新规则覆盖的未开始课程。${generatedNotice}` });
      await this.load();
    } catch (error) {
      const uncertain = !error.statusCode || error.statusCode >= 500 || error.code === 'IDEMPOTENCY_IN_PROGRESS';
      const blocked = ['IDEMPOTENCY_UNKNOWN', 'IDEMPOTENCY_LEGACY'].includes(error.code);
      if (uncertain || blocked) {
        wx.setStorageSync(storageKey, { ...pending, retryBlocked: blocked });
        this.setData({ ruleRevisionPending: true, ruleRevisionRetryBlocked: blocked,
          error: error.message || '课表调整结果暂时无法确认，请保持内容不变后使用原请求重试。' });
      } else {
        wx.removeStorageSync(storageKey);
        this.setData({ ruleRevisionPending: false, ruleRevisionRetryBlocked: false,
          error: error.message || '课表调整失败，请刷新固定课表后重试' });
      }
    }
    finally { this.setData({ busy: false }); }
  },
  generateRule(e) {
    const rule = this.data.rules.find((item) => item.id === e.currentTarget.dataset.id);
    if (!rule || rule.status !== 'ACTIVE' || this.data.busy) return;
    const today = dateInZone(this.data.timezone);
    const from = rule.validFrom > today ? rule.validFrom : today;
    const future = addDays(today, 13);
    const through = rule.validUntil && rule.validUntil < future ? rule.validUntil : future;
    if (from > through) return this.setData({ notice: '这条课表还未生效，当前没有可生成的日期。' });
    this.setData({ busy: true, error: '', notice: '' });
    getApp().request('/admin/schedule-rules/' + encodeURIComponent(rule.id) + '/generate', { method: 'POST', data: { from, through } })
      .then(async (result) => { this.setData({ notice: '已生成 ' + result.created + ' 节课堂；' + result.skipped + ' 节已存在或没有可排学生。' }); await this.load(); })
      .catch((error) => this.setData({ error: error.message || '生成课堂失败' }))
      .finally(() => this.setData({ busy: false }));
  },
  stopRule(e) {
    const rule = this.data.rules.find((item) => item.id === e.currentTarget.dataset.id);
    if (!rule || rule.status === 'ENDED') return;
    wx.showModal({ title: '结束固定课表？', content: '结束「' + rule.targetLabel + '」的每周固定排课，并取消未开始的关联课程？', confirmText: '结束课表', success: async ({ confirm }) => {
      if (!confirm) return;
      this.setData({ busy: true, error: '', notice: '' });
      try { await getApp().request('/admin/schedule-rules/' + encodeURIComponent(rule.id) + '/stop', { method: 'POST' }); this.setData({ notice: '固定课表已结束，相关未开始课程已按系统规则处理。' }); await this.load(); }
      catch (error) { this.setData({ error: error.message || '结束固定课表失败' }); }
      finally { this.setData({ busy: false }); }
    } });
  },
  cancelSession(e) {
    const item = this.data.sessions.find((session) => session.id === e.currentTarget.dataset.id);
    if (!item || item.status !== 'SCHEDULED') return;
    wx.showModal({ title: '取消这节课？', content: `将取消 ${item.dateLabel} ${item.timeLabel} 的「${item.targetLabel}」课程。`, confirmText: '确认取消', success: async ({ confirm }) => {
      if (!confirm) return;
      this.setData({ busy: true, error: '', notice: '' });
      try { await getApp().request(`/admin/sessions/${encodeURIComponent(item.id)}/cancel`, { method: 'POST' }); this.setData({ notice: '课程已取消。' }); await this.load(); }
      catch (error) { this.setData({ error: error.message || '取消失败，请刷新后重试' }); }
      finally { this.setData({ busy: false }); }
    } });
  }
});
