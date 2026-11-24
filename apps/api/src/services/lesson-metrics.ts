export type LessonMetricCounts = {
  completedSessions: number; present: number; makeup: number; absent: number; excused: number;
  noValidCredits: number; consumedCredits: number; pendingCreditOutcomes: number;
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
