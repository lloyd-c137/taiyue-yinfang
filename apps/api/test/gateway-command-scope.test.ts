import { describe, expect, it } from 'vitest';
import { acknowledgeGatewayCommandStmt, revokeGatewayStmt } from '../src/services/gateway';

describe('gateway command acknowledgement scope', () => {
  it('binds an acknowledgement to the authenticated gateway identity', () => {
    const db = { prepare(sql: string) {
      expect(sql).toContain('WHERE id=? AND gateway_id=?');
      return { bind(...args: unknown[]) {
        expect(args[0]).toBe('FAILED');
        expect(args[2]).toBe('DEVICE_ERROR');
        expect(args.slice(3)).toEqual(['command-1', 'gateway-1']);
        return { sql, args };
      } };
    } } as any;
    const statement = acknowledgeGatewayCommandStmt(db, 'gateway-1', 'command-1', false, 'DEVICE_ERROR') as any;
    expect(statement.sql).toContain('gateway_id=?');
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
