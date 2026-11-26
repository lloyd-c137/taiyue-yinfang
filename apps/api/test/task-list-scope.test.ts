import { describe, expect, it } from 'vitest';
import { type Actor } from '../src/lib/core';
import { buildTaskListQuery } from '../src/services/tasks';

const actor: Actor = { id: 'teacher-1', role: 'TEACHER', displayName: '验收老师', storeId: 'store-1', mustChangePassword: false, sessionId: 'session-1' };

describe('task list authorization and bounds', () => {
  it('applies teacher class scope before filtering and pagination', () => {
    const { sql, args } = buildTaskListQuery('store-1', actor, {
      studentId: 'student-1', status: 'QUEUED,READY', q: 'TY-1', cancelRequested: '1', limit: '-1',
    });
    expect(sql.indexOf('t.student_id IN (SELECT DISTINCT student.id')).toBeLessThan(sql.indexOf('ORDER BY'));
    expect(sql).toContain('c.store_id=teacher.store_id');
    expect(sql).toContain('student.store_id=c.store_id');
    expect(sql.endsWith('LIMIT ?')).toBe(true);
    expect(args).toEqual(['store-1', 'teacher-1', 'student-1', 'QUEUED', 'READY', '%TY-1%', '%TY-1%', 'ty-1%', 1]);
  });

  it('keeps administrator queries store-scoped and clamps oversized limits', () => {
    const admin = { ...actor, id: 'admin-1', role: 'ADMIN' as const };
    const { sql, args } = buildTaskListQuery('store-1', admin, { limit: '999999' });
    expect(sql).toContain('WHERE t.store_id=?');
    expect(sql).not.toContain('class_members');
    expect(args).toEqual(['store-1', 200]);
  });

  it('uses a bounded default for malformed limits', () => {
    const { args } = buildTaskListQuery('store-1', actor, { limit: '2.5' });
    expect(args.at(-1)).toBe(100);
  });
});
