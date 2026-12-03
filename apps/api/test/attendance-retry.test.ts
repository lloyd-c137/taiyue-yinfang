import { describe, expect, it } from 'vitest';
import { attendanceRequestAlreadyApplied } from '../src/routes/schedule';

describe('attendance retry idempotency', () => {
  it('treats a replayed status and note as an already-applied no-op', () => {
    expect(attendanceRequestAlreadyApplied(
      { attendance_status: 'PRESENT', note: null },
      { status: 'PRESENT' },
    )).toBe(true);
  });

  it('records a change when either the status or note differs', () => {
    expect(attendanceRequestAlreadyApplied(
      { attendance_status: 'PRESENT', note: null },
      { status: 'EXCUSED' },
    )).toBe(false);
    expect(attendanceRequestAlreadyApplied(
      { attendance_status: 'PRESENT', note: '迟到' },
      { status: 'PRESENT' },
    )).toBe(false);
  });
});
