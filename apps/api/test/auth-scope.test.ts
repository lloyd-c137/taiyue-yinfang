import { describe, expect, it } from 'vitest';
import { assertCanActOnStudent, loadSession, roleCanAccess } from '../src/lib/auth';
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

describe('TECH administrator permissions', () => {
  it('grants TECH every ADMIN-protected operation without granting teacher-only operations', () => {
    expect(roleCanAccess('TECH', ['ADMIN'])).toBe(true);
    expect(roleCanAccess('TECH', ['TEACHER', 'ADMIN'])).toBe(true);
    expect(roleCanAccess('TECH', ['TEACHER'])).toBe(false);
    expect(roleCanAccess('ADMIN', ['TECH'])).toBe(false);
    expect(roleCanAccess('TEACHER', ['ADMIN'])).toBe(false);
  });
});

describe('session store scope', () => {
  const storeSession = {
    id: 'session-hash', user_id: 'admin-2', last_seen_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 60_000).toISOString(), role: 'ADMIN' as const,
    display_name: 'Other Store Admin', store_id: 'store-2', status: 'ACTIVE', must_change_password: 0,
  };
  function envFor(storeId: string) {
    const DB = {
      prepare(sql: string) {
        return { bind(...args: unknown[]) { return {
          async first() {
            expect(sql).toContain('u.store_id=?');
            expect(args).toEqual([expect.any(String), storeId]);
            return storeSession.store_id === storeId ? storeSession : null;
          },
          async run() { return { success: true }; },
        }; } };
      },
    };
    return { DB, STORE_ID: storeId } as any;
  }

  it('does not load a session from a different store runtime', async () => {
    await expect(loadSession(envFor('store-1'), 'test-session-token')).resolves.toBeNull();
  });

  it('loads the session when its store matches the current runtime', async () => {
    await expect(loadSession(envFor('store-2'), 'test-session-token')).resolves.toMatchObject({
      user_id: 'admin-2', store_id: 'store-2', role: 'ADMIN',
    });
  });
});
