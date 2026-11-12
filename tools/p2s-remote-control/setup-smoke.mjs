import assert from 'node:assert/strict';
import { buildCredentialSql, parseTokenFile, validateWorkerConfig } from './configure-secrets.mjs';

validateWorkerConfig({ workers_dev: false, preview_urls: false });
assert.throws(() => validateWorkerConfig({ workers_dev: true, preview_urls: false }), /must remain false/);
assert.equal(parseTokenFile(`P2S_REMOTE_GATEWAY_TOKEN=${'a'.repeat(64)}\n`), 'a'.repeat(64));
assert.throws(() => parseTokenFile('not-a-token'), /malformed/);
const sql = buildCredentialSql('admin.user', `pbkdf2-sha256$310000$${'a'.repeat(32)}$${'b'.repeat(64)}`, 'c'.repeat(64));
assert.match(sql, /INSERT INTO app_config/);
assert.match(sql, /ON CONFLICT\(id\) DO NOTHING/);
assert.doesNotMatch(sql, /DEVICE_GATEWAY_TOKEN|ADMIN_PASSWORD_HASH/);
assert.throws(() => buildCredentialSql('bad user', `pbkdf2-sha256$310000$${'a'.repeat(32)}$${'b'.repeat(64)}`, 'c'.repeat(64)), /Username/);
assert.throws(() => buildCredentialSql('admin', 'plaintext-password', 'c'.repeat(64)), /Password verifier/);
console.log('Database credential setup smoke: PASS');
