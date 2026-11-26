import { describe, expect, it } from 'vitest';
import { isGuardFailure, type Actor } from '../src/lib/core';
import { appendCourseCredit } from '../src/services/course-ledger';

describe('course credit atomic follow-up writes', () => {
  it('recognizes SQLite guard failures regardless of spacing', () => {
    expect(isGuardFailure(new Error('CHECK constraint failed: x = 1'))).toBe(true);
    expect(isGuardFailure(new Error('CHECK constraint failed: x=1'))).toBe(true);
    expect(isGuardFailure(new Error('UNIQUE constraint failed: course_credit_ledger.idempotency_key'))).toBe(false);
  });

  it('commits attendance correction statements in the same package and ledger batch', async () => {
    const batches: any[][] = [];
    const db = {
      prepare(sql: string) {
        return {
          sql,
          bind(...args: unknown[]) {
            return {
              sql,
              args,
              first: async () => {
                if (sql.includes('FROM course_packages WHERE id=? AND store_id=?')) return {
                  id: 'package-1', store_id: 'store-1', student_id: 'student-1', status: 'ACTIVE', version: 4,
                  valid_from: '2026-01-01T00:00:00.000Z', expires_at: null,
                };
                if (sql.includes('SELECT id,package_id,kind,credits_delta,amount_cents,reason FROM course_credit_ledger WHERE idempotency_key=?')) return null;
                if (sql.includes('SELECT COALESCE(SUM(credits_delta),0) AS credits FROM course_credit_ledger')) return { credits: 2 };
                return null;
              },
            };
          },
        };
      },
      batch: async (statements: any[]) => { batches.push(statements); return []; },
    } as any;
    const actor: Actor = { id: 'admin-1', role: 'ADMIN', displayName: 'Admin', storeId: 'store-1', mustChangePassword: false, sessionId: 'session-1' };

    await appendCourseCredit(db, actor, {
      packageId: 'package-1', kind: 'ADJUSTMENT', creditsDelta: -1, reason: 'attendance correction',
      idempotencyKey: 'attendance-correction-key', onAppend: () => [db.prepare('UPDATE lesson_roster SET attendance_status=?').bind('PRESENT')],
    });

    expect(batches).toHaveLength(1);
    const sql = batches[0].map((statement) => statement.sql);
    expect(sql.some((statement) => statement.includes('UPDATE lesson_roster SET attendance_status=?'))).toBe(true);
    expect(sql.some((statement) => statement.includes('INSERT INTO course_credit_ledger'))).toBe(true);
    expect(sql.some((statement) => statement.includes('UPDATE course_packages SET version=version+1,updated_at=?'))).toBe(true);
  });
});
