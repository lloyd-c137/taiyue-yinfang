import assert from 'node:assert/strict';
import { parseTokenFile, uploadMissingSecrets, validateWorkerConfig } from './configure-secrets.mjs';

validateWorkerConfig({ workers_dev: false, preview_urls: false });
assert.throws(() => validateWorkerConfig({ workers_dev: true, preview_urls: false }), /must remain false/);
assert.equal(parseTokenFile(`P2S_REMOTE_GATEWAY_TOKEN=${'a'.repeat(64)}\n`), 'a'.repeat(64));
assert.throws(() => parseTokenFile('not-a-token'), /malformed/);

const names = new Set();
const calls = [];
const rejected = await uploadMissingSecrets({
  names,
  adminHash: 'TEST_ADMIN_HASH',
  gatewayToken: 'b'.repeat(64),
  async putSecret(name) {
    calls.push(name);
    if (name === 'DEVICE_GATEWAY_TOKEN') throw new Error('simulated failure containing a secret');
  },
}).then(() => null, (error) => error);
assert.match(rejected.message, /Could not store DEVICE_GATEWAY_TOKEN/);
assert.match(rejected.message, /ADMIN_PASSWORD_HASH/);
assert.doesNotMatch(rejected.message, /TEST_ADMIN_HASH|b{64}|simulated failure/);
assert.deepEqual([...names], ['ADMIN_PASSWORD_HASH']);

const resumed = await uploadMissingSecrets({
  names,
  adminHash: null,
  gatewayToken: 'b'.repeat(64),
  async putSecret(name) { calls.push(name); },
});
assert.deepEqual(resumed, ['DEVICE_GATEWAY_TOKEN']);
assert.equal(calls.filter((name) => name === 'ADMIN_PASSWORD_HASH').length, 1);
console.log('Secret setup smoke: PASS');
