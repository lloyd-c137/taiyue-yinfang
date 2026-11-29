// 海报 A/B/多组实验核心指标计算（纯函数：有效消课率、基线平衡性检查、DID 双重差分）

export type GroupCode = string;
export type GroupRole = 'TREATMENT' | 'CONTROL';
export type ExperimentPhase = 'BASELINE' | 'INTERVENTION';

export interface CohortMetaInput {
  groupCode: GroupCode;
  groupRole: GroupRole;
}

export interface CreditSnapshotInput {
  kind: 'BASELINE' | 'PERIOD_CREDIT' | 'GUARDRAIL';
  groupCode: GroupCode;
  phase: ExperimentPhase;
  openingCredits: number;
  addedCredits: number;
  consumedCredits: number;
  scheduledAttendances: number;
  actualAttendances: number;
  avgGapDays?: number | null;
  posterIntact?: number | null;
  noContamination?: number | null;
  teacherExtraMinutes?: number | null;
  workloadScore?: number | null;
  rewardCostCents?: number | null;
  complaintCount?: number | null;
  voidedAt?: string | null;
}

export interface InterestEventInput {
  groupCode: GroupCode;
  phase: ExperimentPhase;
  studentKey: string;
  eventType: string;
  attributionSource: string;
  voidedAt?: string | null;
}

export interface ParticipantInput {
  groupCode: GroupCode;
  status: 'LOCKED' | 'DROPPED' | 'LATE_JOIN';
}

export function effectiveCreditRate(opening: number, added: number, consumed: number): number | null {
  const denom = opening + added;
  if (denom <= 0) return null;
  return Math.round((consumed / denom) * 10000) / 10000;
}

export function attendanceRate(scheduled: number, actual: number): number | null {
  if (scheduled <= 0) return null;
  return Math.round((actual / scheduled) * 10000) / 10000;
}

export interface GroupPhaseMetrics {
  openingCredits: number;
  addedCredits: number;
  consumedCredits: number;
  effectiveCreditRate: number | null;
  scheduledAttendances: number;
  actualAttendances: number;
  attendanceRate: number | null;
  snapshotCount: number;
}

function aggregateCreditPhase(rows: CreditSnapshotInput[]): GroupPhaseMetrics {
  let openingCredits = 0, addedCredits = 0, consumedCredits = 0, scheduledAttendances = 0, actualAttendances = 0;
  for (const r of rows) {
    openingCredits += Number(r.openingCredits || 0);
    addedCredits += Number(r.addedCredits || 0);
    consumedCredits += Number(r.consumedCredits || 0);
    scheduledAttendances += Number(r.scheduledAttendances || 0);
    actualAttendances += Number(r.actualAttendances || 0);
  }
  return {
    openingCredits: Math.round(openingCredits * 100) / 100,
    addedCredits: Math.round(addedCredits * 100) / 100,
    consumedCredits: Math.round(consumedCredits * 100) / 100,
    effectiveCreditRate: effectiveCreditRate(openingCredits, addedCredits, consumedCredits),
    scheduledAttendances,
    actualAttendances,
    attendanceRate: attendanceRate(scheduledAttendances, actualAttendances),
    snapshotCount: rows.length,
  };
}

export function evaluateBaselineBalance(aCount: number, bCount: number, aBase: GroupPhaseMetrics, bBase: GroupPhaseMetrics) {
  const countDiff = Math.abs(aCount - bCount);
  const creditRateDiffPp = aBase.effectiveCreditRate != null && bBase.effectiveCreditRate != null
    ? Math.round(Math.abs(aBase.effectiveCreditRate - bBase.effectiveCreditRate) * 1000) / 10
    : null;
  const attendanceDiffPp = aBase.attendanceRate != null && bBase.attendanceRate != null
    ? Math.round(Math.abs(aBase.attendanceRate - bBase.attendanceRate) * 1000) / 10
    : null;
  const hasBothBaselines = aBase.effectiveCreditRate != null && bBase.effectiveCreditRate != null;
  const balanced = hasBothBaselines && creditRateDiffPp! <= 5;
  let note = '尚未补齐实验组与对照组基线消课数据，请先录入两组基线。';
  if (hasBothBaselines) {
    note = balanced
      ? `实验组与对照组基线有效消课率相差 ${creditRateDiffPp} 个百分点（≤ 5 个百分点），基线均衡，可锁定基线并进入干预期。`
      : `实验组与对照组基线有效消课率相差 ${creditRateDiffPp} 个百分点（> 5 个百分点），存在初始差异，后续需重点依赖 DID 双重差分修正或重新配对班级。`;
  }
  return { hasBothBaselines, balanced, countDiff, creditRateDiffPp, attendanceDiffPp, note };
}

export function computeExperimentSummary(
  snapshots: CreditSnapshotInput[],
  events: InterestEventInput[],
  participants: ParticipantInput[],
  cohorts?: CohortMetaInput[],
) {
  const liveSnapshots = snapshots.filter((s) => !s.voidedAt);
  const liveEvents = events.filter((e) => !e.voidedAt);
  const lockedParticipants = participants.filter((p) => p.status === 'LOCKED');

  // 汇总每个分组角色（默认 A 开头为实验组，其余为对照组）
  const roleByCode = new Map<string, GroupRole>();
  for (const c of cohorts ?? []) roleByCode.set(c.groupCode, c.groupRole);
  const allCodes = new Set<string>([
    ...roleByCode.keys(),
    ...lockedParticipants.map((p) => p.groupCode),
    ...liveSnapshots.map((s) => s.groupCode),
    ...liveEvents.map((e) => e.groupCode),
  ]);
  if (!allCodes.size) { allCodes.add('A'); allCodes.add('B'); }
  for (const code of allCodes) {
    if (!roleByCode.has(code)) roleByCode.set(code, code.startsWith('A') ? 'TREATMENT' : 'CONTROL');
  }

  const summarizeEvents = (list: InterestEventInput[]) => {
    const bySource: Record<string, number> = {};
    const byType: Record<string, number> = {};
    const students = new Set<string>();
    for (const e of list) {
      bySource[e.attributionSource] = (bySource[e.attributionSource] ?? 0) + 1;
      byType[e.eventType] = (byType[e.eventType] ?? 0) + 1;
      if (e.studentKey) students.add(e.studentKey);
    }
    return { total: list.length, uniqueStudents: students.size, bySource, byType };
  };

  const creditRowsFor = (filterFn: (s: CreditSnapshotInput) => boolean, phase: ExperimentPhase) =>
    liveSnapshots.filter((s) => filterFn(s) && s.phase === phase && (s.kind === 'BASELINE' || s.kind === 'PERIOD_CREDIT'));

  const buildGroupSummary = (code: string) => {
    const base = aggregateCreditPhase(creditRowsFor((s) => s.groupCode === code, 'BASELINE'));
    const inter = aggregateCreditPhase(creditRowsFor((s) => s.groupCode === code, 'INTERVENTION'));
    const creditDeltaPp = base.effectiveCreditRate != null && inter.effectiveCreditRate != null
      ? Math.round((inter.effectiveCreditRate - base.effectiveCreditRate) * 1000) / 10
      : null;
    const attendanceDeltaPp = base.attendanceRate != null && inter.attendanceRate != null
      ? Math.round((inter.attendanceRate - base.attendanceRate) * 1000) / 10
      : null;
    return {
      groupCode: code,
      groupRole: roleByCode.get(code) ?? 'CONTROL',
      participantCount: lockedParticipants.filter((p) => p.groupCode === code).length,
      baseline: base,
      intervention: inter,
      creditDeltaPp,
      attendanceDeltaPp,
      events: summarizeEvents(liveEvents.filter((e) => e.groupCode === code)),
    };
  };

  const orderedCodes = [...allCodes].sort((x, y) => {
    const rx = roleByCode.get(x) === 'TREATMENT' ? 0 : 1;
    const ry = roleByCode.get(y) === 'TREATMENT' ? 0 : 1;
    return rx !== ry ? rx - ry : x.localeCompare(y);
  });
  const groupList = orderedCodes.map(buildGroupSummary);
  const groupsByCode = Object.fromEntries(groupList.map((g) => [g.groupCode, g]));

  // 聚合所有实验组 (TREATMENT) vs 所有对照组 (CONTROL) 用于总 DID
  const treatBase = aggregateCreditPhase(creditRowsFor((s) => roleByCode.get(s.groupCode) === 'TREATMENT', 'BASELINE'));
  const treatInter = aggregateCreditPhase(creditRowsFor((s) => roleByCode.get(s.groupCode) === 'TREATMENT', 'INTERVENTION'));
  const ctrlBase = aggregateCreditPhase(creditRowsFor((s) => roleByCode.get(s.groupCode) === 'CONTROL', 'BASELINE'));
  const ctrlInter = aggregateCreditPhase(creditRowsFor((s) => roleByCode.get(s.groupCode) === 'CONTROL', 'INTERVENTION'));

  const countA = lockedParticipants.filter((p) => roleByCode.get(p.groupCode) === 'TREATMENT').length;
  const countB = lockedParticipants.filter((p) => roleByCode.get(p.groupCode) === 'CONTROL').length;

  const aDeltaPp = treatBase.effectiveCreditRate != null && treatInter.effectiveCreditRate != null
    ? Math.round((treatInter.effectiveCreditRate - treatBase.effectiveCreditRate) * 1000) / 10
    : null;
  const bDeltaPp = ctrlBase.effectiveCreditRate != null && ctrlInter.effectiveCreditRate != null
    ? Math.round((ctrlInter.effectiveCreditRate - ctrlBase.effectiveCreditRate) * 1000) / 10
    : null;
  const didCreditRatePp = aDeltaPp != null && bDeltaPp != null
    ? Math.round((aDeltaPp - bDeltaPp) * 10) / 10
    : null;

  const aAttDeltaPp = treatBase.attendanceRate != null && treatInter.attendanceRate != null
    ? Math.round((treatInter.attendanceRate - treatBase.attendanceRate) * 1000) / 10
    : null;
  const bAttDeltaPp = ctrlBase.attendanceRate != null && ctrlInter.attendanceRate != null
    ? Math.round((ctrlInter.attendanceRate - ctrlBase.attendanceRate) * 1000) / 10
    : null;
  const didAttendancePp = aAttDeltaPp != null && bAttDeltaPp != null
    ? Math.round((aAttDeltaPp - bAttDeltaPp) * 10) / 10
    : null;

  const guardrails = liveSnapshots.filter((s) => s.kind === 'GUARDRAIL');
  const workloadSamples = guardrails.map((g) => g.teacherExtraMinutes).filter((v): v is number => typeof v === 'number');
  const scoreSamples = guardrails.map((g) => g.workloadScore).filter((v): v is number => typeof v === 'number');
  const totalRewardCostCents = guardrails.reduce((sum, g) => sum + Number(g.rewardCostCents || 0), 0);
  const totalComplaints = guardrails.reduce((sum, g) => sum + Number(g.complaintCount || 0), 0)
    + liveEvents.filter((e) => e.eventType === 'complaint_feedback').length;
  const complianceChecks = guardrails.filter((g) => g.posterIntact != null || g.noContamination != null);
  const compliantChecks = complianceChecks.filter((g) => (roleByCode.get(g.groupCode) === 'TREATMENT' ? g.posterIntact !== 0 : g.noContamination !== 0));

  const baselineBalance = evaluateBaselineBalance(countA, countB, treatBase, ctrlBase);

  return {
    participants: { a: countA, b: countB, total: lockedParticipants.length },
    baselineBalance,
    groupList,
    groupsByCode,
    groups: {
      A: {
        baseline: treatBase,
        intervention: treatInter,
        creditDeltaPp: aDeltaPp,
        attendanceDeltaPp: aAttDeltaPp,
        events: summarizeEvents(liveEvents.filter((e) => roleByCode.get(e.groupCode) === 'TREATMENT')),
      },
      B: {
        baseline: ctrlBase,
        intervention: ctrlInter,
        creditDeltaPp: bDeltaPp,
        attendanceDeltaPp: bAttDeltaPp,
        events: summarizeEvents(liveEvents.filter((e) => roleByCode.get(e.groupCode) === 'CONTROL')),
      },
    },
    did: {
      creditRateNetPp: didCreditRatePp,
      attendanceNetPp: didAttendancePp,
      thresholdPp: 5,
      meetsThreshold: didCreditRatePp != null ? didCreditRatePp >= 5 : null,
      note: didCreditRatePp == null
        ? '需同时具备实验组与对照组的基线期和干预期有效消课率后，方可计算 DID 海报关联净变化。'
        : didCreditRatePp >= 5
          ? `海报关联净变化为 ${didCreditRatePp > 0 ? '+' : ''}${didCreditRatePp} 个百分点，已达到 +5 个百分点的初步扩大试点门槛（探索性证据，需结合到课率与护栏综合判断）。`
          : `海报关联净变化为 ${didCreditRatePp > 0 ? '+' : ''}${didCreditRatePp} 个百分点，暂未达到 +5 个百分点门槛（探索性证据，请结合兴趣漏斗与护栏继续观察）。`,
    },
    guardrails: {
      checkCount: guardrails.length,
      avgExtraMinutes: workloadSamples.length ? Math.round((workloadSamples.reduce((a, b) => a + b, 0) / workloadSamples.length) * 10) / 10 : null,
      avgWorkloadScore: scoreSamples.length ? Math.round((scoreSamples.reduce((a, b) => a + b, 0) / scoreSamples.length) * 10) / 10 : null,
      totalRewardCostCents,
      totalComplaints,
      complianceRate: complianceChecks.length ? Math.round((compliantChecks.length / complianceChecks.length) * 1000) / 10 : null,
    },
  };
}
