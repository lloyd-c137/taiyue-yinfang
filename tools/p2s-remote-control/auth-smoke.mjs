import assert from 'node:assert/strict';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import admin from './admin/src/index.mjs';
import device from './device/src/index.mjs';

function fakeDb({ fail = false } = {}) {
  const rows = new Map();
  return {
    prepare(sql) {
      let actor;
      let window;
      return {
        bind(...values) { [actor, window] = values; return this; },
        async first() {
          if (fail) throw new Error('simulated D1 failure');
          if (sql.startsWith('SELECT request_count')) return { request_count: rows.get(actor)?.window === window ? rows.get(actor).count : 0 };
          const current = rows.get(actor);
          const count = current?.window === window ? current.count + 1 : 1;
          rows.set(actor, { window, count });
          return { request_count: count };
        },
      };
    },
  };
}

const password = 'local-smoke-password';
const salt = randomBytes(16);
const hash = `pbkdf2-sha256$310000$${salt.toString('hex')}$${pbkdf2Sync(password, salt, 310000, 32, 'sha256').toString('hex')}`;
const adminEnv = { ADMIN_USERNAME: 'smoke-user', ADMIN_PASSWORD_HASH: hash, DB: fakeDb() };
const ctx = {};
const request = (ip, pass = password) => new Request('https://admin.test/', {
  headers: { 'cf-connecting-ip': ip, authorization: `Basic ${Buffer.from(`smoke-user:${pass}`).toString('base64')}` },
});

assert.equal((await admin.fetch(request('10.0.0.1', 'wrong-password'), adminEnv, ctx)).status, 401);
assert.equal((await admin.fetch(request('10.0.0.1'), adminEnv, ctx)).status, 200);
for (let i = 0; i < 5; i += 1) assert.equal((await admin.fetch(request('10.0.0.2', 'wrong-password'), adminEnv, ctx)).status, 401);
assert.equal((await admin.fetch(request('10.0.0.2'), adminEnv, ctx)).status, 429);
for (let i = 0; i < 60; i += 1) assert.equal((await admin.fetch(request('10.0.0.3'), adminEnv, ctx)).status, 200);
assert.equal((await admin.fetch(request('10.0.0.3'), adminEnv, ctx)).status, 429);
assert.equal((await admin.fetch(request('10.0.0.4'), { ...adminEnv, DB: fakeDb({ fail: true }) }, ctx)).status, 503);

const deviceEnv = { DEVICE_GATEWAY_TOKEN: 'a'.repeat(64) };
assert.equal((await device.fetch(new Request('https://device.test/api/device/commands/next'), deviceEnv, ctx)).status, 403);
assert.equal((await device.fetch(new Request('https://device.test/not-found', {
  headers: { authorization: `Bearer ${deviceEnv.DEVICE_GATEWAY_TOKEN}` },
}), deviceEnv, ctx)).status, 404);
console.log('Worker auth smoke: PASS');
