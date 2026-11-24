import { describe, expect, it } from 'vitest';
import { listStoreAuditEvents } from '../src/services/audit';

describe('administrator audit store scope', () => {
  it('filters audit rows through the actor account store', async () => {
    const db = { prepare(sql: string) {
      expect(sql).toContain('JOIN users u ON u.id=a.actor_id');
      expect(sql).toContain('WHERE u.store_id=?');
      expect(sql).toContain('LIMIT 200');
      return { bind(...args: unknown[]) { expect(args).toEqual(['store-1']); return { all: async () => ({ results: [{ action: 'account.create' }] }) }; } };
    } } as any;
    await expect(listStoreAuditEvents(db, 'store-1')).resolves.toEqual([{ action: 'account.create' }]);
  });
});
