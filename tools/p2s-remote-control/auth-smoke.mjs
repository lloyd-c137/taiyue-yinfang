import assert from 'node:assert/strict';
import { createHash, pbkdf2Sync, randomBytes, webcrypto } from 'node:crypto';
import admin from './admin/src/index.mjs';
import device from './device/src/index.mjs';

globalThis.crypto ??= webcrypto;

function fakeDb({ fail = false, credentials = { admin_username: 'smoke-user', admin_password_hash: null, gateway_token_hash: null } } = {}) {
  const limits = new Map();
  const sessions = new Map();
  function execute({ sql, values = [] }) {
    if (sql.startsWith('INSERT INTO admin_sessions')) {
      sessions.set(values[0], { username: values[1], created_at: values[2], expires_at: values[3] });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith('DELETE FROM admin_sessions WHERE token_hash')) return { meta: { changes: Number(sessions.delete(values[0])) } };
    if (sql.startsWith('DELETE FROM admin_sessions WHERE expires_at')) {
      for (const [token, session] of sessions) if (session.expires_at <= values[0]) sessions.delete(token);
      return { meta: { changes: 0 } };
    }
    if (sql.startsWith('INSERT INTO command_events') || sql.startsWith('UPDATE commands')) return { meta: { changes: 0 } };
    return { meta: { changes: 0 } };
  }
  return {
    sessions,
    limits,
    prepare(sql) {
      let values = [];
      const statement = {
        sql,
        getValues() { return values; },
        bind(...args) { values = args; return this; },
        async first() {
          if (fail) throw new Error('simulated D1 failure');
          if (sql.trimStart().startsWith('INSERT INTO rate_limits')) {
            const [actor, window] = values;
            const current = limits.get(actor);
            const count = current?.window === window ? current.count + 1 : 1;
            limits.set(actor, { window, count });
            return { request_count: count };
          }
          if (sql.startsWith('SELECT request_count')) {
            const [actor, window] = values;
            return { request_count: limits.get(actor)?.window === window ? limits.get(actor).count : 0 };
          }
          if (sql.startsWith('SELECT username FROM admin_sessions')) {
            const [tokenHash, now] = values;
            const session = sessions.get(tokenHash);
            return session && session.expires_at > now ? { username: session.username } : null;
          }
          if (sql.includes('FROM app_config')) return credentials;
          if (sql.startsWith('SELECT * FROM device_status')) return null;
          if (sql.startsWith('SELECT id, type, value, status, created_at, completed_at')) return null;
          return null;
        },
        async run() {
          if (fail) throw new Error('simulated D1 failure');
          return execute({ sql, values });
        },
      };
      return statement;
    },
    async batch(statements) {
      if (fail) throw new Error('simulated D1 failure');
      return statements.map((statement) => execute({ sql: statement.sql, values: statement.getValues() }));
    },
  };
}

const password = 'local-smoke-password';
const gatewayToken = 'a'.repeat(64);
const salt = randomBytes(16);
const hash = `pbkdf2-sha256$310000$${salt.toString('hex')}$${pbkdf2Sync(password, salt, 310000, 32, 'sha256').toString('hex')}`;
const gatewayHash = createHash('sha256').update(gatewayToken).digest('hex');
const db = fakeDb({ credentials: { admin_username: 'smoke-user', admin_password_hash: hash, gateway_token_hash: gatewayHash } });
const adminEnv = { DB: db };
const ctx = {};
function loginRequest(ip, username = 'smoke-user', pass = password) {
  return new Request('https://admin.test/api/login', {
    method: 'POST',
    headers: { origin: 'https://admin.test', 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify({ username, password: pass }),
  });
}
function sessionCookie(response) {
  const cookie = response.headers.get('set-cookie') || '';
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Max-Age=43200/);
  return cookie.split(';', 1)[0];
}

assert.equal((await admin.fetch(new Request('https://admin.test/'), adminEnv, ctx)).status, 303);
assert.equal((await admin.fetch(new Request('https://admin.test/api/status'), adminEnv, ctx)).status, 401);
assert.equal((await admin.fetch(new Request('https://admin.test/api/commands', { method: 'POST', headers: { origin: 'https://admin.test', 'content-type': 'application/json' }, body: JSON.stringify({ type: 'light', value: 'off' }) }), adminEnv, ctx)).status, 401);
assert.equal((await admin.fetch(new Request('https://admin.test/', { headers: { authorization: `Basic ${Buffer.from(`smoke-user:${password}`).toString('base64')}` } }), adminEnv, ctx)).status, 303);
assert.equal((await admin.fetch(new Request('https://admin.test/', { headers: { authorization: `Bearer ${gatewayToken}` } }), adminEnv, ctx)).status, 303);
assert.equal((await admin.fetch(loginRequest('10.0.0.1', 'smoke-user', 'wrong-password'), adminEnv, ctx)).status, 401);
const login = await admin.fetch(loginRequest('10.0.0.1'), adminEnv, ctx);
assert.equal(login.status, 200);
const cookie = sessionCookie(login);
assert.equal(cookie.includes(gatewayToken), false);
const rawToken = cookie.slice('p2s_session='.length);
const tokenHashBytes = new Uint8Array(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken)));
const tokenHash = [...tokenHashBytes].map((value) => value.toString(16).padStart(2, '0')).join('');
assert.equal(db.sessions.size, 1);
assert.ok(db.sessions.has(tokenHash));
assert.ok(!db.sessions.has(rawToken));
const controlPage = await admin.fetch(new Request('https://admin.test/', { headers: { cookie } }), adminEnv, ctx);
assert.equal(controlPage.status, 200);
assert.equal(controlPage.headers.has('www-authenticate'), false);
const controlHtml = await controlPage.text();
assert.doesNotMatch(controlHtml, /localStorage|sessionStorage/);
assert.equal((await admin.fetch(new Request('https://admin.test/api/status', { headers: { cookie } }), adminEnv, ctx)).status, 200);
assert.match(controlHtml, /LOG OUT/);

const expiredToken = 'b'.repeat(43);
const expiredHashBytes = new Uint8Array(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(expiredToken)));
const expiredHash = [...expiredHashBytes].map((value) => value.toString(16).padStart(2, '0')).join('');
db.sessions.set(expiredHash, { username: 'smoke-user', expires_at: '2000-01-01T00:00:00.000Z' });
assert.equal((await admin.fetch(new Request('https://admin.test/api/status', { headers: { cookie: `p2s_session=${expiredToken}` } }), adminEnv, ctx)).status, 401);

const logout = await admin.fetch(new Request('https://admin.test/api/logout', { method: 'POST', headers: { origin: 'https://admin.test', cookie, 'content-type': 'application/json' }, body: '{}' }), adminEnv, ctx);
assert.equal(logout.status, 200);
assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
assert.equal((await admin.fetch(new Request('https://admin.test/api/status', { headers: { cookie } }), adminEnv, ctx)).status, 401);

for (let i = 0; i < 5; i += 1) assert.equal((await admin.fetch(loginRequest('10.0.0.2', 'smoke-user', 'wrong-password'), adminEnv, ctx)).status, 401);
assert.equal((await admin.fetch(loginRequest('10.0.0.2'), adminEnv, ctx)).status, 429);
for (let i = 0; i < 60; i += 1) assert.equal((await admin.fetch(loginRequest('10.0.0.3'), adminEnv, ctx)).status, 200);
assert.equal((await admin.fetch(loginRequest('10.0.0.3'), adminEnv, ctx)).status, 429);
assert.equal((await admin.fetch(loginRequest('10.0.0.4'), { ...adminEnv, DB: fakeDb({ fail: true }) }, ctx)).status, 503);
assert.equal((await admin.fetch(loginRequest('10.0.0.5', 'smoke-user', gatewayToken), adminEnv, ctx)).status, 401);

assert.equal((await device.fetch(new Request('https://device.test/api/device/commands/next'), { DB: db }, ctx)).status, 403);
assert.equal((await device.fetch(new Request('https://device.test/api/device/commands/next', { headers: { cookie } }), { DB: db }, ctx)).status, 403);
assert.equal((await device.fetch(new Request('https://device.test/not-found', { headers: { authorization: 'Bearer wrong' } }), { DB: db }, ctx)).status, 403);
assert.equal((await device.fetch(new Request('https://device.test/not-found', { headers: { authorization: `Bearer ${gatewayToken}` } }), { DB: db }, ctx)).status, 404);
assert.equal((await device.fetch(new Request('https://device.test/not-found', { headers: { authorization: `Bearer ${gatewayToken}` } }), { DB: fakeDb({ fail: true }) }, ctx)).status, 503);
console.log('Worker session auth smoke: PASS');
