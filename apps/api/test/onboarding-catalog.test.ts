import { describe, expect, it } from 'vitest';
import { ADMIN_GUIDE, ONBOARDING_VERSION, TEACHER_GUIDE } from '@taiyue/shared';
import { onboardingEvidenceIds } from '../src/routes/onboarding';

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

  it('keeps operational verification distinct from content review', () => {
    const actionSteps = [...TEACHER_GUIDE, ...ADMIN_GUIDE].filter((step) => step.kind === 'action');
    expect(actionSteps.every((step) => onboardingEvidenceIds.has(step.id))).toBe(true);
    expect(ADMIN_GUIDE.filter((step) => step.kind === 'read').length).toBeGreaterThan(0);
  });
});
