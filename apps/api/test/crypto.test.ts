import { describe, expect, it } from 'vitest';
import { hashPassword, PBKDF2_ITER, verifyPassword } from '../src/lib/crypto';

describe('password hashing', () => {
  it('stays within the Cloudflare Workers PBKDF2 limit and verifies hashes', async () => {
    expect(PBKDF2_ITER).toBeLessThanOrEqual(100_000);
    const result = await hashPassword('test-password');
    expect(result.iter).toBe(PBKDF2_ITER);
    await expect(verifyPassword('test-password', result.hash, result.salt, result.iter)).resolves.toBe(true);
    await expect(verifyPassword('wrong-password', result.hash, result.salt, result.iter)).resolves.toBe(false);
  });
});
