import { describe, expect, it } from 'vitest';
import { listAdminAccounts, listStoreClasses, replaceAccountMemberships, validateActiveStoreClasses } from '../src/services/accounts';

describe('administrator account membership tenant scope', () => {
  it('accepts only active classes from the current store and deduplicates repeated IDs', async () => {
    const db = { prepare(sql: string) { return { bind: (...args: unknown[]) => {
      expect(sql).toContain("WHERE store_id=? AND status='ACTIVE'");
      expect(args).toEqual(['store-1', 'class-a']);
      return { all: async () => ({ results: [{ id: 'class-a' }] }) };
    } }; } } as any;
    await expect(validateActiveStoreClasses(db, 'store-1', ['class-a', 'class-a'])).resolves.toEqual(['class-a']);
  });

  it('rejects a missing, inactive, or foreign-store class instead of silently skipping membership', async () => {
    const db = { prepare() { return { bind: () => ({ all: async () => ({ results: [] }) }) }; } } as any;
    await expect(validateActiveStoreClasses(db, 'store-1', ['class-foreign'])).rejects.toMatchObject({
      status: 400, code: 'ACCOUNT_CLASS_INVALID',
    });
  });

  it('only returns class names and IDs from the account store', async () => {
    let query = '';
    const db = { prepare(sql: string) { query = sql; return { bind: (...args: unknown[]) => {
      expect(args).toEqual(['store-1']);
      return { all: async () => ({ results: [{ id: 'teacher-1', classIds: 'class-local', classes: '本店班级' }] }) };
    } }; } } as any;

    await expect(listAdminAccounts(db, 'store-1', '')).resolves.toMatchObject([
      { id: 'teacher-1', classIds: ['class-local'], classes: '本店班级' },
    ]);
    expect(query.match(/JOIN classes cl ON cl\.id=m\.class_id AND cl\.store_id=u\.store_id/g)).toHaveLength(2);
  });

  it('counts only same-store students and resolves only same-store teacher names in class lists', async () => {
    const db = { prepare(sql: string) { return { bind: (...args: unknown[]) => {
      expect(args).toEqual(['store-1']);
      expect(sql).toContain("s.store_id=c.store_id AND s.role='STUDENT'");
      expect(sql).toContain('u.store_id=c.store_id');
      return { all: async () => ({ results: [] }) };
    } }; } } as any;
    await expect(listStoreClasses(db, 'store-1', 'admin-1', true)).resolves.toEqual([]);
  });

  it('only reads, deletes, and closes membership history for classes in the account store', async () => {
    const reads: Array<{ sql: string; args: unknown[] }> = [];
    const writes: Array<{ sql: string; args: unknown[] }> = [];
    const db = { prepare(sql: string) { return { bind: (...args: unknown[]) => ({ sql, args }) }; },
      batch: async () => [] } as any;
    db.prepare = (sql: string) => ({ bind: (...args: unknown[]) => {
      if (sql.startsWith('SELECT')) {
        reads.push({ sql, args });
        if (sql.includes('status=\'ACTIVE\'')) return { all: async () => ({ results: [{ id: 'class-new' }] }) };
        return { all: async () => ({ results: [{ class_id: 'class-old', member_role: 'STUDENT' }] }) };
      }
      writes.push({ sql, args });
      return { sql, args };
    } });

    await replaceAccountMemberships(db, { storeId: 'store-1', actorId: 'admin-1', userId: 'student-1',
      role: 'STUDENT', classIds: ['class-new'], timestamp: '2026-11-24T00:00:00.000Z' });

    expect(reads).toHaveLength(2);
    expect(reads[0].sql).toContain("WHERE store_id=? AND status='ACTIVE'");
    expect(reads[0].args).toEqual(['store-1', 'class-new']);
    expect(reads[1].sql).toContain('JOIN classes c ON c.id=m.class_id');
    expect(reads[1].sql).toContain('c.store_id=?');
    expect(reads[1].args).toEqual(['student-1', 'store-1']);
    expect(writes[0].sql).toContain('INSERT INTO guard_fail');
    expect(writes[0].args).toEqual(['class-new', 'store-1']);
    expect(writes[1].sql).toContain('class_id IN (SELECT id FROM classes WHERE store_id=?)');
    expect(writes[1].args).toEqual(['student-1', 'store-1']);
    const historyClose = writes.find((write) => write.sql.startsWith('UPDATE class_membership_history'));
    expect(historyClose?.sql).toContain('WHERE store_id=? AND class_id=?');
    expect(historyClose?.args).toEqual(['2026-11-24T00:00:00.000Z', 'store-1', 'class-old', 'student-1', 'STUDENT']);
    const historyInsert = writes.find((write) => write.sql.startsWith('INSERT INTO class_membership_history'));
    expect(historyInsert?.sql).toContain('WHERE store_id=? AND class_id=? AND user_id=?');
    expect(historyInsert?.sql).toContain("status='ACTIVE'");
    expect(historyInsert?.args).toContain('store-1');
    expect(historyInsert?.args).toHaveLength(14);
  });

  it('closes local class history when an account becomes an administrator', async () => {
    const writes: Array<{ sql: string; args: unknown[] }> = [];
    const db = { prepare(sql: string) { return { bind: (...args: unknown[]) => {
      if (sql.startsWith('SELECT')) return { all: async () => ({ results: [{ class_id: 'class-old', member_role: 'STUDENT' }] }) };
      writes.push({ sql, args }); return { sql, args };
    } }; } } as any;
    await replaceAccountMemberships(db, { storeId: 'store-1', actorId: 'admin-1', userId: 'student-1',
      role: 'ADMIN', classIds: ['class-old'], timestamp: '2026-11-24T00:00:00.000Z' });
    expect(writes.some((write) => write.sql.startsWith('INSERT INTO class_members'))).toBe(false);
    expect(writes.some((write) => write.sql.startsWith('INSERT INTO class_membership_history'))).toBe(false);
    expect(writes.some((write) => write.sql.startsWith('UPDATE class_membership_history'))).toBe(true);
  });
});
