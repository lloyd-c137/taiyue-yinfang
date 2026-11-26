import { describe, expect, it } from 'vitest';
import { currentStoreClasses, membershipHistory, teacherPointHistory, walletPointHistory } from '../src/services/profile';
import { classmateModelCounts, shopModelOutcomes } from '../src/services/shop-analytics';

function mockDb(assert: (sql: string, args: unknown[]) => void) {
  return { prepare(sql: string) {
    return { bind(...args: unknown[]) {
      assert(sql, args);
      return { all: async () => ({ results: [] }) };
    } };
  } } as any;
}

describe('profile point-history tenant scope', () => {
  it('only exposes a users current class memberships from their store', async () => {
    const db = mockDb((sql, args) => {
      expect(sql).toContain('c.store_id=?');
      expect(sql).toContain('m.user_id=?');
      expect(args).toEqual(['store-1', 'user-1', 'TEACHER']);
    });
    await expect(currentStoreClasses(db, 'store-1', 'user-1', 'TEACHER')).resolves.toEqual([]);
  });

  it('resolves historical class names only within the history row store', async () => {
    const db = mockDb((sql, args) => {
      expect(sql).toContain('c.store_id=h.store_id');
      expect(sql).toContain('h.store_id=?');
      expect(args).toEqual(['user-1', 'store-1', 'TEACHER']);
    });
    await expect(membershipHistory(db, 'store-1', 'user-1', 'TEACHER')).resolves.toEqual([]);
  });

  it('only resolves student wallet actor names from the same store', async () => {
    const db = mockDb((sql, args) => {
      expect(sql).toContain('u.id=l.actor_id AND u.store_id=?');
      expect(sql).toContain('WHERE l.user_id=?');
      expect(args).toEqual(['store-1', 'student-1']);
    });
    await expect(walletPointHistory(db, 'store-1', 'student-1')).resolves.toEqual([]);
  });

  it('limits teacher point activity to students in the administrator store', async () => {
    const db = mockDb((sql, args) => {
      expect(sql).toContain('JOIN users s ON s.id=l.user_id AND s.store_id=?');
      expect(sql).toContain('WHERE l.actor_id=?');
      expect(args).toEqual(['store-1', 'teacher-1']);
    });
    await expect(teacherPointHistory(db, 'store-1', 'teacher-1')).resolves.toEqual([]);
  });

  it('calculates shop model redemptions only from the selected store and period', async () => {
    const db = mockDb((sql, args) => {
      expect(sql.match(/store_id=\?/g)).toHaveLength(3);
      expect(args).toEqual(['store-1', '2026-11-01', '2026-11-24', 'store-1', '2026-11-01', '2026-11-24', 'store-1', '2026-11-01', '2026-11-24']);
    });
    await expect(shopModelOutcomes(db, 'store-1', '2026-11-01', '2026-11-24')).resolves.toEqual([]);
  });

  it('limits classmate model counts to the student and class store', async () => {
    const db = mockDb((sql, args) => {
      expect(sql).toContain('t.store_id=?');
      expect(sql).toContain('cl.store_id=?');
      expect(args).toEqual(['store-1', '2026-11-01', 'student-1', 'store-1', 'student-1']);
    });
    await expect(classmateModelCounts(db, 'store-1', 'student-1', '2026-11-01')).resolves.toEqual([]);
  });
});
