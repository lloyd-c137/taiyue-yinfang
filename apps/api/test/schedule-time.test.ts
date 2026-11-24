import { describe, expect, it } from 'vitest';
import { localDayUtc, localTimeUtc } from '../src/routes/schedule';
import { lessonMetricRates } from '../src/services/lesson-metrics';

describe('store-local schedule time conversion', () => {
  it('uses the configured store timezone to find the local calendar day', () => {
    expect(localDayUtc(new Date('2026-11-24T16:30:00.000Z'), 'Asia/Shanghai')).toEqual({
      start: '2026-11-24T16:00:00.000Z', end: '2026-11-25T16:00:00.000Z',
    });
  });

  it('accounts for daylight-saving transitions in local-day duration', () => {
    const day = localDayUtc(new Date('2026-03-08T16:00:00.000Z'), 'America/New_York');
    expect(day.start).toBe('2026-03-08T05:00:00.000Z');
    expect(day.end).toBe('2026-03-09T04:00:00.000Z');
  });

  it('converts a recurring local lesson start to its UTC instant', () => {
    expect(localTimeUtc('2026-11-24', '18:30', 'Asia/Shanghai')).toBe('2026-11-24T10:30:00.000Z');
  });
});

describe('authoritative lesson metrics', () => {
  it('excludes excused attendance and reports nullable rates without evidence', () => {
    const rates = lessonMetricRates({ completedSessions: 3, present: 2, makeup: 1, absent: 1, excused: 4, consumedCredits: 2, noValidCredits: 1, pendingCreditOutcomes: 0 });
    expect(rates.attendanceDenominator).toBe(4);
    expect(rates.attendanceRate).toBe(0.75);
    expect(rates.creditCoverageRate).toBe(2 / 3);
    expect(lessonMetricRates({ completedSessions: 0, present: 0, makeup: 0, absent: 0, excused: 0, consumedCredits: 0, noValidCredits: 0, pendingCreditOutcomes: 0 }).attendanceRate).toBeNull();
  });
});
