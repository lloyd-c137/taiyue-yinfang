import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyPassword } from '../src/lib/crypto';

describe('legacy TECH_OWNER password migration compatibility', () => {
  it('verifies a legacy PBKDF2-SHA256 row without handling plaintext at migration time', async () => {
    const password = randomBytes(32).toString('base64');
    const salt = randomBytes(16);
    const iterations = 210_000;
    const legacyHash = pbkdf2Sync(password, salt, iterations, 32, 'sha256').toString('base64');

    await expect(verifyPassword(password, legacyHash, salt.toString('base64'), iterations)).resolves.toBe(true);
    await expect(verifyPassword(`${password}x`, legacyHash, salt.toString('base64'), iterations)).resolves.toBe(false);
  });
});
