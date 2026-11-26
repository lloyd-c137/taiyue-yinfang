export type ExperimentVariant = 'STANDARD' | 'COMPACT';

function stableHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Persisted class-level cohorts avoid student-level spillover between classmates. */
export function assignExperimentVariants(classIds: string[], seed: string) {
  const ordered = [...new Set(classIds)].sort((left, right) => {
    const delta = stableHash(`${seed}:${left}`) - stableHash(`${seed}:${right}`);
    return delta || left.localeCompare(right);
  });
  return ordered.map((classId, index) => ({ classId, variant: index % 2 === 0 ? 'STANDARD' as const : 'COMPACT' as const }));
}

export function summarizeExperimentFlows(rows: { variant: ExperimentVariant; durationSeconds: number | null; failed: boolean; opened: boolean; attendanceSaved: boolean }[]) {
  return (['STANDARD', 'COMPACT'] as const).map((variant) => {
    const cohort = rows.filter((row) => row.variant === variant);
    const opened = cohort.filter((row) => row.opened).length;
    const completed = cohort.filter((row) => row.durationSeconds != null && Number.isFinite(row.durationSeconds) && row.durationSeconds >= 0);
    const times = completed.map((row) => Number(row.durationSeconds)).sort((left, right) => left - right);
    const middle = Math.floor(times.length / 2);
    const median = times.length ? (times.length % 2 ? times[middle] : (times[middle - 1] + times[middle]) / 2) : null;
    return {
      variant,
      exposures: cohort.length,
      startedFlows: opened,
      completedFlows: completed.length,
      failedFlows: cohort.filter((row) => row.failed).length,
      attendanceSavedFlows: cohort.filter((row) => row.attendanceSaved).length,
      completionRate: opened ? completed.length / opened : null,
      failureRate: cohort.length ? cohort.filter((row) => row.failed).length / cohort.length : null,
      medianDurationSeconds: median == null ? null : Math.round(median),
    };
  });
}
