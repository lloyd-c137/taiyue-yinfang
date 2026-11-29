import { describe, expect, it } from 'vitest';
import { attendanceRate, computeExperimentSummary, effectiveCreditRate } from '../src/services/experiment-logs';

describe('poster A/B experiment metrics & DID', () => {
  it('computes effective credit rate and attendance rate safely', () => {
    expect(effectiveCreditRate(80, 20, 45)).toBe(0.45);
    expect(effectiveCreditRate(0, 0, 10)).toBeNull();
    expect(attendanceRate(40, 34)).toBe(0.85);
    expect(attendanceRate(0, 0)).toBeNull();
  });

  it('computes baseline balance, DID net change (+5pp threshold), and excludes voided rows', () => {
    const summary = computeExperimentSummary(
      [
        // A group baseline: 40 / (80+20) = 40%
        { kind: 'BASELINE', groupCode: 'A', phase: 'BASELINE', openingCredits: 80, addedCredits: 20, consumedCredits: 40, scheduledAttendances: 50, actualAttendances: 40 },
        // B group baseline: 42 / (80+20) = 42% (diff 2pp <= 5pp -> balanced)
        { kind: 'BASELINE', groupCode: 'B', phase: 'BASELINE', openingCredits: 80, addedCredits: 20, consumedCredits: 42, scheduledAttendances: 50, actualAttendances: 41 },
        // A group intervention: 50 / (60+40) = 50% (+10pp)
        { kind: 'PERIOD_CREDIT', groupCode: 'A', phase: 'INTERVENTION', openingCredits: 60, addedCredits: 40, consumedCredits: 50, scheduledAttendances: 50, actualAttendances: 45 },
        // B group intervention: 45 / (60+40) = 45% (+3pp) -> DID = +10 - +3 = +7pp (>= 5pp)
        { kind: 'PERIOD_CREDIT', groupCode: 'B', phase: 'INTERVENTION', openingCredits: 60, addedCredits: 40, consumedCredits: 45, scheduledAttendances: 50, actualAttendances: 42 },
        // Voided row should be ignored
        { kind: 'PERIOD_CREDIT', groupCode: 'B', phase: 'INTERVENTION', openingCredits: 0, addedCredits: 100, consumedCredits: 100, scheduledAttendances: 10, actualAttendances: 10, voidedAt: '2026-11-29T00:00:00Z' },
        // Guardrails
        { kind: 'GUARDRAIL', groupCode: 'A', phase: 'INTERVENTION', openingCredits: 0, addedCredits: 0, consumedCredits: 0, scheduledAttendances: 0, actualAttendances: 0, posterIntact: 1, teacherExtraMinutes: 3, workloadScore: 2, rewardCostCents: 1500, complaintCount: 0 },
        { kind: 'GUARDRAIL', groupCode: 'B', phase: 'INTERVENTION', openingCredits: 0, addedCredits: 0, consumedCredits: 0, scheduledAttendances: 0, actualAttendances: 0, noContamination: 1, teacherExtraMinutes: 1, workloadScore: 1, rewardCostCents: 0, complaintCount: 0 },
      ],
      [
        { groupCode: 'A', phase: 'INTERVENTION', studentKey: 's1', eventType: 'poster_ask', attributionSource: 'POSTER' },
        { groupCode: 'A', phase: 'INTERVENTION', studentKey: 's2', eventType: 'interest_express', attributionSource: 'UNKNOWN' },
        { groupCode: 'A', phase: 'INTERVENTION', studentKey: 's3', eventType: 'complaint_feedback', attributionSource: 'UNKNOWN', voidedAt: '2026-11-29T00:00:00Z' },
      ],
      [
        { groupCode: 'A', status: 'LOCKED' },
        { groupCode: 'A', status: 'LOCKED' },
        { groupCode: 'B', status: 'LOCKED' },
        { groupCode: 'B', status: 'DROPPED' },
      ],
    );

    expect(summary.participants).toEqual({ a: 2, b: 1, total: 3 });
    expect(summary.baselineBalance.balanced).toBe(true);
    expect(summary.baselineBalance.creditRateDiffPp).toBe(2);
    expect(summary.groups.A.creditDeltaPp).toBe(10);
    expect(summary.groups.B.creditDeltaPp).toBe(3);
    expect(summary.did.creditRateNetPp).toBe(7);
    expect(summary.did.meetsThreshold).toBe(true);
    expect(summary.groups.A.events.total).toBe(2);
    expect(summary.guardrails.avgExtraMinutes).toBe(2);
    expect(summary.guardrails.complianceRate).toBe(100);
    expect(summary.guardrails.totalRewardCostCents).toBe(1500);
  });

  it('aggregates multiple control groups (B + B2) against treatment group A for DID and per-group stats', () => {
    const summary = computeExperimentSummary(
      [
        { kind: 'BASELINE', groupCode: 'A', phase: 'BASELINE', openingCredits: 100, addedCredits: 0, consumedCredits: 40, scheduledAttendances: 20, actualAttendances: 16 },
        { kind: 'BASELINE', groupCode: 'B', phase: 'BASELINE', openingCredits: 50, addedCredits: 0, consumedCredits: 20, scheduledAttendances: 10, actualAttendances: 8 },
        { kind: 'BASELINE', groupCode: 'B2', phase: 'BASELINE', openingCredits: 50, addedCredits: 0, consumedCredits: 20, scheduledAttendances: 10, actualAttendances: 8 },
        { kind: 'PERIOD_CREDIT', groupCode: 'A', phase: 'INTERVENTION', openingCredits: 100, addedCredits: 0, consumedCredits: 52, scheduledAttendances: 20, actualAttendances: 18 },
        { kind: 'PERIOD_CREDIT', groupCode: 'B', phase: 'INTERVENTION', openingCredits: 50, addedCredits: 0, consumedCredits: 21, scheduledAttendances: 10, actualAttendances: 8 },
        { kind: 'PERIOD_CREDIT', groupCode: 'B2', phase: 'INTERVENTION', openingCredits: 50, addedCredits: 0, consumedCredits: 23, scheduledAttendances: 10, actualAttendances: 9 },
      ],
      [],
      [
        { groupCode: 'A', status: 'LOCKED' },
        { groupCode: 'B', status: 'LOCKED' },
        { groupCode: 'B2', status: 'LOCKED' },
      ],
      [
        { groupCode: 'A', groupRole: 'TREATMENT' },
        { groupCode: 'B', groupRole: 'CONTROL' },
        { groupCode: 'B2', groupRole: 'CONTROL' },
      ],
    );

    expect(summary.participants).toEqual({ a: 1, b: 2, total: 3 });
    expect(summary.groupList.map((g) => g.groupCode)).toEqual(['A', 'B', 'B2']);
    expect(summary.groupsByCode.B.creditDeltaPp).toBe(2);
    expect(summary.groupsByCode.B2.creditDeltaPp).toBe(6);
    // Aggregated control: (21+23)/100 = 44% vs baseline 40% => +4pp; A = +12pp => DID = +8pp
    expect(summary.groups.B.creditDeltaPp).toBe(4);
    expect(summary.did.creditRateNetPp).toBe(8);
    expect(summary.did.meetsThreshold).toBe(true);
  });
});
