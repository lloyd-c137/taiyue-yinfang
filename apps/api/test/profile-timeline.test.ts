import { describe, expect, it } from 'vitest';
import { buildStudentTimelineQuery } from '../src/routes/profiles';

describe('student profile timeline paging', () => {
  it('binds the page range and scopes every source to the selected store and student', () => {
    const query = buildStudentTimelineQuery('store-a', 'student-a', 50, 100);
    expect(query.listSql).toContain('LIMIT ? OFFSET ?');
    expect(query.listSql).toContain('r.store_id=? AND r.student_id=?');
    expect(query.listSql).toContain('l.store_id=? AND l.student_id=?');
    expect(query.listSql).toContain('t.store_id=? AND t.student_id=?');
    expect(query.listSql).toContain('e.store_id=? AND e.student_id=?');
    expect(query.listSql).toContain('w.store_id=? AND w.student_id=?');
    expect(query.listSql).toContain('u.store_id=?');
    expect(query.listArgs).toEqual(['store-a', 'student-a', 'student-a', 'store-a', 'store-a', 'student-a', 'store-a', 'student-a', 'store-a', 'student-a', 150, 'store-a', 'student-a', 150, 50, 100]);
    expect(query.countSql).toContain('AS total');
    expect(query.countArgs).toEqual(['store-a', 'student-a', 'student-a', 'store-a', 'store-a', 'student-a', 'store-a', 'student-a', 'store-a', 'student-a', 'store-a', 'student-a']);
  });
});
