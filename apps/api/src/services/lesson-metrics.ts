export type LessonMetricCounts = {
  completedSessions: number; present: number; makeup: number; absent: number; excused: number;
  noValidCredits: number; consumedCredits: number; policyBilledNonAttendanceCredits: number; pendingCreditOutcomes: number;
};

export function lessonMetricRates(counts: LessonMetricCounts) {
  const attendanceDenominator = counts.present + counts.makeup + counts.absent;
  const creditDenominator = counts.consumedCredits + counts.noValidCredits;
  const attended = counts.present + counts.makeup;
  return {
    attendanceDenominator,
    attended,
    attendanceRate: attendanceDenominator ? attended / attendanceDenominator : null,
    creditDecisionCount: creditDenominator,
    creditCoverageRate: creditDenominator ? counts.consumedCredits / creditDenominator : null,
  };
}

export function summarizeTeacherEfficiency(rows: { durationSeconds: number | null; rosterSize: number | null; failed: boolean }[]) {
  const completed = rows.filter((row) => row.durationSeconds != null && Number.isFinite(row.durationSeconds) && row.durationSeconds >= 0);
  const times = completed.map((row) => Number(row.durationSeconds)).sort((a, b) => a - b);
  const middle = Math.floor(times.length / 2);
  const median = times.length ? (times.length % 2 ? times[middle] : (times[middle - 1] + times[middle]) / 2) : null;
  const roster = completed.map((row) => row.rosterSize).filter((value): value is number => value != null && Number.isFinite(value));
  const failedFlows = rows.filter((row) => row.failed).length;
  return { startedFlows: rows.length, completedFlows: completed.length, failedFlows,
    completionRate: rows.length ? completed.length / rows.length : null,
    failureRate: rows.length ? failedFlows / rows.length : null,
    medianDurationSeconds: median == null ? null : Math.round(median),
    averageRosterSize: roster.length ? Math.round(roster.reduce((sum, value) => sum + value, 0) / roster.length * 10) / 10 : null };
}
