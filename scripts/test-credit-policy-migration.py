#!/usr/bin/env python3
"""Verify completed lesson credit decisions are frozen before policy changes."""
import sqlite3
from pathlib import Path

root = Path(__file__).resolve().parent.parent
db = sqlite3.connect(':memory:')
db.executescript('''
CREATE TABLE lesson_sessions (
  id TEXT PRIMARY KEY, store_id TEXT NOT NULL, status TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE lesson_roster (
  lesson_session_id TEXT NOT NULL, store_id TEXT NOT NULL, student_id TEXT NOT NULL,
  attendance_status TEXT NOT NULL, PRIMARY KEY (lesson_session_id,student_id)
);
CREATE TABLE lesson_credit_outcomes (
  lesson_session_id TEXT NOT NULL, store_id TEXT NOT NULL, student_id TEXT NOT NULL,
  package_id TEXT, status TEXT NOT NULL CHECK(status IN ('CONSUMED','NO_VALID_CREDITS','REVERSED','NOT_ATTENDED')),
  credit_ledger_id TEXT, resolved_at TEXT NOT NULL, PRIMARY KEY (lesson_session_id,student_id)
);
INSERT INTO lesson_sessions VALUES ('absent','main','COMPLETED','2026-01-01','2026-01-01');
INSERT INTO lesson_sessions VALUES ('excused','main','COMPLETED','2026-01-02','2026-01-02');
INSERT INTO lesson_sessions VALUES ('cancelled-roster','main','COMPLETED','2026-01-03','2026-01-03');
INSERT INTO lesson_sessions VALUES ('present','main','COMPLETED','2026-01-04','2026-01-04');
INSERT INTO lesson_sessions VALUES ('makeup-no-credit','main','COMPLETED','2026-01-05','2026-01-05');
INSERT INTO lesson_sessions VALUES ('future','main','SCHEDULED','2026-01-06','2026-01-06');
INSERT INTO lesson_roster VALUES ('absent','main','s1','ABSENT');
INSERT INTO lesson_roster VALUES ('excused','main','s2','EXCUSED');
INSERT INTO lesson_roster VALUES ('cancelled-roster','main','s3','CANCELLED');
INSERT INTO lesson_roster VALUES ('present','main','s4','PRESENT');
INSERT INTO lesson_roster VALUES ('makeup-no-credit','main','s5','MAKEUP');
INSERT INTO lesson_roster VALUES ('future','main','s6','EXCUSED');
INSERT INTO lesson_credit_outcomes VALUES ('present','main','s4','p1','CONSUMED','ledger1','2026-01-04');
INSERT INTO lesson_credit_outcomes VALUES ('makeup-no-credit','main','s5',NULL,'NO_VALID_CREDITS',NULL,'2026-01-05');
''')
db.executescript((root / 'db/migrations/0040_attendance_credit_policy.sql').read_text())

snapshot = db.execute("SELECT credit_policy_json FROM lesson_sessions WHERE id='absent'").fetchone()[0]
expected_policy = '{"chargeMakeupLessonCredits":true,"chargeExcusedLessonCredits":false,"chargeAbsentLessonCredits":false}'
assert snapshot == expected_policy, snapshot
frozen = db.execute("SELECT lesson_session_id,status FROM lesson_credit_outcomes ORDER BY lesson_session_id").fetchall()
assert frozen == [
    ('absent', 'NOT_ATTENDED'), ('cancelled-roster', 'NOT_ATTENDED'),
    ('excused', 'NOT_ATTENDED'), ('makeup-no-credit', 'NO_VALID_CREDITS'),
    ('present', 'CONSUMED'),
], frozen
assert db.execute("SELECT credit_policy_json FROM lesson_sessions WHERE id='future'").fetchone()[0] is None
print('PASS migration 0040 freezes historical attendance-credit policy and preserves existing outcomes')
