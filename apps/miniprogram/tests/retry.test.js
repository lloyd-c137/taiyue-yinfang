const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const pageAuth = require('../lib/auth');
const mockPageAuth = { requireAuthenticated: (app, wx, roles, message) => app?.globalData?.authStatus === undefined && app?.globalData?.user
  ? true : pageAuth.requireAuthenticated(app, wx, roles, message) };

function setupPage(file, app, storage) {
  let modalWork = Promise.resolve();
  const wx = {
    getStorageSync: (key) => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
    removeStorageSync: (key) => storage.delete(key),
    showToast() {},
    switchTab(options) { wx.lastTab = options.url; },
    navigateTo(options) { wx.lastPage = options.url; },
    setClipboardData(options) { wx.clipboard = options.data; options.success?.(); },
    showModal(options) { if (options.success) modalWork = options.success({ confirm: true }); },
    stopPullDownRefresh() { wx.pullRefreshStopped = (wx.pullRefreshStopped || 0) + 1; },
  };
  let definition;
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
    Page: (page) => { definition = page; },
    wx,
    getApp: () => app,
    require: (moduleName) => moduleName === '../../lib/auth' ? mockPageAuth
      : moduleName === '../../lib/datetime' ? require('../lib/datetime')
        : ({ COLORS: [], SEAL_STYLES: [], buildDesign: () => ({}) }),
    Date,
    Math,
    Intl,
    console,
  });
  const page = () => {
    const instance = { data: structuredClone(definition.data), setData(value) { Object.assign(this.data, value); } };
    for (const [key, value] of Object.entries(definition)) if (typeof value === 'function') instance[key] = value;
    return instance;
  };
  return { page, wx, waitForModal: () => modalWork };
}

function setupMiniApp(currentPages = [{ route: 'pages/home/index' }]) {
  const storage = new Map(), requests = [];
  let appDefinition;
  const wx = {
    getStorageSync: (key) => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
    removeStorageSync: (key) => storage.delete(key),
    request(options) { requests.push(options); wx.respond?.(options); },
    downloadFile(options) { wx.downloadOptions = options; options.success?.(wx.downloadResponse || { statusCode: 200, tempFilePath: '/tmp/cover.png' }); },
    showTabBarItem(options) { wx.visibleTab = options.index; },
    hideTabBarItem(options) { wx.hiddenTab = options.index; },
    reLaunch(options) { wx.lastLaunch = options.url; },
  };
  const source = fs.readFileSync('apps/miniprogram/app.js', 'utf8').replace("const API_BASE = '';", "const API_BASE = 'https://isolated.example';");
  vm.runInNewContext(source, { App: (app) => { appDefinition = app; }, wx, getCurrentPages: () => currentPages, Date, Math, Promise, Error });
  return { app: { ...appDefinition, globalData: { ...appDefinition.globalData } }, wx, requests, storage };
}

test('downloaded image request clears an expired mini-program session', async () => {
  const { app, wx, storage } = setupMiniApp();
  app.globalData.token = 'expired-token';
  storage.set('ty_miniprogram_session', { accessToken: 'expired-token', role: 'TEACHER' });
  wx.downloadResponse = { statusCode: 401, tempFilePath: '' };

  await assert.rejects(app.download('/files/covers/model.png'), /登录状态已失效/);

  assert.equal(storage.has('ty_miniprogram_session'), false);
  assert.equal(app.globalData.token, '');
  assert.equal(wx.lastLaunch, '/pages/login/index');
  assert.equal(wx.downloadOptions.header.authorization, 'Bearer expired-token');
});

test('native tab navigation exposes the classroom only to teachers', () => {
  const { app, wx } = setupMiniApp();
  app.setSession({ accessToken: 'teacher-token', role: 'TEACHER', displayName: '测试老师' });
  assert.equal(wx.visibleTab, 1);

  app.setSession({ accessToken: 'admin-token', role: 'ADMIN', displayName: '测试管理员' });
  assert.equal(wx.hiddenTab, 1);

  app.setSession({ accessToken: 'tech-token', role: 'TECH', displayName: '测试技术员' });
  assert.equal(wx.hiddenTab, 1);
});

test('session restore corrects tab visibility from the server role', async () => {
  const { app, wx, storage } = setupMiniApp();
  storage.set('ty_miniprogram_session', { accessToken: 'valid-token', role: 'ADMIN' });
  app.request = async () => ({ user: { id: 'teacher-1', role: 'TEACHER', displayName: '老师' } });

  app.onLaunch();
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(wx.hiddenTab, 1);
  assert.equal(wx.visibleTab, 1);
  assert.equal(app.globalData.user.role, 'TEACHER');
});

test('transient startup verification failure keeps cached role unauthenticated', async () => {
  const { app, storage } = setupMiniApp();
  storage.set('ty_miniprogram_session', { accessToken: 'cached-token', role: 'ADMIN', displayName: '旧管理员' });
  app.request = async () => { throw new Error('网络连接失败'); };

  await app.restoreSession();

  assert.equal(app.globalData.authStatus, 'unavailable');
  assert.equal(app.globalData.user, null);
  assert.equal(app.globalData.token, 'cached-token');
  assert.equal(storage.get('ty_miniprogram_session').role, 'ADMIN');
});

test('session restore resumes a directly opened protected page after server confirmation', async () => {
  let resumed = 0;
  const currentPage = { route: 'pages/tech-devices/index', onShow() { resumed += 1; } };
  const { app, storage } = setupMiniApp([currentPage]);
  storage.set('ty_miniprogram_session', { accessToken: 'cached-token', role: 'TECH' });
  app.request = async () => ({ user: { id: 'tech-1', role: 'TECH', displayName: '技术员' } });

  await app.restoreSession();

  assert.equal(resumed, 1);
  assert.equal(app.globalData.authStatus, 'authenticated');
});

test('home does not render a role workbench before server identity verification', () => {
  const storage = new Map([['ty_miniprogram_session', { accessToken: 'cached-token', role: 'ADMIN' }]]);
  const app = { globalData: { token: 'cached-token', user: null, authStatus: 'checking' } };
  const { page } = setupPage('apps/miniprogram/pages/home/index.js', app, storage);
  const instance = page();

  instance.syncUser();

  assert.equal(instance.data.user, null);
  assert.equal(instance.data.ready, false);
  assert.equal(instance.data.authChecking, true);
  assert.equal(instance.data.authError, '');
});

test('home exposes a retry action when startup identity verification is unavailable', async () => {
  const storage = new Map([['ty_miniprogram_session', { accessToken: 'cached-token', role: 'TEACHER' }]]);
  const app = { globalData: { token: 'cached-token', user: null, authStatus: 'unavailable' }, async restoreSession() {
    this.globalData.authStatus = 'checking';
  } };
  const { page } = setupPage('apps/miniprogram/pages/home/index.js', app, storage);
  const instance = page();

  instance.syncUser();
  assert.equal(instance.data.ready, false);
  assert.match(instance.data.authError, /核验登录状态/);
  await instance.retrySessionCheck();
  assert.equal(app.globalData.authStatus, 'checking');
  assert.equal(instance.data.authChecking, true);
  assert.equal(instance.data.authError, '');
});

test('page role gate waits for server identity and ignores a conflicting cached role', () => {
  const storage = new Map([['ty_miniprogram_session', { accessToken: 'cached-token', role: 'TECH' }]]);
  const wx = { getStorageSync: (key) => storage.get(key), reLaunch() { wx.redirected = true; }, switchTab() { wx.switched = true; }, showToast() {} };
  const app = { globalData: { authStatus: 'checking', user: null } };
  assert.equal(pageAuth.requireAuthenticated(app, wx, ['TECH']), false);
  assert.equal(wx.redirected, undefined);
  assert.equal(wx.switched, undefined);

  app.globalData.authStatus = 'authenticated';
  app.globalData.user = { id: 'admin-1', role: 'ADMIN' };
  assert.equal(pageAuth.requireAuthenticated(app, wx, ['TECH']), false);
  assert.equal(wx.switched, true);
  assert.equal(pageAuth.requireAuthenticated(app, wx, ['ADMIN']), true);
});

test('cached elevated role cannot load any protected mini-program page before server verification', () => {
  const protectedPages = [
    'account', 'classroom', 'delivery', 'management', 'points', 'schedule', 'shop',
    'student-profile', 'teacher-profile', 'tech-devices'
  ];
  for (const name of protectedPages) {
    const requests = [];
    const storage = new Map([['ty_miniprogram_session', { accessToken: 'cached-token', role: 'TECH' }]]);
    const app = { globalData: { token: 'cached-token', user: null, authStatus: 'checking' }, async request(path) { requests.push(path); return {}; } };
    const { page, wx } = setupPage(`apps/miniprogram/pages/${name}/index.js`, app, storage);
    page().onShow();
    assert.deepEqual(requests, [], `${name} must wait for /auth/me`);
    assert.equal(wx.lastTab, undefined, `${name} must not route using the cached role`);
  }
});

test('late startup session verification cannot overwrite a newer login', async () => {
  const { app, storage } = setupMiniApp();
  storage.set('ty_miniprogram_session', { accessToken: 'old-token', role: 'ADMIN' });
  let resolveVerification;
  app.request = () => new Promise((resolve) => { resolveVerification = resolve; });

  app.onLaunch();
  app.setSession({ accessToken: 'new-token', role: 'TEACHER', displayName: '新老师' });
  app.globalData.user = { id: 'new-user', role: 'TEACHER' };
  resolveVerification({ user: { id: 'old-admin', role: 'ADMIN' } });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(app.globalData.token, 'new-token');
  assert.equal(app.globalData.user.id, 'new-user');
});

test('late unauthorized response cannot clear a newer login session', async () => {
  const { app, requests } = setupMiniApp();
  app.globalData.token = 'old-token';
  app.globalData.user = { id: 'old-user', role: 'TEACHER' };
  const pending = app.request('/students').catch((error) => error);
  app.setSession({ accessToken: 'new-token', role: 'ADMIN', displayName: '新管理员' });
  app.globalData.user = { id: 'new-user', role: 'ADMIN' };
  requests[0].success({ statusCode: 401, data: { message: 'expired' } });
  await pending;

  assert.equal(app.globalData.token, 'new-token');
  assert.equal(app.globalData.user.id, 'new-user');
});

function mockApp(failCount = 1) {
  const calls = [];
  const app = {
    globalData: { user: { id: 'teacher-test' } },
    async request(path, options = {}) {
      calls.push({ path, options: structuredClone(options) });
      if (options.method === 'POST' && path === '/points/grants' && failCount > 0) {
        failCount -= 1;
        throw new Error('network lost after submission');
      }
      if (path === '/points/quota') return { granted: 20, limit: 200, singleGrantMax: 50 };
      if (path.startsWith('/students/')) return { ledger: [] };
      if (path === '/wallet?studentId=student-1') return { available: 20, items: [] };
      if (path === '/tasks') return { id: 'task-test' };
      return { batchId: 'batch-test', results: [{ studentId: 'student-1' }, { studentId: 'student-2' }] };
    },
  };
  return { app, calls, failNext() { failCount += 1; } };
}

test('single point grant survives restart and retries with the identical body and key', async () => {
  const storage = new Map(), mock = mockApp();
  const { page } = setupPage('apps/miniprogram/pages/points/index.js', mock.app, storage);
  const first = page();
  first.data.selectedStudent = { id: 'student-1', name: '测试学生' };
  first.data.quota = { granted: 0, limit: 200, singleGrantMax: 50 };
  first.data.wallet = { available: 20, items: [] };
  first.data.reasonOptions = [{ label: '课堂表现好', defaultAmount: 10 }];
  await first.grant();

  const saved = storage.get('ty_miniprogram_pending_points:teacher-test:single');
  assert.ok(saved?.attempted);
  assert.equal(Object.hasOwn(saved, 'studentName'), false);
  const reopened = page();
  reopened.data.students = [{ id: 'student-1', name: '测试学生' }];
  reopened.restorePendingGrant();
  await reopened.grant();

  const posts = mock.calls.filter((call) => call.path === '/points/grants' && call.options.method === 'POST');
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[1].options.data, posts[0].options.data);
  assert.equal(posts[1].options.headers['idempotency-key'], posts[0].options.headers['idempotency-key']);
  assert.equal(storage.has('ty_miniprogram_pending_points:teacher-test:single'), false);
});

test('classroom batch grant survives restart and retries with the identical body and key', async () => {
  const storage = new Map(), mock = mockApp();
  const { page } = setupPage('apps/miniprogram/pages/classroom/index.js', mock.app, storage);
  const first = page();
  first.data.selectedId = 'lesson-1';
  first.data.roster = [
    { studentId: 'student-1', studentName: '学生一', status: 'PRESENT', selectedForGrant: true },
    { studentId: 'student-2', studentName: '学生二', status: 'MAKEUP', selectedForGrant: true },
  ];
  first.data.grantIds = ['student-1', 'student-2'];
  first.data.grantAmount = '10';
  first.data.grantReason = '课堂表现好';
  first.data.quota = { granted: 0, limit: 200, singleGrantMax: 50 };
  await first.grantPoints();

  const saved = storage.get('ty_miniprogram_pending_points:teacher-test:class');
  assert.ok(saved?.attempted);
  assert.equal(Object.hasOwn(saved, 'studentNames'), false);
  const reopened = page();
  reopened.restorePendingClassGrant();
  await reopened.continuePendingClassGrant();

  const posts = mock.calls.filter((call) => call.path === '/points/grants' && call.options.method === 'POST');
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[1].options.data, posts[0].options.data);
  assert.equal(posts[1].options.headers['idempotency-key'], posts[0].options.headers['idempotency-key']);
  assert.equal(storage.has('ty_miniprogram_pending_points:teacher-test:class'), false);
});

test('shop ignores stale catalog responses after switching students', async () => {
  const deferred = () => {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
  };
  const requests = new Map();
  const app = { globalData: { user: { id: 'teacher-test' } }, request(path) {
    const pending = deferred();
    requests.set(path, pending);
    return pending.promise;
  }, async download() { throw new Error('not used'); } };
  const { page } = setupPage('apps/miniprogram/pages/shop/index.js', app, new Map());
  const instance = page();
  instance.data.wishlistEnabled = true;
  instance.data.selectedStudent = { id: 'student-a' };

  const oldLoad = instance.loadCatalog('student-a');
  instance.data.selectedStudent = { id: 'student-b' };
  const currentLoad = instance.loadCatalog('student-b');
  requests.get('/models?forStudent=student-b').resolve({ items: [{ id: 'model-b', title: 'B' }] });
  requests.get('/wishlist?studentId=student-b').resolve({ items: [{ modelId: 'model-b' }] });
  await currentLoad;
  requests.get('/models?forStudent=student-a').resolve({ items: [{ id: 'model-a', title: 'A' }] });
  requests.get('/wishlist?studentId=student-a').resolve({ items: [{ modelId: 'model-a' }] });
  await oldLoad;

  assert.equal(instance.data.models[0].id, 'model-b');
  assert.deepEqual(instance.data.favoriteIds, ['model-b']);
});

test('shop ignores an older student search response after a newer class search', async () => {
  const deferred = () => {
    let resolve, reject;
    const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
    return { promise, resolve, reject };
  };
  const requests = new Map();
  const app = { globalData: { user: { id: 'teacher-test' } }, request(path) {
    const pending = deferred();
    requests.set(path, pending);
    return pending.promise;
  } };
  const { page } = setupPage('apps/miniprogram/pages/shop/index.js', app, new Map());
  const instance = page();
  instance.loadCatalog = async () => {};

  const oldSearch = instance.loadStudents('class-a');
  const currentSearch = instance.loadStudents('class-b');
  requests.get('/students?classId=class-b').resolve({ items: [{ id: 'student-b', name: '乙' }] });
  await currentSearch;
  requests.get('/students?classId=class-a').resolve({ items: [{ id: 'student-a', name: '甲' }] });
  await oldSearch;

  assert.deepEqual(instance.data.studentResults.map((student) => student.id), ['student-b']);
  assert.equal(instance.data.selectedStudent.id, 'student-b');
});

test('shop class change clears the prior student and ignores stale search errors', async () => {
  const deferred = () => {
    let resolve, reject;
    const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
    return { promise, resolve, reject };
  };
  const requests = new Map();
  const app = { globalData: { user: { id: 'teacher-test' } }, request(path) {
    const pending = deferred();
    requests.set(path, pending);
    return pending.promise;
  } };
  const { page } = setupPage('apps/miniprogram/pages/shop/index.js', app, new Map());
  const instance = page();
  instance.data.classes = [{ id: 'class-b', name: '乙班' }];
  instance.data.selectedStudent = { id: 'student-a', name: '甲' };
  instance.data.models = [{ id: 'model-a' }];
  instance.loadCatalog = async () => {};
  const oldSearch = instance.loadStudents('class-a');
  instance.onClassChange({ detail: { value: 1 } });
  assert.equal(instance.data.selectedStudent, null);
  assert.equal(instance.data.models.length, 0);

  requests.get('/students?classId=class-b').resolve({ items: [{ id: 'student-b', name: '乙' }] });
  await new Promise((resolve) => setImmediate(resolve));
  requests.get('/students?classId=class-a').reject(new Error('old class failed'));
  await oldSearch;

  assert.equal(instance.data.selectedStudent.id, 'student-b');
  assert.equal(instance.data.error, '');
});

test('shop keeps the quoted customization frozen until the quote returns', async () => {
  let resolveQuote;
  const quote = new Promise((resolve) => { resolveQuote = resolve; });
  const app = { globalData: { user: { id: 'teacher-test' } }, async request(path) {
    assert.equal(path, '/quotes');
    return quote;
  } };
  const { page, waitForModal } = setupPage('apps/miniprogram/pages/shop/index.js', app, new Map());
  const instance = page();
  instance.data.activeModel = { id: 'model-1', title: '测试作品' };
  instance.data.selectedStudent = { id: 'student-1', name: '测试学生' };
  instance.data.quantity = 2;
  instance.data.styles = [{ fontTag: '篆' }];
  instance.data.fonts = [{ styleTag: '篆', id: 'font-1' }];
  instance.submitOrder = async () => {};
  const quoting = instance.quoteOrder();

  instance.quantityUp();
  instance.onHandleColor({ currentTarget: { dataset: { id: 'blue' } } });
  instance.onWithSeal({ detail: { value: true } });
  instance.closeModel();
  assert.equal(instance.data.quantity, 2);
  assert.equal(instance.data.handleColor, 'red');
  assert.equal(instance.data.withSeal, false);
  assert.equal(instance.data.activeModel.id, 'model-1');

  resolveQuote({ enough: true, total: 20, available: 100 });
  await quoting;
  await waitForModal();
  assert.equal(instance.data.pendingOrder.quantity, 2);
  assert.equal(instance.data.pendingOrder.total, 20);
});

test('finishing a classroom saves attendance before closing and reconciles a lost close response', async () => {
  const storage = new Map([['ty_miniprogram_session', { accessToken: 'test', role: 'TEACHER' }]]), calls = [];
  let releaseAttendance;
  const attendancePending = new Promise((resolve) => { releaseAttendance = resolve; });
  const app = {
    globalData: { user: { id: 'teacher-test' } },
    async request(path, options = {}) {
      calls.push(path);
      if (path.endsWith('/attendance')) return attendancePending;
      if (path.endsWith('/close')) throw new Error('network lost after closing');
      if (path === '/teacher/sessions/today') return { sessions: [{ id: 'lesson-1', startsAt: '2026-01-01T10:00:00Z', status: 'COMPLETED', roster: [{ studentId: 'student-1', studentName: '测试学生', status: 'PRESENT' }] }] };
      throw new Error(`unexpected request: ${path}`);
    }
  };
  const { page, waitForModal } = setupPage('apps/miniprogram/pages/classroom/index.js', app, storage);
  const instance = page();
  instance.data.selectedId = 'lesson-1';
  instance.data.roster = [{ studentId: 'student-1', status: 'PRESENT' }];
  instance.finishSession();
  await Promise.resolve();
  instance.onSessionChange({ currentTarget: { dataset: { id: 'lesson-2' } } });
  assert.equal(instance.data.selectedId, 'lesson-1');
  releaseAttendance({ ok: true });
  await waitForModal();

  assert.deepEqual(calls.slice(0, 3), [
    '/teacher/sessions/lesson-1/attendance',
    '/teacher/sessions/lesson-1/close',
    '/teacher/sessions/today'
  ]);
  assert.equal(instance.data.sessions[0].status, 'COMPLETED');
  assert.equal(instance.data.message, '课堂已结束，课时结果已由系统记录');
  assert.equal(instance.data.error, '');
});

test('batch attendance only marks unconfirmed students and preserves explicit absences', async () => {
  const { page, waitForModal } = setupPage('apps/miniprogram/pages/classroom/index.js', mockApp().app, new Map());
  const instance = page();
  instance.data.canRecord = true;
  instance.data.roster = [
    { studentId: 'student-1', status: 'UNCONFIRMED' },
    { studentId: 'student-2', status: 'EXCUSED' },
    { studentId: 'student-3', status: 'ABSENT' },
  ];
  instance.markUnconfirmedPresent();
  await waitForModal();

  assert.deepEqual(instance.data.roster.map((row) => row.status), ['PRESENT', 'EXCUSED', 'ABSENT']);
  assert.equal(instance.data.unconfirmedCount, 0);
  assert.match(instance.data.message, /1 位未确认学生/);
});

test('teacher can record and revoke leave before a lesson without starting it', async () => {
  const storage = new Map([['ty_miniprogram_session', { accessToken: 'test', role: 'TEACHER' }]]), attendanceWrites = [];
  let status = 'UNCONFIRMED';
  const app = {
    globalData: { user: { id: 'teacher-test' } },
    async request(path, options = {}) {
      if (path === '/teacher/sessions/today') return { timezone: 'Asia/Singapore', sessions: [{
        id: 'lesson-future', startsAt: '2099-01-01T10:00:00Z', status: 'SCHEDULED',
        roster: [{ studentId: 'student-1', studentName: '测试学生', status }]
      }] };
      if (path.endsWith('/attendance')) {
        const records = options.data.records;
        assert.ok(records.every((record) => ['EXCUSED', 'UNCONFIRMED'].includes(record.status)));
        attendanceWrites.push(structuredClone(records));
        status = records[0].status;
        return { changed: records.length };
      }
      if (path.endsWith('/close')) throw new Error('a future lesson must not be closed');
      throw new Error(`unexpected request: ${path}`);
    }
  };
  const { page } = setupPage('apps/miniprogram/pages/classroom/index.js', app, storage);
  const instance = page();
  await instance.loadSessions();
  assert.equal(instance.data.sessions[0].startTimeLabel, '18:00');
  assert.equal(instance.data.canRecord, false);
  assert.equal(instance.data.canMarkLeave, true);

  instance.onStatusChange({ currentTarget: { dataset: { studentId: 'student-1', status: 'EXCUSED' } } });
  await instance.saveAttendance();
  assert.equal(instance.data.message, '请假记录已保存，课堂状态保持未开始');
  assert.equal(instance.data.sessions[0].status, 'SCHEDULED');

  instance.onStatusChange({ currentTarget: { dataset: { studentId: 'student-1', status: 'UNCONFIRMED' } } });
  await instance.saveAttendance();
  assert.deepEqual(attendanceWrites, [[{ studentId: 'student-1', status: 'EXCUSED' }], [{ studentId: 'student-1', status: 'UNCONFIRMED' }]]);
  assert.equal(status, 'UNCONFIRMED');
  assert.equal(instance.data.sessions[0].status, 'SCHEDULED');
});

test('login clears a newly issued token when session verification returns no user', async () => {
  let cleared = false;
  const app = {
    globalData: {},
    async request(path) { return path === '/auth/me' ? { user: null } : { accessToken: 'test', role: 'TEACHER', displayName: '测试老师' }; },
    setSession(session) { this.globalData.token = session.accessToken; },
    clearSession() { cleared = true; this.globalData.token = ''; }
  };
  const { page } = setupPage('apps/miniprogram/pages/login/index.js', app, new Map());
  const instance = page();
  instance.data.login = 'teacher-test';
  instance.data.password = 'temporary-password';
  await instance.submit();

  assert.equal(cleared, true);
  assert.equal(app.globalData.token, '');
  assert.match(instance.data.error, /重新登录/);
});

test('login retries session verification without creating a second session after a network error', async () => {
  let canVerify = false;
  let instance;
  const calls = [];
  const app = {
    globalData: { token: '', user: null, authStatus: 'anonymous' },
    async request(path) {
      calls.push(path);
      if (path === '/auth/miniprogram/login') return { accessToken: 'provisional-token', role: 'TEACHER', displayName: '测试老师' };
      if (!canVerify) throw new Error('network unavailable during session verification');
      return { user: { role: 'TEACHER', displayName: '测试老师' } };
    },
    setSession(session) { this.globalData.token = session.accessToken; this.globalData.user = null; this.globalData.authStatus = 'checking'; },
    clearSession() { this.globalData.token = ''; this.globalData.user = null; this.globalData.authStatus = 'anonymous'; },
    async restoreSession() {
      this.globalData.authStatus = 'checking';
      try {
        const result = await this.request('/auth/me');
        this.globalData.user = result.user;
        this.globalData.authStatus = 'authenticated';
        instance.onSessionReady();
      } catch (error) {
        this.globalData.authStatus = 'unavailable';
        instance.onSessionCheckFailed(error);
      }
    }
  };
  const { page, wx } = setupPage('apps/miniprogram/pages/login/index.js', app, new Map());
  instance = page();
  instance.data.login = 'teacher-test';
  instance.data.password = 'temporary-password';
  await instance.submit();
  instance.onShow();

  assert.equal(app.globalData.token, 'provisional-token');
  assert.equal(app.globalData.user, null);
  assert.equal(app.globalData.authStatus, 'unavailable');
  assert.equal(wx.lastTab, undefined);
  assert.match(instance.data.sessionCheckError, /network unavailable/);

  canVerify = true;
  await instance.retrySessionCheck();

  assert.equal(calls.filter((path) => path === '/auth/miniprogram/login').length, 1);
  assert.equal(calls.filter((path) => path === '/auth/me').length, 2);
  assert.equal(app.globalData.authStatus, 'authenticated');
  assert.equal(wx.lastTab, '/pages/home/index');
});

test('login page redirects on show after an earlier session restore completed', () => {
  const app = { globalData: { token: 'restored-token', user: { role: 'TEACHER' }, authStatus: 'authenticated' } };
  const { page, wx } = setupPage('apps/miniprogram/pages/login/index.js', app, new Map());
  const instance = page();
  instance.onLoad();
  instance.onShow();
  assert.equal(wx.lastTab, '/pages/home/index');
});

test('login page shows a busy session check instead of accepting another login while restore is pending', () => {
  const app = { globalData: { token: 'cached-token', user: null, authStatus: 'checking' } };
  const { page, wx } = setupPage('apps/miniprogram/pages/login/index.js', app, new Map());
  const instance = page();

  instance.onShow();

  assert.equal(instance.data.sessionCheckState, 'checking');
  assert.equal(instance.data.loading, true);
  assert.equal(wx.lastTab, undefined);
  instance.onSessionCheckFailed(new Error('network unavailable'));
  assert.equal(instance.data.sessionCheckState, 'unavailable');
  assert.equal(instance.data.loading, false);
  assert.match(instance.data.sessionCheckError, /network unavailable/);
});

test('logout warns about unresolved local requests without exposing their contents', async () => {
  const app = { globalData: { user: { id: 'teacher-1' } }, async request() { throw new Error('offline'); }, clearSession() { this.cleared = true; } };
  const { page, wx } = setupPage('apps/miniprogram/pages/account/index.js', app, new Map());
  wx.getStorageInfoSync = () => ({ keys: [
    'ty_miniprogram_pending_redemption:teacher-1',
    'ty_miniprogram_pending_issue:teacher-1:task-sensitive-id',
    'ty_miniprogram_pending_redemption:teacher-2',
    'ty_miniprogram_session'
  ] });
  wx.showModal = (options) => { wx.modal = options; };

  page().logout();

  assert.match(wx.modal.content, /2 项尚未确认的操作/);
  assert.match(wx.modal.content, /退出不会取消服务器操作/);
  assert.doesNotMatch(wx.modal.content, /task-sensitive-id|student-1/);
  await wx.modal.success({ confirm: false });
  assert.equal(app.cleared, undefined);
});

test('teacher home shows real same-day lessons, due attendance, and completed deliveries', async () => {
  const now = Date.now(), calls = [];
  const app = { globalData: { user: { id: 'teacher-1', role: 'TEACHER', displayName: '老师', modules: { points: true } } }, async request(path) {
    calls.push(path);
    if (path === '/teacher/sessions/today') return { timezone: 'Asia/Singapore', sessions: [
      { id: 'lesson-now', className: '练习班', startsAt: new Date(now - 5 * 60_000).toISOString(), status: 'IN_PROGRESS', roster: [
        { studentId: 's1', status: 'UNCONFIRMED' }, { studentId: 's2', status: 'PRESENT' }
      ] },
      { id: 'lesson-later', className: '提高班', startsAt: new Date(now + 60 * 60_000).toISOString(), status: 'SCHEDULED', roster: [{ studentId: 's3', status: 'UNCONFIRMED' }] }
    ] };
    if (path === '/tasks?status=COMPLETED&limit=20') return { timezone: 'Asia/Singapore', items: [
      { id: 'task-1', taskNo: 'TY-001', studentName: '小明', status: 'COMPLETED', handle: { title: '小鸟印章' } }
    ] };
    throw new Error(`unexpected request: ${path}`);
  } };
  const { page, wx } = setupPage('apps/miniprogram/pages/home/index.js', app, new Map());
  const instance = page();
  await instance.loadTeacherHome();

  assert.deepEqual(calls.sort(), ['/tasks?status=COMPLETED&limit=20', '/teacher/sessions/today'].sort());
  assert.equal(instance.data.nextTeacherLesson.id, 'lesson-now');
  assert.equal(instance.data.teacherUnconfirmedCount, 1);
  assert.equal(instance.data.teacherLessons[1].recordLabel, '尚未开始');
  assert.equal(instance.data.teacherPendingDeliveries[0].handle.title, '小鸟印章');
  instance.openTeacherSession({ currentTarget: { dataset: { id: 'lesson-later' } } });
  assert.equal(app.globalData.openLessonId, 'lesson-later');
  assert.equal(wx.lastTab, '/pages/classroom/index');
  instance.openTeacherDelivery({ currentTarget: { dataset: { id: 'task-1' } } });
  assert.equal(app.globalData.openTaskId, 'task-1');
  assert.equal(wx.lastTab, '/pages/delivery/index');
  assert.equal(calls.some((path) => path.startsWith('/admin/')), false);
});

test('home pull-to-refresh refreshes the role-specific workbench and always stops the native indicator', async () => {
  const app = { globalData: { user: { role: 'TEACHER' } } };
  const { page, wx } = setupPage('apps/miniprogram/pages/home/index.js', app, new Map());
  const instance = page();
  let refreshed = '';
  instance.loadTeacherHome = async () => { refreshed = 'teacher'; };
  instance.loadAdminToday = async () => { refreshed = 'admin'; };
  await instance.onPullDownRefresh();
  assert.equal(refreshed, 'teacher');
  assert.equal(wx.pullRefreshStopped, 1);

  app.globalData.user.role = 'TECH';
  await instance.onPullDownRefresh();
  assert.equal(refreshed, 'admin');
  assert.equal(wx.pullRefreshStopped, 2);
});

test('classroom opens the lesson selected from the teacher home', async () => {
  const storage = new Map([['ty_miniprogram_session', { accessToken: 'test', role: 'TEACHER' }]]);
  const app = { globalData: { user: { id: 'teacher-1' }, openLessonId: 'lesson-2' }, async request(path) {
    if (path === '/teacher/sessions/today') return { sessions: [
      { id: 'lesson-1', startsAt: '2099-01-01T10:00:00Z', status: 'SCHEDULED', roster: [] },
      { id: 'lesson-2', startsAt: '2099-01-01T11:00:00Z', status: 'SCHEDULED', roster: [] }
    ] };
    throw new Error(`unexpected request: ${path}`);
  } };
  const { page } = setupPage('apps/miniprogram/pages/classroom/index.js', app, storage);
  const instance = page();
  await instance.loadSessions();

  assert.equal(instance.data.selectedId, 'lesson-2');
  assert.equal(app.globalData.openLessonId, '');
});

test('delivery page opens the order selected from the teacher home', async () => {
  const storage = new Map([['ty_miniprogram_session', { accessToken: 'test', role: 'TEACHER' }]]), calls = [];
  const app = { globalData: { id: 'teacher-1', user: { id: 'teacher-1', role: 'TEACHER' }, token: 'test', openTaskId: 'task-1' }, async request(path) {
    calls.push(path);
    if (path === '/tasks?limit=100&status=COMPLETED') return { items: [{ id: 'task-1', taskNo: 'TY-001', status: 'COMPLETED', studentName: '小明', handle: { title: '小鸟印章' } }] };
    if (path === '/tasks/task-1') return { task: { id: 'task-1', status: 'COMPLETED', studentName: '小明', handle: { title: '小鸟印章' } }, events: [], issues: [] };
    throw new Error(`unexpected request: ${path}`);
  } };
  const { page } = setupPage('apps/miniprogram/pages/delivery/index.js', app, storage);
  const instance = page();
  await instance.loadItems();

  assert.equal(app.globalData.openTaskId, '');
  assert.equal(instance.data.selectedTaskId, 'task-1');
  assert.equal(instance.data.taskDetail.task.id, 'task-1');
  assert.deepEqual(calls, ['/tasks?limit=100&status=COMPLETED', '/tasks/task-1']);
});

test('cancel request is tied to its order and survives restart with the same body and key', async () => {
  const storage = new Map([['ty_miniprogram_session', { accessToken: 'test', role: 'TEACHER' }]]), calls = [];
  let failOnce = true;
  const app = {
    globalData: { user: { id: 'teacher-test' } },
    async request(path, options = {}) {
      calls.push({ path, options: structuredClone(options) });
      if (path.endsWith('/cancel') && failOnce) { failOnce = false; throw new Error('network lost after submission'); }
      if (path.endsWith('/cancel')) return { cancelled: true };
      if (path === '/tasks?limit=100&status=COMPLETED') return { items: [] };
      return { items: [] };
    }
  };
  const { page, waitForModal } = setupPage('apps/miniprogram/pages/delivery/index.js', app, storage);
  const first = page();
  first.data.items = [{ id: 'task-1', taskNo: 'TY-1', status: 'QUEUED', canCancel: true }];
  first.data.selectedTaskId = 'task-other';
  first.data.cancelReason = '另一个订单的原因';
  first.requestCancel({ currentTarget: { dataset: { id: 'task-1' } } });
  await waitForModal();

  const saved = storage.get('ty_miniprogram_pending_cancel:teacher-test');
  assert.deepEqual(saved.body, {});
  const reopened = page();
  reopened.restorePendingCancel();
  await reopened.continuePendingCancel();

  const posts = calls.filter((call) => call.path.endsWith('/cancel'));
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[1].options.data, posts[0].options.data);
  assert.equal(posts[1].options.headers['idempotency-key'], posts[0].options.headers['idempotency-key']);
  assert.equal(storage.has('ty_miniprogram_pending_cancel:teacher-test'), false);
});

test('admin schedule page sends single-student targets for extra lessons and weekly rules', async () => {
  const calls = [];
  const app = {
    globalData: { user: { id: 'admin-test' } },
    async request(path, options = {}) {
      calls.push({ path, options: structuredClone(options) });
      if (path === '/admin/sessions' && options.method === 'POST') return { id: 'lesson-1' };
      if (path === '/admin/schedule-rules' && options.method === 'POST') return { id: 'rule-1' };
      if (path === '/classes') return { items: [{ id: 'class-1', name: '练习班' }] };
      if (path === '/admin/schedule-rules') return { timezone: 'Asia/Shanghai', rules: [] };
      if (path === '/admin/sessions/upcoming?days=14') return { sessions: [] };
      throw new Error(`unexpected request: ${path}`);
    }
  };
  const { page } = setupPage('apps/miniprogram/pages/schedule/index.js', app, new Map());
  const instance = page();
  instance.data.targetType = 'STUDENT';
  instance.data.selectedStudent = { id: 'student-1', name: '测试学生', login: 'S-1' };
  instance.data.date = '2099-01-01';
  instance.data.ruleValidFrom = '2099-01-01';
  await instance.createSession();
  await instance.createRule();

  const targets = calls.filter((call) => ['POST'].includes(call.options.method)).map((call) => call.options.data);
  assert.deepEqual(targets, [
    { studentId: 'student-1', localDate: '2099-01-01', startsLocal: '16:00', durationMinutes: 60, source: 'EXTRA' },
    { studentId: 'student-1', weekday: 6, startsLocal: '16:00', durationMinutes: 60, validFrom: '2099-01-01', validUntil: null }
  ]);
  assert.equal(targets.some((target) => Object.hasOwn(target, 'classId')), false);
});

test('admin schedule editor replaces an active rule and preserves its class target', async () => {
  const calls = [];
  const rule = { id: 'rule-old', classId: 'class-1', className: '练习班', weekday: 6, startsLocal: '16:00', durationMinutes: 60, validFrom: '2099-01-01', validUntil: null, status: 'ACTIVE', note: null };
  const app = {
    globalData: { user: { id: 'admin-test' } },
    async request(path, options = {}) {
      calls.push({ path, options: structuredClone(options) });
      if (path.endsWith('/replace')) return { changed: true, id: 'rule-new', replacedRuleId: 'rule-old', cancelledSessions: 2 };
      if (path.endsWith('/generate')) return { created: 2, skipped: 0 };
      if (path === '/classes') return { items: [{ id: 'class-1', name: '练习班' }] };
      if (path === '/admin/schedule-rules') return { timezone: 'Asia/Shanghai', rules: [rule] };
      if (path === '/admin/sessions/upcoming?days=14') return { sessions: [] };
      throw new Error(`unexpected request: ${path}`);
    }
  };
  const { page, waitForModal } = setupPage('apps/miniprogram/pages/schedule/index.js', app, new Map());
  const instance = page();
  instance.data.classes = [{ id: 'class-1', name: '练习班' }];
  instance.data.rules = [rule];
  instance.startEditRule({ currentTarget: { dataset: { id: 'rule-old' } } });
  instance.data.ruleTime = '17:30';
  await instance.createRule();
  await waitForModal();

  const replace = calls.find((call) => call.path.endsWith('/replace'));
  assert.ok(replace);
  assert.deepEqual(replace.options.data, { weekday: 6, startsLocal: '17:30', durationMinutes: 60, validFrom: '2099-01-01', validUntil: null, note: null });
  assert.equal(calls.some((call) => call.path === '/admin/schedule-rules' && call.options.method === 'POST'), false);
  assert.equal(instance.data.editingRuleId, '');
  assert.match(instance.data.notice, /取消 2 节/);
});

test('fixed schedule revision survives a lost response and retries after restart with the identical body and key', async () => {
  const storage = new Map(), calls = [];
  let loseFirstResponse = true;
  const rule = { id: 'rule-old', classId: 'class-1', className: '练习班', weekday: 6, startsLocal: '16:00', durationMinutes: 60, validFrom: '2099-01-01', validUntil: null, status: 'ACTIVE', note: null };
  const app = {
    globalData: { user: { id: 'admin-test' } },
    async request(path, options = {}) {
      calls.push({ path, options: structuredClone(options) });
      if (path.endsWith('/replace') && loseFirstResponse) { loseFirstResponse = false; throw new Error('network lost after server commit'); }
      if (path.endsWith('/replace')) return { changed: true, id: 'rule-new', replacedRuleId: 'rule-old', cancelledSessions: 2 };
      if (path.endsWith('/generate')) return { created: 2, skipped: 0 };
      return {};
    }
  };
  const firstHarness = setupPage('apps/miniprogram/pages/schedule/index.js', app, storage);
  const first = firstHarness.page();
  first.data.classes = [{ id: 'class-1', name: '练习班' }];
  first.data.rules = [rule];
  first.load = async () => {};
  first.startEditRule({ currentTarget: { dataset: { id: 'rule-old' } } });
  first.data.ruleTime = '17:30';
  first.createRule();
  await firstHarness.waitForModal();
  assert.equal(first.data.ruleRevisionPending, true);

  const reopenedHarness = setupPage('apps/miniprogram/pages/schedule/index.js', app, storage);
  const reopened = reopenedHarness.page();
  reopened.data.classes = [{ id: 'class-1', name: '练习班' }];
  reopened.data.rules = [{ ...rule, status: 'ENDED' }];
  reopened.load = async () => {};
  reopened.restorePendingRuleRevision();
  reopened.createRule();
  await reopenedHarness.waitForModal();

  const posts = calls.filter((call) => call.path.endsWith('/replace'));
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[1].options.data, posts[0].options.data);
  assert.equal(posts[1].options.headers['idempotency-key'], posts[0].options.headers['idempotency-key']);
  assert.equal(storage.has('ty_miniprogram_pending_schedule_revision:admin-test:rule-old'), false);
  assert.equal(reopened.data.ruleRevisionPending, false);
});

test('admin schedule page creates makeup lessons with the dedicated source type', async () => {
  const calls = [];
  const app = { globalData: { user: { id: 'admin-test' } }, async request(path, options = {}) { calls.push({ path, options }); return { id: 'makeup-1' }; } };
  const { page } = setupPage('apps/miniprogram/pages/schedule/index.js', app, new Map());
  const instance = page();
  instance.data.classes = [{ id: 'class-1', name: '练习班' }];
  instance.data.date = '2099-01-01';
  instance.data.source = 'MAKEUP';
  instance.load = async () => {};
  await instance.createSession();
  assert.equal(calls[0].path, '/admin/sessions');
  assert.deepEqual(structuredClone(calls[0].options.data), { classId: 'class-1', localDate: '2099-01-01', startsLocal: '16:00', durationMinutes: 60, source: 'MAKEUP' });
  assert.match(instance.data.notice, /创建补课/);
});

test('linked makeup creation survives a lost response and cannot be edited before safe retry', async () => {
  const storage = new Map(), calls = [];
  let failOnce = true;
  const app = {
    globalData: { user: { id: 'admin-test' } },
    async request(path, options = {}) {
      calls.push({ path, options: structuredClone(options) });
      if (path === '/admin/sessions' && failOnce) { failOnce = false; throw new Error('network lost after creation'); }
      if (path === '/admin/sessions') return { id: 'makeup-session-1' };
      if (path === '/classes') return { items: [] };
      if (path === '/admin/schedule-rules') return { timezone: 'Asia/Shanghai', rules: [] };
      if (path === '/admin/sessions/upcoming?days=14') return { sessions: [] };
      throw new Error(`unexpected request: ${path}`);
    }
  };
  const query = { makeupForSessionId: 'original-session-1', studentId: 'student-1', studentName: '测试学生', studentLogin: 'S-1', makeupForLabel: '11/20 周五' };
  const { page } = setupPage('apps/miniprogram/pages/schedule/index.js', app, storage);
  const first = page();
  first.onLoad(query);
  first.data.date = '2099-01-03';
  first.data.time = '16:00';
  await first.createSession();

  const key = 'ty_miniprogram_pending_makeup:admin-test:original-session-1';
  const pending = storage.get(key);
  assert.ok(pending?.key);
  assert.equal(first.data.makeupPending, true);
  assert.deepEqual(pending.body, { studentId: 'student-1', localDate: '2099-01-03', startsLocal: '16:00', durationMinutes: 60, source: 'MAKEUP', makeupForSessionId: 'original-session-1' });

  const reopened = page();
  reopened.onLoad(query);
  assert.equal(reopened.data.makeupPending, true);
  assert.equal(reopened.data.date, '2099-01-03');
  await reopened.createSession();
  const creates = calls.filter((call) => call.path === '/admin/sessions');
  assert.equal(creates.length, 2);
  assert.deepEqual(creates[1].options.data, creates[0].options.data);
  assert.equal(creates[1].options.headers['idempotency-key'], creates[0].options.headers['idempotency-key']);
  assert.equal(storage.has(key), false);
  assert.equal(reopened.data.makeupPending, false);
  assert.match(reopened.data.notice, /关联原请假\/缺课记录/);
});

test('management password reset shows and copies the one-time password without storing it', async () => {
  const storage = new Map([['ty_miniprogram_session', { accessToken: 'test', role: 'TECH' }]]), calls = [];
  const app = {
    globalData: { user: { id: 'tech-test' } },
    async request(path, options = {}) { calls.push({ path, options }); return { tempPassword: 'once-only-pass' }; }
  };
  const { page, wx, waitForModal } = setupPage('apps/miniprogram/pages/management/index.js', app, storage);
  const instance = page();
  instance.data.accounts = [{ id: 'teacher-1', name: '测试老师', login: 'teacher-test', role: 'TEACHER', isSelf: false }];
  instance.resetPassword({ currentTarget: { dataset: { id: 'teacher-1' } } });
  await waitForModal();

  assert.equal(calls[0].path, '/admin/accounts/teacher-1/reset-password');
  assert.equal(wx.clipboard, 'once-only-pass');
  assert.equal(storage.size, 1);
  assert.match(instance.data.notice, /已重置并复制/);
});

test('management ignores stale account search responses', async () => {
  const pending = [];
  const app = { globalData: { user: { id: 'admin-test', role: 'ADMIN' } }, request(path) {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    pending.push({ path, resolve });
    return promise;
  } };
  const { page } = setupPage('apps/miniprogram/pages/management/index.js', app, new Map());
  const instance = page();
  const oldLoad = instance.load();
  instance.data.query = 'new-result';
  const currentLoad = instance.load();
  pending[2].resolve({ items: [{ id: 'class-1', name: '练习班' }] });
  pending[3].resolve({ items: [{ id: 'new-account', login: 'new', name: '新结果', role: 'TEACHER', classIds: [], status: 'ACTIVE' }] });
  await currentLoad;
  pending[0].resolve({ items: [] });
  pending[1].resolve({ items: [{ id: 'old-account', login: 'old', name: '旧结果', role: 'TEACHER', classIds: [], status: 'ACTIVE' }] });
  await oldLoad;

  assert.equal(instance.data.accounts[0].id, 'new-account');
});

test('management reconciles a lost account-creation response without submitting twice', async () => {
  const calls = [];
  const createdAccount = { id: 'teacher-1', login: 'teacher-test', name: '测试老师', role: 'TEACHER', status: 'ACTIVE', classIds: [] };
  const app = {
    globalData: { user: { id: 'admin-test' } },
    async request(path, options = {}) {
      calls.push({ path, options });
      if (path === '/admin/accounts' && options.method === 'POST') throw new Error('network lost after submission');
      if (path === '/admin/accounts?q=teacher-test') return { items: [createdAccount] };
      if (path === '/classes') return { items: [] };
      if (path === '/admin/accounts?role=TEACHER&q=teacher-test') return { items: [createdAccount] };
      throw new Error(`unexpected request: ${path}`);
    }
  };
  const { page } = setupPage('apps/miniprogram/pages/management/index.js', app, new Map());
  const instance = page();
  instance.data.role = 'TEACHER';
  instance.data.login = 'teacher-test';
  instance.data.displayName = '测试老师';
  await instance.createAccount();

  assert.equal(calls.filter((call) => call.path === '/admin/accounts' && call.options.method === 'POST').length, 1);
  assert.equal(instance.data.uncertainLogin, '');
  assert.equal(instance.data.login, '');
  assert.equal(instance.data.query, 'teacher-test');
  assert.match(instance.data.notice, /临时密码没有安全送达/);
  assert.equal(instance.data.accounts[0].login, 'teacher-test');
});

test('native API client sends the isolated host, session and idempotency headers and clears 401 sessions', async () => {
  const { app, wx, requests, storage } = setupMiniApp();
  app.setSession({ accessToken: 'isolated-token', role: 'TEACHER', displayName: '测试老师' });
  wx.respond = (options) => options.success({ statusCode: 200, data: { ok: true } });
  await app.request('/auth/me');
  await app.request('/points/grants', { method: 'POST', data: { studentIds: ['student-1'] } });

  assert.equal(requests[0].url, 'https://isolated.example/api/v1/auth/me');
  assert.equal(requests[0].header.authorization, 'Bearer isolated-token');
  assert.equal(requests[0].header['x-requested-with'], 'taiyue');
  assert.equal(requests[0].header['x-taiyue-client'], 'miniprogram');
  assert.equal(requests[0].header['idempotency-key'], undefined);
  assert.ok(requests[1].header['idempotency-key']);
  assert.equal(requests[1].header['content-type'], 'application/json');

  wx.respond = (options) => options.success({ statusCode: 401, data: { message: 'session expired' } });
  await assert.rejects(app.request('/auth/me'), /session expired/);
  assert.equal(storage.has('ty_miniprogram_session'), false);
  assert.equal(wx.lastLaunch, '/pages/login/index');
});

test('native API client refuses a non-HTTPS host before sending requests or downloads', async () => {
  const { app, wx, requests } = setupMiniApp();
  for (const unsafeOrigin of ['http://insecure.example', 'https://user:pass@api.example', 'https://api.example/path']) {
    app.globalData.apiBase = unsafeOrigin;
    await assert.rejects(app.request('/auth/miniprogram/login', { method: 'POST', data: { login: 'teacher', password: 'secret' } }), /仅允许配置 HTTPS/);
    await assert.rejects(app.download('/files/covers/model.png'), /仅允许配置 HTTPS/);
  }

  assert.equal(requests.length, 0);
  assert.equal(wx.downloadOptions, undefined);
});

test('student profile uses the course ledger for adjustments, refunds and package status', async () => {
  const calls = [];
  const app = { globalData: { user: { id: 'tech-test' } }, async request(path, options = {}) { calls.push({ path, options: structuredClone(options) }); return { ok: true }; } };
  const { page, waitForModal } = setupPage('apps/miniprogram/pages/student-profile/index.js', app, new Map());
  const instance = page();
  instance.load = async () => {};
  instance.data.profile = { packages: [{ id: 'package-1', name: '书法课包', balance: 8, status: 'ACTIVE', paidAmountCents: 12000 }] };

  instance.openPackageEntry({ currentTarget: { dataset: { id: 'package-1', kind: 'ADJUSTMENT' } } });
  instance.data.packageEntryDelta = '2';
  instance.data.packageEntryReason = '课时核对补录';
  await instance.savePackageEntry();
  await waitForModal();
  assert.deepEqual(calls[0].options.data, { kind: 'ADJUSTMENT', creditsDelta: 2, reason: '课时核对补录' });
  assert.equal(calls[0].path, '/admin/courses/packages/package-1/entries');

  instance.openPackageEntry({ currentTarget: { dataset: { id: 'package-1', kind: 'REFUND' } } });
  instance.data.packageEntryDelta = '3';
  instance.data.packageEntryRefundAmount = '45.50';
  instance.data.packageEntryReason = '退款已实际办理';
  await instance.savePackageEntry();
  await waitForModal();
  assert.deepEqual(calls[1].options.data, { kind: 'REFUND', creditsDelta: -3, reason: '退款已实际办理', amountCents: 4550 });

  instance.setPackageStatus({ currentTarget: { dataset: { id: 'package-1', status: 'PAUSED' } } });
  await waitForModal();
  assert.equal(calls[2].path, '/admin/courses/packages/package-1/status');
  assert.deepEqual(calls[2].options.data, { status: 'PAUSED' });
});

test('student profile follows the store course-package module toggle', () => {
  const storage = new Map([['ty_miniprogram_session', { accessToken: 'token', role: 'TECH' }]]);
  const app = { globalData: { user: { modules: { coursePackages: false } } } };
  const { page } = setupPage('apps/miniprogram/pages/student-profile/index.js', app, storage);
  const instance = page();
  instance.onShow();
  assert.equal(instance.data.coursePackagesEnabled, false);
  app.globalData.user.modules.coursePackages = true;
  instance.onShow();
  assert.equal(instance.data.coursePackagesEnabled, true);
});

test('student profile records an audited attendance correction with the required reason and idempotency key', async () => {
  const calls = [], storage = new Map();
  const app = { globalData: { user: { id: 'tech-test', role: 'TECH' } }, async request(path, options = {}) { calls.push({ path, options: structuredClone(options) }); return { changed: true, creditStatus: 'REVERSED' }; } };
  const { page } = setupPage('apps/miniprogram/pages/student-profile/index.js', app, storage);
  const instance = page();
  instance.data.id = 'student-1';
  instance.data.profile = { attendance: [{ sessionId: 'session-1', status: 'PRESENT', canCorrect: true }] };
  instance.load = async () => {};
  instance.openAttendanceCorrection({ currentTarget: { dataset: { id: 'session-1' } } });
  instance.data.attendanceCorrectionStatus = 'EXCUSED';
  instance.data.attendanceCorrectionReason = '学生已提前请假';
  await instance.saveAttendanceCorrection();

  assert.equal(calls[0].path, '/admin/sessions/session-1/attendance-corrections');
  assert.deepEqual(calls[0].options.data, { studentId: 'student-1', status: 'EXCUSED', reason: '学生已提前请假' });
  assert.match(calls[0].options.headers['idempotency-key'], /^[A-Za-z0-9._:-]{8,72}$/);
  assert.equal(storage.size, 0);
  assert.equal(instance.data.attendanceCorrectionPending, false);
});

test('attendance correction survives restart and retries the exact body with the same key', async () => {
  const calls = [], storage = new Map();
  const app = { globalData: { user: { id: 'tech-test', role: 'TECH' } }, async request(path, options = {}) {
    calls.push({ path, options: structuredClone(options) });
    if (calls.length === 1) throw new Error('network lost after correction');
    return { changed: true, creditStatus: 'REVERSED' };
  } };
  const { page } = setupPage('apps/miniprogram/pages/student-profile/index.js', app, storage);
  const first = page();
  first.data.id = 'student-1';
  first.data.profile = { attendance: [{ sessionId: 'session-1', status: 'PRESENT', canCorrect: true }] };
  first.load = async () => {};
  first.openAttendanceCorrection({ currentTarget: { dataset: { id: 'session-1' } } });
  first.data.attendanceCorrectionStatus = 'EXCUSED';
  first.data.attendanceCorrectionReason = '系统误记到课';
  await first.saveAttendanceCorrection();
  assert.equal(storage.size, 1);

  const reopened = page();
  reopened.data.id = 'student-1';
  reopened.restorePendingAttendanceCorrection({});
  reopened.load = async () => {};
  await reopened.saveAttendanceCorrection();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].options.data, calls[0].options.data);
  assert.equal(calls[1].options.headers['idempotency-key'], calls[0].options.headers['idempotency-key']);
  assert.equal(storage.size, 0);
});

test('course ledger entry survives restart and retries the same body and idempotency key', async () => {
  const storage = new Map(), calls = [];
  const app = {
    globalData: { user: { id: 'tech-test' } },
    async request(path, options = {}) {
      calls.push({ path, options: structuredClone(options) });
      if (options.method === 'POST' && calls.filter((call) => call.options.method === 'POST').length === 1) throw new Error('network lost after submission');
      return { ok: true };
    }
  };
  const profile = { packages: [{ id: 'package-1', name: '书法课包', balance: 8, status: 'ACTIVE', paidAmountCents: 12000 }] };
  const { page, waitForModal } = setupPage('apps/miniprogram/pages/student-profile/index.js', app, storage);
  const first = page();
  first.data.id = 'student-1';
  first.data.profile = profile;
  first.load = async () => {};
  first.openPackageEntry({ currentTarget: { dataset: { id: 'package-1', kind: 'REFUND' } } });
  first.data.packageEntryDelta = '2';
  first.data.packageEntryRefundAmount = '30';
  first.data.packageEntryReason = '退款已办理';
  await first.savePackageEntry();
  await waitForModal();

  const saved = storage.get('ty_miniprogram_pending_course_entry:tech-test');
  assert.equal(saved.studentId, 'student-1');
  assert.deepEqual(saved.body, { kind: 'REFUND', creditsDelta: -2, reason: '退款已办理', amountCents: 3000 });
  assert.equal(Object.hasOwn(saved, 'studentName'), false);

  const reopened = page();
  reopened.data.id = 'student-1';
  reopened.data.profile = profile;
  reopened.load = async () => {};
  reopened.restorePendingPackageEntry(profile);
  assert.equal(reopened.data.packageEntryPending, true);
  await reopened.savePackageEntry();
  await waitForModal();

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].options.data, calls[0].options.data);
  assert.equal(calls[1].options.headers['idempotency-key'], calls[0].options.headers['idempotency-key']);
  assert.equal(storage.has('ty_miniprogram_pending_course_entry:tech-test'), false);
});

test('redemption survives restart and retries with the identical body and key', async () => {
  const storage = new Map(), mock = mockApp();
  mock.app.request = async (path, options = {}) => {
    mock.calls.push({ path, options: structuredClone(options) });
    if (path === '/tasks' && mock.calls.filter((call) => call.path === '/tasks').length === 1) throw new Error('network lost after submission');
    if (path === '/tasks') return { id: 'task-test' };
    return { items: [] };
  };
  const { page } = setupPage('apps/miniprogram/pages/shop/index.js', mock.app, storage);
  const first = page();
  first.data.activeModel = { id: 'model-1', title: '测试作品' };
  first.data.selectedStudent = { id: 'student-1', name: '测试学生' };
  first.data.pendingOrder = { studentId: 'student-1', modelId: 'model-1', baseDesignId: null, quantity: 1, total: 20 };
  first.data.orderKey = 'redemption-key';
  await first.submitOrder();
  const pendingOrder = storage.get('ty_miniprogram_pending_redemption:teacher-test');
  assert.equal(Object.hasOwn(pendingOrder, 'studentName'), false);
  assert.equal(Object.hasOwn(pendingOrder, 'modelTitle'), false);

  const reopened = page();
  reopened.data.students = [{ id: 'student-1', name: '测试学生' }];
  await reopened.restorePendingCheckout();
  await reopened.submitOrder();

  const posts = mock.calls.filter((call) => call.path === '/tasks' && call.options.method === 'POST');
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[1].options.data, posts[0].options.data);
  assert.equal(posts[1].options.headers['idempotency-key'], posts[0].options.headers['idempotency-key']);
  assert.equal(storage.has('ty_miniprogram_pending_redemption:teacher-test'), false);
});

test('delivery issue feedback survives restart and retries with the identical body and key', async () => {
  const storage = new Map(), calls = [];
  let loseFirstResponse = true;
  const app = {
    globalData: { user: { id: 'teacher-test', displayName: '测试老师' }, token: 'token' },
    async request(path, options = {}) {
      calls.push({ path, options: structuredClone(options) });
      if (path.endsWith('/issues') && loseFirstResponse) { loseFirstResponse = false; throw new Error('network lost after report was saved'); }
      if (path.startsWith('/tasks/task-1')) return { task: { id: 'task-1' }, events: [], issues: [] };
      return { items: [] };
    },
  };
  const { page } = setupPage('apps/miniprogram/pages/delivery/index.js', app, storage);
  const first = page();
  first.data.selectedTaskId = 'task-1';
  first.data.issueTypeIndex = 1;
  first.data.issueDescription = '印章边缘有缺口';
  await first.reportIssue();

  const key = 'ty_miniprogram_pending_issue:teacher-test:task-1';
  const saved = storage.get(key);
  assert.deepEqual(saved.body, { type: 'BROKEN', description: '印章边缘有缺口' });

  const reopened = page();
  await reopened.openDetail({ currentTarget: { dataset: { id: 'task-1' } } });
  assert.equal(reopened.data.pendingIssue.key, saved.key);
  assert.equal(reopened.data.issueDescription, '印章边缘有缺口');
  await reopened.reportIssue();

  const posts = calls.filter((call) => call.path.endsWith('/issues'));
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[1].options.data, posts[0].options.data);
  assert.equal(posts[1].options.headers['idempotency-key'], posts[0].options.headers['idempotency-key']);
  assert.equal(storage.has(key), false);
});

test('unknown delivery feedback result blocks resubmission until the teacher acknowledges reconciliation', async () => {
  const storage = new Map(), calls = [];
  const app = {
    globalData: { user: { id: 'teacher-test', displayName: '测试老师' } },
    async request(path, options = {}) {
      calls.push({ path, options: structuredClone(options) });
      if (path === '/tasks/task-1') return { task: { id: 'task-1' }, events: [], issues: [{ id: 'issue-1', type: 'OTHER', description: '反馈已记录', reporter: '测试老师', createdAt: new Date().toISOString() }] };
      const error = new Error('上次操作结果不确定');
      error.statusCode = 409;
      error.code = 'IDEMPOTENCY_UNKNOWN';
      throw error;
    },
  };
  const { page } = setupPage('apps/miniprogram/pages/delivery/index.js', app, storage);
  const instance = page();
  instance.data.selectedTaskId = 'task-1';
  instance.data.issueDescription = '核对后再清理';
  await instance.reportIssue();
  assert.equal(instance.data.pendingIssue.retryBlocked, true);
  assert.equal(calls.length, 1);

  await instance.reportIssue();
  assert.equal(calls.length, 1);
  await instance.refreshIssueRecords();
  assert.equal(instance.data.taskDetail.issues.length, 1);
  assert.equal(instance.data.pendingIssue.retryBlocked, true);
  instance.acknowledgePendingIssue();
  assert.equal(instance.data.pendingIssue, null);
  assert.equal(storage.has('ty_miniprogram_pending_issue:teacher-test:task-1'), false);
});

test('admin home shows real follow-up records while TECH never requests business follow-up data', async () => {
  const requests = [];
  const app = {
    globalData: { user: null },
    async request(path) {
      requests.push(path);
      if (path === '/admin/today') return { timezone: 'Asia/Singapore', lessons: [{ id: 'lesson-1', startsAt: '2026-12-01T02:30:00.000Z' }], todo: { pickup: 2, absent: 99, problems: 3 }, stats: { granted: 7 } };
      if (path === '/admin/followups?status=OPEN') return { items: [{ id: 'followup-1', studentId: 'student-1', student: '学生一', issue: '连续缺课', action: '联系老师确认情况', nextFollowupAt: '2026-12-03T08:00:00.000Z' }] };
      if (path === '/admin/followups/metrics') return { open: 14 };
      throw new Error(`unexpected request: ${path}`);
    },
  };
  const { page, wx } = setupPage('apps/miniprogram/pages/home/index.js', app, new Map());
  const adminPage = page();
  adminPage.data.user = { id: 'admin-1', role: 'ADMIN' };
  await adminPage.loadAdminToday();
  assert.equal(adminPage.data.followupCount, 14);
  assert.equal(adminPage.data.followups[0].nextFollowupLabel, '2026-12-03');
  assert.equal(adminPage.data.today.lessons[0].timeLabel, '10:30');
  assert.deepEqual(requests.slice().sort(), ['/admin/followups/metrics', '/admin/followups?status=OPEN', '/admin/today'].sort());
  adminPage.openFollowupStudent({ currentTarget: { dataset: { id: 'student-1' } } });
  assert.equal(wx.lastPage, '/pages/student-profile/index?id=student-1');

  requests.length = 0;
  const techPage = page();
  techPage.data.user = { id: 'tech-1', role: 'TECH' };
  await techPage.loadAdminToday();
  assert.deepEqual(requests, ['/admin/today']);
  assert.equal(techPage.data.followupCount, 0);
});

test('pickup confirmation survives a lost response and reuses the same idempotent request', async () => {
  const storage = new Map([['ty_miniprogram_session', { accessToken: 'test', role: 'TEACHER' }]]), posts = [], actor = { id: 'teacher-test' };
  let pickedUp = false;
  const app = { globalData: { user: actor, token: 'test' }, async request(path, options = {}) {
    if (path.startsWith('/tasks?')) return { items: [] };
    if (path === '/pickups/confirm') {
      posts.push(structuredClone(options));
      if (pickedUp) return { done: ['task-1'] };
      pickedUp = true;
      throw new Error('network lost after pickup was recorded');
    }
    throw new Error(`unexpected request: ${path}`);
  } };
  const { page, waitForModal } = setupPage('apps/miniprogram/pages/delivery/index.js', app, storage);
  const first = page();
  first.data.items = [{ id: 'task-1', taskNo: 'T-1', status: 'COMPLETED', studentName: '测试学生', handle: { title: '测试印章' } }];
  first.confirmPickup({ currentTarget: { dataset: { id: 'task-1' } } });
  await waitForModal();
  const key = 'ty_miniprogram_pending_pickup:teacher-test';
  const saved = storage.get(key);
  assert.ok(saved?.key);
  assert.deepEqual(saved.body, { taskIds: ['task-1'] });

  const reopened = page();
  await reopened.loadItems();
  assert.equal(reopened.data.pendingPickup.taskId, 'task-1');
  await reopened.continuePendingPickup();
  assert.equal(posts.length, 2);
  assert.equal(posts[0].headers['idempotency-key'], posts[1].headers['idempotency-key']);
  assert.deepEqual(posts[0].data, posts[1].data);
  assert.equal(pickedUp, true);
  assert.equal(storage.has(key), false);
  assert.equal(reopened.data.pendingPickup, null);
});

test('expired pickup retry checks the order and never repeats the confirmation request', async () => {
  const key = 'ty_miniprogram_pending_pickup:teacher-test', storage = new Map([
    ['ty_miniprogram_session', { accessToken: 'test', role: 'TEACHER' }],
    [key, { taskId: 'task-1', taskNo: 'T-1', key: 'pickup-original-key', body: { taskIds: ['task-1'] }, createdAt: Date.now() - 24 * 60 * 60 * 1000 }]
  ]), calls = [];
  const app = { globalData: { user: { id: 'teacher-test' }, token: 'test' }, async request(path, options = {}) {
    calls.push({ path, options });
    if (path.startsWith('/tasks?')) return { items: [] };
    if (path === '/tasks/task-1') return { task: { id: 'task-1', status: 'PICKED_UP' } };
    throw new Error(`unexpected request: ${path}`);
  } };
  const { page } = setupPage('apps/miniprogram/pages/delivery/index.js', app, storage);
  const instance = page();
  await instance.loadItems();
  assert.equal(instance.data.pendingPickup.retryBlocked, true);
  await instance.continuePendingPickup();
  assert.deepEqual(calls.map((call) => call.path), ['/tasks?limit=100&status=COMPLETED', '/tasks/task-1', '/tasks?limit=100&status=COMPLETED']);
  assert.equal(storage.has(key), false);
  assert.equal(instance.data.pendingPickup, null);
});

test('delivery progress and issue timestamps use the store timezone', async () => {
  const app = { globalData: { user: { id: 'teacher-test' } }, async request(path) {
    assert.equal(path, '/tasks/task-1');
    return { timezone: 'Asia/Singapore', task: { id: 'task-1', status: 'COMPLETED' },
      events: [{ createdAt: '2026-12-01T02:30:00.000Z' }], issues: [{ id: 'issue-1', type: 'OTHER', createdAt: '2026-12-01T02:30:00.000Z' }] };
  } };
  const { page } = setupPage('apps/miniprogram/pages/delivery/index.js', app, new Map());
  const instance = page();
  await instance.openDetail({ currentTarget: { dataset: { id: 'task-1' } } });
  assert.match(instance.data.taskDetail.events[0].createdAtLabel, /2026/);
  assert.match(instance.data.taskDetail.events[0].createdAtLabel, /10:30/);
  assert.equal(instance.data.taskDetail.issues[0].createdAtLabel, instance.data.taskDetail.events[0].createdAtLabel);
});

test('TECH telemetry and Gateway timestamps use the store timezone', async () => {
  const app = { globalData: { user: { id: 'tech-test', role: 'TECH' } }, async request(path) {
    assert.equal(path, '/admin/printers');
    return { timezone: 'Asia/Singapore', telemetryFreshSeconds: 120, gatewayOnline: true,
      gateways: [{ id: 'gateway-1', name: '门店网关', online: true, lastSeenAt: '2026-12-01T02:30:00.000Z' }],
      items: [{ id: 'printer-1', name: 'P2S', status: 'IDLE', driver: 'LAN', gatewayId: 'gateway-1',
        lastTelemetryAt: '2026-12-01T02:30:00.000Z', telemetry: { progress: 0, hms: [], ams: [] } }] };
  } };
  const { page } = setupPage('apps/miniprogram/pages/tech-devices/index.js', app, new Map());
  const instance = page();
  await instance.load();
  assert.match(instance.data.printers[0].telemetryLabel, /2026/);
  assert.match(instance.data.printers[0].telemetryLabel, /10:30/);
  assert.equal(instance.data.gateways[0].seenLabel, instance.data.printers[0].telemetryLabel);
});

test('TECH device refresh ignores an older telemetry response', async () => {
  const pending = [];
  const app = { globalData: { user: { id: 'tech-test', role: 'TECH' } }, request(path) {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    pending.push({ path, resolve });
    return promise;
  } };
  const { page } = setupPage('apps/miniprogram/pages/tech-devices/index.js', app, new Map());
  const instance = page();
  const oldLoad = instance.load();
  const currentLoad = instance.load();
  pending[1].resolve({ timezone: 'Asia/Singapore', telemetryFreshSeconds: 120, gatewayOnline: true, gateways: [], items: [{ id: 'fresh-printer', name: '最新遥测', status: 'IDLE', telemetry: {} }] });
  await currentLoad;
  pending[0].resolve({ timezone: 'Asia/Singapore', telemetryFreshSeconds: 120, gatewayOnline: false, gateways: [], items: [{ id: 'stale-printer', name: '旧遥测', status: 'OFFLINE', telemetry: {} }] });
  await oldLoad;

  assert.equal(instance.data.printers[0].id, 'fresh-printer');
  assert.equal(instance.data.gatewayOnline, true);
});

test('static /catalog cover downloads use site root without /api/v1/files prefix', async () => {
  const calls = [];
  let appRef = null;
  const storage = new Map([['ty_miniprogram_session', { accessToken: 'tok', role: 'TEACHER' }]]);
  const wx = {
    getStorageSync(key) { return storage.get(key); },
    setStorageSync(key, val) { storage.set(key, val); },
    removeStorageSync(key) { storage.delete(key); },
    showTabBarItem() {},
    hideTabBarItem() {},
    reLaunch() {},
    downloadFile(opts) {
      calls.push(opts);
      opts.success({ statusCode: 200, tempFilePath: '/tmp/cover.png' });
    },
    request(opts) { opts.success({ statusCode: 200, data: { user: { id: 't1', role: 'TEACHER' } } }); }
  };
  const ctx = {
    App(def) { appRef = def; },
    getCurrentPages() { return []; },
    wx, console, Date, Math, Promise, Error, encodeURIComponent,
  };
  vm.runInNewContext(fs.readFileSync('apps/miniprogram/app.js', 'utf8'), ctx);
  appRef.globalData.apiBase = 'https://taiyue.lloydev.site';
  const localPath = await appRef.download('/catalog/3mf/octopus.png');
  assert.equal(localPath, '/tmp/cover.png');
  assert.equal(calls[0].url, 'https://taiyue.lloydev.site/catalog/3mf/octopus.png');
  assert.equal(Object.keys(calls[0].header).length, 0);
});

test('TECH modules page loads and toggles module switches via PUT /tech/modules', async () => {
  const requests = [];
  const app = {
    globalData: { user: { id: 'tech-1', role: 'TECH', modules: { points: true } }, authStatus: 'authenticated' },
    async request(url, options = {}) {
      requests.push({ url, options });
      if (url === '/tech/modules' && !options.method) return { modules: { points: true, schedule: true }, printMode: 'MANUAL' };
      if (url === '/tech/modules' && options.method === 'PUT') return { modules: { points: false, schedule: true }, printMode: 'MANUAL', warnings: [] };
      return {};
    },
  };
  const { page } = setupPage('apps/miniprogram/pages/tech-modules/index.js', app, new Map([['ty_miniprogram_session', { accessToken: 'tok', role: 'TECH' }]]));
  const instance = page();
  await instance.load();
  assert.equal(instance.data.items.find((i) => i.key === 'points').enabled, true);
  await instance.toggleModule({ currentTarget: { dataset: { key: 'points' } }, detail: { value: false } });
  assert.equal(requests.some((r) => r.url === '/tech/modules' && r.options.method === 'PUT' && r.options.data.points === false), true);
  assert.equal(app.globalData.user.modules.points, false);
});

test('TECH orders page loads queue and starts manual print', async () => {
  const requests = [];
  const app = {
    globalData: { user: { id: 'tech-1', role: 'TECH' }, authStatus: 'authenticated' },
    async request(url, options = {}) {
      requests.push({ url, options });
      if (url.startsWith('/tech/orders?')) {
        return {
          items: [{ id: 'ord-1', taskNo: 'TY-01', studentName: '林小悦', quantity: 1, model: { title: '可爱迷你章鱼', colorName: '蓝色' }, seal: null, createdAt: '2026-12-01T02:00:00.000Z' }],
          counts: { new: 1, printing: 0, done: 0, problem: 0 },
        };
      }
      return { ok: true };
    },
  };
  const { page } = setupPage('apps/miniprogram/pages/tech-orders/index.js', app, new Map([['ty_miniprogram_session', { accessToken: 'tok', role: 'TECH' }]]));
  const instance = page();
  await instance.load();
  assert.equal(instance.data.items.length, 1);
  await instance.runAction({ currentTarget: { dataset: { id: 'ord-1', action: 'start' } } });
  assert.equal(requests.some((r) => r.url === '/tech/orders/ord-1/start' && r.options.method === 'POST'), true);
});
