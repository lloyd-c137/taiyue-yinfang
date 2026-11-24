import { describe, expect, it } from 'vitest';
import { acknowledgeGatewayCommandStmt, pendingGatewayCommands, revokeGatewayStmt } from '../src/services/gateway';

describe('gateway command acknowledgement scope', () => {
  it('binds an acknowledgement to the authenticated gateway identity', () => {
    const db = { prepare(sql: string) {
      expect(sql).toContain('WHERE id=? AND gateway_id=? AND store_id=?');
      return { bind(...args: unknown[]) {
        expect(args[0]).toBe('FAILED');
        expect(args[2]).toBe('DEVICE_ERROR');
        expect(args.slice(3)).toEqual(['command-1', 'gateway-1', 'store-1']);
        return { sql, args };
      } };
    } } as any;
    const statement = acknowledgeGatewayCommandStmt(db, 'gateway-1', 'command-1', 'store-1', false, 'DEVICE_ERROR') as any;
    expect(statement.sql).toContain('store_id=?');
  });

  it('only selects pending commands for the current store', async () => {
    const db = { prepare(sql: string) {
      expect(sql).toContain('WHERE store_id=? AND (status=');
      return { bind(...args: unknown[]) {
        expect(args).toEqual(['store-1', '2026-11-24T00:00:00.000Z']);
        return { all: async () => ({ results: [{ id: 'command-1' }] }) };
      } };
    } } as any;
    await expect(pendingGatewayCommands(db, 'store-1', '2026-11-24T00:00:00.000Z')).resolves.toEqual([{ id: 'command-1' }]);
  });

  it('binds gateway revocation to the administrator store', () => {
    const db = { prepare(sql: string) {
      expect(sql).toContain('WHERE id=? AND store_id=?');
      return { bind(...args: unknown[]) { expect(args.slice(1)).toEqual(['gateway-1', 'store-1']); return { sql, args }; } };
    } } as any;
    const statement = revokeGatewayStmt(db, 'gateway-1', 'store-1') as any;
    expect(statement.sql).toContain('store_id=?');
  });
});
