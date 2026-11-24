#!/usr/bin/env python3
"""Verify that onboarding migration 0036 preserves v1 progress and adds REVIEWED."""
import pathlib
import sqlite3

root = pathlib.Path(__file__).resolve().parents[1]
db = sqlite3.connect(':memory:')
db.execute('PRAGMA foreign_keys=ON')
db.executescript('CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES ("user-1");')
db.executescript('''
CREATE TABLE onboarding_progress (
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('TEACHER','ADMIN')),
  guide_version INTEGER NOT NULL,
  step_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('COMPLETED','SKIPPED')),
  completed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, role, guide_version, step_id)
);
CREATE INDEX idx_onboarding_progress_user ON onboarding_progress(user_id, role, guide_version, completed_at);
INSERT INTO onboarding_progress VALUES ('user-1','TEACHER',1,'teacher-attendance','COMPLETED','2026-11-01T10:00:00Z');
''')
db.executescript((root / 'db/migrations/0036_onboarding_reviewed_status.sql').read_text())
row = db.execute('SELECT guide_version,status FROM onboarding_progress WHERE step_id="teacher-attendance"').fetchone()
assert row == (2, 'COMPLETED'), row
db.execute("INSERT INTO onboarding_progress VALUES ('user-1','TEACHER',2,'teacher-workbench','REVIEWED','2026-11-02T10:00:00Z')")
assert db.execute('SELECT COUNT(*) FROM onboarding_progress').fetchone()[0] == 2
assert db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='onboarding_progress_v1'").fetchone() is None
print('PASS migration 0036 preserves v1 completion and permits REVIEWED state')
