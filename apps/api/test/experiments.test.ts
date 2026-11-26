import { describe, expect, it } from 'vitest';
import { assignExperimentVariants, summarizeExperimentFlows } from '../src/services/experiments';

describe('classroom experiment assignment', () => {
  it('keeps assignments stable regardless of request order and balances cohorts', () => {
    const classes = ['class-a', 'class-b', 'class-c', 'class-d', 'class-e'];
    const first = assignExperimentVariants(classes, 'experiment-1');
    const retry = assignExperimentVariants([...classes].reverse(), 'experiment-1');
    expect(first).toEqual(retry);
    expect(first.filter((row) => row.variant === 'STANDARD')).toHaveLength(3);
    expect(first.filter((row) => row.variant === 'COMPACT')).toHaveLength(2);
  });

  it('summarizes exposed flows without treating missing completions as successful', () => {
    const metrics = summarizeExperimentFlows([
      { variant: 'STANDARD', durationSeconds: 42, failed: false, opened: true, attendanceSaved: true },
      { variant: 'STANDARD', durationSeconds: null, failed: true, opened: true, attendanceSaved: false },
      { variant: 'COMPACT', durationSeconds: 30, failed: false, opened: true, attendanceSaved: true },
    ]);
    expect(metrics[0]).toMatchObject({ exposures: 2, startedFlows: 2, completedFlows: 1, failedFlows: 1, attendanceSavedFlows: 1, completionRate: 0.5, failureRate: 0.5, medianDurationSeconds: 42 });
    expect(metrics[1]).toMatchObject({ exposures: 1, startedFlows: 1, completedFlows: 1, failedFlows: 0, completionRate: 1, failureRate: 0, medianDurationSeconds: 30 });
  });
});
