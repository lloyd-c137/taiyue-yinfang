import assert from 'node:assert/strict';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import admin from './admin/src/index.mjs';
import device from './device/src/index.mjs';

const password = 'local-smoke-password';
const salt = randomBytes(16);
const hash = `pbkdf2-sha256$310000$${salt.toString('hex')}$${pbkdf2Sync(password, salt, 310000, 32, 'sha256').toString('hex')}`;
const adminEnv = {
  ADMIN_USERNAME: 'smoke-user',
  ADMIN_PASSWORD_HASH: hash,
  DB: { prepare: () => ({ bind() { return this; }, async first() { return { request_count: 1 }; } }) },
};
const adminCtx = {};
const page = await admin.fetch(new Request('https://admin.test/'), adminEnv, adminCtx);
assert.equal(page.status, 401);
const authorizedPage = await admin.fetch(new Request('https://admin.test/', {
  headers: { authorization: `Basic ${Buffer.from(`smoke-user:${password}`).toString('base64')}` },
}), adminEnv, adminCtx);
assert.equal(authorizedPage.status, 200);

const deviceEnv = { DEVICE_GATEWAY_TOKEN: 'a'.repeat(64) };
const denied = await device.fetch(new Request('https://device.test/api/device/commands/next'), deviceEnv, {});
assert.equal(denied.status, 403);
const allowed = await device.fetch(new Request('https://device.test/not-found', {
  headers: { authorization: `Bearer ${deviceEnv.DEVICE_GATEWAY_TOKEN}` },
}), deviceEnv, {});
assert.equal(allowed.status, 404);
console.log('Worker auth smoke: PASS');
