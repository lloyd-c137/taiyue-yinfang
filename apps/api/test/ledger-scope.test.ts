import { describe, expect, it } from 'vitest';
import { reversiblePointLedger } from '../src/services/ledger';

describe('point-ledger reversal scope', () => {
  it('loads only reversible entries owned by the administrator store', async () => {
    const db = { prepare(sql: string) {
      expect(sql).toContain('JOIN users u ON u.id=l.user_id');
      expect(sql).toContain('u.store_id=?');
      expect(sql).toContain("l.kind IN ('GRANT','DEDUCT')");
      return { bind(...args: unknown[]) {
        expect(args).toEqual(['ledger-1', 'store-1']);
        return { first: async () => null };
      } };
    } } as any;
    await expect(reversiblePointLedger(db, 'ledger-1', 'store-1')).resolves.toBeNull();
  });
});
