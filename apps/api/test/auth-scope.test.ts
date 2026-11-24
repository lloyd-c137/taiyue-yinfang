import { describe, expect, it } from 'vitest';
import { assertCanActOnStudent } from '../src/lib/auth';
import { ApiError, type Actor } from '../src/lib/core';

function fakeDb(visibleStudentIds: string[] = [], adminStudentInStore = true) {
  return {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            async all() {
              expect(sql).toContain("s.member_role='STUDENT'");
              expect(sql).toContain("t.member_role='TEACHER'");
              expect(sql).toContain('JOIN classes c ON c.id=t.class_id AND c.store_id=teacher.store_id');
              expect(sql).toContain('student.store_id=c.store_id');
              return { results: visibleStudentIds.map((user_id) => ({ user_id })) };
            },
            async first() {
              expect(sql).toContain("role='STUDENT'");
              expect(sql).toContain('store_id=?');
              expect(args).toEqual(['student-1', 'store-1']);
              return adminStudentInStore ? { id: 'student-1' } : null;
            },
          };
        },
      };
    },
  } as any;
}

const teacher: Actor = { id: 'teacher-1', role: 'TEACHER', displayName: 'Teacher', storeId: 'store-1', mustChangePassword: false, sessionId: 'session-1' };
const admin: Actor = { ...teacher, id: 'admin-1', role: 'ADMIN' };

describe('student object scope', () => {
  it('allows a teacher to act on a student in an assigned class', async () => {
    await expect(assertCanActOnStudent(fakeDb(['student-1']), teacher, 'student-1')).resolves.toBeUndefined();
  });

  it('denies a teacher a student outside assigned classes', async () => {
    await expect(assertCanActOnStudent(fakeDb(['student-2']), teacher, 'student-1'))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('denies an administrator a student from another store', async () => {
    await expect(assertCanActOnStudent(fakeDb([], false), admin, 'student-1'))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });
});
