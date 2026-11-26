import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ADMIN_GUIDE, ONBOARDING_VERSION, onboardingStepsForOperation, TEACHER_GUIDE } from '@taiyue/shared';
import { onboardingEvidenceIds } from '../src/routes/onboarding';

const readWebPages = (paths: string[]) => paths.map((path) => readFileSync(resolve(process.cwd(), '../web/src/pages', path), 'utf8')).join('\n');
const pageTargets = (source: string) => new Set([...source.matchAll(/\b(?:data-)?tour="([a-z][a-z-]+)"/g)].map(([, target]) => target));
const adminIndex = readWebPages(['admin/index.tsx']);
const peoplePage = adminIndex.slice(adminIndex.indexOf('function People()'), adminIndex.indexOf('function AddPerson('));
const teacherTargets = pageTargets(readWebPages(['teacher/index.tsx', 'shared/LearningCenter.tsx']));
const adminTargets = pageTargets(readWebPages([
  'admin/index.tsx',
  'admin/ScheduleAdmin.tsx',
  'admin/CoursePackages.tsx',
  'admin/Followups.tsx',
  'shared/LearningCenter.tsx',
]));

describe('role-specific onboarding catalog', () => {
  it('covers the 18 required teacher tasks without student login', () => {
    expect(ONBOARDING_VERSION).toBe(2);
    expect(TEACHER_GUIDE).toHaveLength(18);
    expect(new Set(TEACHER_GUIDE.map((step) => step.id)).size).toBe(18);
    expect(TEACHER_GUIDE.every((step) => step.path.startsWith('/t'))).toBe(true);
    expect(TEACHER_GUIDE.filter((step) => step.kind === 'action').length).toBeGreaterThan(0);
  });

  it('covers the 26 required administrator tasks on administrator routes', () => {
    expect(ADMIN_GUIDE).toHaveLength(26);
    expect(new Set(ADMIN_GUIDE.map((step) => step.id)).size).toBe(26);
    expect(ADMIN_GUIDE.every((step) => step.path.startsWith('/a'))).toBe(true);
  });

  it('anchors every guide step to a stable page target for spotlight positioning', () => {
    expect([...TEACHER_GUIDE, ...ADMIN_GUIDE].every((step) => /^[a-z][a-z-]+$/.test(step.target ?? ''))).toBe(true);
  });

  it('maps every teacher and administrator step to a rendered page anchor', () => {
    expect(TEACHER_GUIDE.filter((step) => !teacherTargets.has(step.target ?? '')).map((step) => step.id)).toEqual([]);
    expect(ADMIN_GUIDE.filter((step) => !adminTargets.has(step.target ?? '')).map((step) => step.id)).toEqual([]);
  });

  it('keeps the account-creation spotlight on the always-visible people toolbar', () => {
    expect(peoplePage).toContain('从表格导入学生');
    expect(peoplePage).toContain('加一个人');
    expect(pageTargets(peoplePage).has('admin-people')).toBe(true);
  });

  it('keeps operational verification distinct from content review', () => {
    const actionSteps = [...TEACHER_GUIDE, ...ADMIN_GUIDE].filter((step) => step.kind === 'action');
    expect(actionSteps.every((step) => onboardingEvidenceIds.has(step.id))).toBe(true);
    expect(ADMIN_GUIDE.filter((step) => step.kind === 'read').length).toBeGreaterThan(0);
  });

  it('automatically matches successful requests to only the lesson they demonstrate', () => {
    expect(onboardingStepsForOperation('TEACHER', 'POST', '/teacher/sessions/s1/attendance', {})).toEqual(['teacher-attendance']);
    expect(onboardingStepsForOperation('TEACHER', 'POST', '/points/grants', { studentIds: ['a', 'b'] })).toEqual(['teacher-batch-points']);
    expect(onboardingStepsForOperation('TEACHER', 'POST', '/points/grants', { studentIds: ['a'] })).toEqual(['teacher-extra-points', 'teacher-single-points']);
    expect(onboardingStepsForOperation('TEACHER', 'POST', '/wishlist', {})).toEqual(['teacher-favorite']);
    expect(onboardingStepsForOperation('TEACHER', 'POST', '/wishlist/w1/goal', {})).toEqual(['teacher-goal']);
    expect(onboardingStepsForOperation('TEACHER', 'POST', '/tasks', { baseDesignId: 'd1' })).toEqual(['teacher-redemption', 'teacher-seal-design']);
    expect(onboardingStepsForOperation('TEACHER', 'POST', '/tasks/t1/issues', {})).toEqual(['teacher-cancel-issue']);
    expect(onboardingStepsForOperation('TEACHER', 'POST', '/tasks/t1/cancel', {})).toEqual(['teacher-cancel-issue']);
    expect(onboardingStepsForOperation('TEACHER', 'POST', '/tasks/pickups/confirm', {})).toEqual(['teacher-handoff']);
    expect(onboardingStepsForOperation('ADMIN', 'PUT', '/admin/settings', {})).toEqual(['admin-settings']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/admin/accounts', { role: 'TEACHER' })).toEqual(['admin-teacher-account']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/admin/accounts', { role: 'STUDENT' })).toEqual(['admin-student-create']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/admin/accounts/import', {}, { created: [{ login: 's1' }] })).toEqual(['admin-student-import']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/admin/accounts/import', {}, { created: [] })).toEqual([]);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/admin/classes', {})).toEqual(['admin-classes']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/admin/schedule-rules', { classId: 'c1' })).toEqual(['admin-class-schedule']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/admin/schedule-rules', { studentId: 's1' })).toEqual(['admin-student-schedule']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/admin/courses/packages', {})).toEqual(['admin-packages']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/admin/courses/packages/p1/entries', { kind: 'REFUND' })).toEqual(['admin-credit-correction']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/points/grants', { studentIds: ['s1'] })).toEqual(['admin-points-rules']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/admin/models/m1/file', undefined, {})).toEqual(['admin-catalog']);
    expect(onboardingStepsForOperation('ADMIN', 'PUT', '/admin/pricing', {})).toEqual(['admin-pricing']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/admin/printers', {})).toEqual(['admin-printers']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/admin/tasks/t1/resolve', {})).toEqual(['admin-print-issue']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/tasks/pickups/confirm', {})).toEqual(['admin-delivery']);
    expect(onboardingStepsForOperation('ADMIN', 'POST', '/admin/followups', {})).toEqual(['admin-student-followup']);
    expect(onboardingStepsForOperation('ADMIN', 'GET', '/admin/analytics/export?type=classes')).toEqual(['admin-data-export']);
    expect(onboardingStepsForOperation(null, 'POST', '/admin/classes', {})).toEqual([]);
  });
});
