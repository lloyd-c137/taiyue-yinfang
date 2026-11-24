import { describe, expect, it } from 'vitest';
import { buildDiagnosticLogFilter } from '../src/services/diagnostics';
import { writeDiagnosticLog } from '../src/lib/core';

describe('technical diagnostics store scope', () => {
  it('always binds the configured store before optional log filters', () => {
    const result = buildDiagnosticLogFilter('store-1', { level: 'ERROR', service: 'gateway', query: 'failed_%' });
    expect(result.where).toContain('store_id=?');
    expect(result.where).toContain("service IN ('gateway','tech','node-connector')");
    expect(result.where).toContain("level='ERROR'");
    expect(result.where).toContain('service=?');
    expect(result.args).toEqual(['store-1', 'gateway', '%failed\\_\\%%', '%failed\\_\\%%', '%failed\\_\\%%', '%failed\\_\\%%', '%failed\\_\\%%', '%failed\\_\\%%']);
  });

  it('does not allow an arbitrary service filter to widen log visibility', () => {
    const result = buildDiagnosticLogFilter('store-1', { level: 'ALL', service: 'api' });
    expect(result.where).toContain('store_id=?');
    expect(result.where).toContain("service IN ('gateway','tech','node-connector')");
    expect(result.where).not.toContain('service=?');
    expect(result.args).toEqual(['store-1']);
  });

  it('persists store ownership with each new diagnostic row', async () => {
    const db = { prepare(sql: string) {
      expect(sql).toContain('(id, store_id, level, service, event,');
      return { bind(...args: unknown[]) { expect(args[1]).toBe('store-1'); return { run: async () => ({ success: true }) }; } };
    } } as any;
    await expect(writeDiagnosticLog(db, { level: 'ERROR', service: 'gateway', storeId: 'store-1', event: 'test' })).resolves.toBeUndefined();
  });
});
