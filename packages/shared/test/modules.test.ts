import { describe, expect, it } from 'vitest';
import { computeModuleImpact, DEFAULT_MODULES, MODULE_PRESETS, normalizeModules } from '../src/modules';

describe('module flags and dependency governance', () => {
  it('enforces hard dependency: classroomExperiment cannot stay enabled when schedule is off', () => {
    const normalized = normalizeModules({ schedule: false, classroomExperiment: true });
    expect(normalized.schedule).toBe(false);
    expect(normalized.classroomExperiment).toBe(false);

    const enabled = normalizeModules({ schedule: true, classroomExperiment: true });
    expect(enabled.classroomExperiment).toBe(true);
  });

  it('syncs autoPrint from printMode when autoPrint is not explicitly set', () => {
    expect(normalizeModules(undefined, 'AUTO').autoPrint).toBe(true);
    expect(normalizeModules(undefined, 'MANUAL').autoPrint).toBe(false);
  });

  it('computes cascade and warnings when turning off schedule or points', () => {
    const prev = { ...DEFAULT_MODULES, schedule: true, classroomExperiment: true, coursePackages: true };
    const impact = computeModuleImpact(prev, { schedule: false });
    expect(impact.resolved.classroomExperiment).toBe(false);
    expect(impact.cascadedOff).toEqual(['classroomExperiment']);
    expect(impact.warnings.length).toBeGreaterThanOrEqual(2);

    const stickerImpact = computeModuleImpact(DEFAULT_MODULES, { points: false });
    expect(stickerImpact.resolved.points).toBe(false);
    expect(stickerImpact.warnings.some((w) => w.includes('贴纸'))).toBe(true);
  });

  it('keeps all presets valid after normalization', () => {
    for (const preset of MODULE_PRESETS) {
      expect(normalizeModules(preset.modules)).toEqual(preset.modules);
    }
  });
});
