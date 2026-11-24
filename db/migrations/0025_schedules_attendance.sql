-- V2.0: recurring scheduling rules and authoritative, snapshotted lesson attendance.
-- Legacy class_memberships have unknown effective dates and are intentionally not backfilled.
CREATE TABLE class_membership_history (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  class_id TEXT NOT NULL REFERENCES classes(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  member_role TEXT NOT NULL CHECK (member_role IN ('STUDENT','TEACHER')),
  valid_from TEXT NOT NULL,
  valid_until TEXT,
  source TEXT NOT NULL CHECK (source IN ('V2','LEGACY_RECORDED')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  CHECK (valid_until IS NULL OR valid_until > valid_from)
);
CREATE INDEX idx_membership_history_lookup ON class_membership_history(store_id,class_id,member_role,valid_from,valid_until);
CREATE INDEX idx_membership_history_user ON class_membership_history(store_id,user_id,valid_from DESC);
CREATE UNIQUE INDEX uq_membership_history_active ON class_membership_history(class_id,user_id,member_role) WHERE valid_until IS NULL;

CREATE TABLE schedule_rules (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  class_id TEXT REFERENCES classes(id),
  student_id TEXT REFERENCES users(id),
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  starts_local TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 15 AND 480),
  valid_from TEXT NOT NULL,
  valid_until TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','PAUSED','ENDED')),
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((class_id IS NOT NULL) <> (student_id IS NOT NULL)),
  CHECK (length(starts_local)=5 AND starts_local GLOB '[0-2][0-9]:[0-5][0-9]'),
  CHECK (valid_until IS NULL OR valid_until >= valid_from)
);
CREATE INDEX idx_schedule_rules_class ON schedule_rules(store_id,class_id,status,weekday,valid_from);
CREATE INDEX idx_schedule_rules_student ON schedule_rules(store_id,student_id,status,weekday,valid_from);

CREATE TABLE lesson_sessions (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  class_id TEXT REFERENCES classes(id),
  student_id TEXT REFERENCES users(id),
  schedule_rule_id TEXT REFERENCES schedule_rules(id),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','IN_PROGRESS','COMPLETED','CANCELLED')),
  source TEXT NOT NULL CHECK (source IN ('SCHEDULE','EXTRA','MAKEUP','LEGACY_PROXY')),
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (ends_at > starts_at),
  CHECK (class_id IS NOT NULL OR student_id IS NOT NULL),
  UNIQUE (store_id,schedule_rule_id,starts_at)
);
CREATE INDEX idx_lesson_sessions_store_start ON lesson_sessions(store_id,starts_at,status);
CREATE INDEX idx_lesson_sessions_class_start ON lesson_sessions(store_id,class_id,starts_at);
CREATE INDEX idx_lesson_sessions_student_start ON lesson_sessions(store_id,student_id,starts_at);

CREATE TABLE lesson_roster (
  lesson_session_id TEXT NOT NULL REFERENCES lesson_sessions(id),
  store_id TEXT NOT NULL REFERENCES stores(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  attendance_status TEXT NOT NULL DEFAULT 'UNCONFIRMED' CHECK (attendance_status IN ('UNCONFIRMED','PRESENT','EXCUSED','ABSENT','MAKEUP','CANCELLED')),
  snapshot_class_id TEXT REFERENCES classes(id),
  snapshot_student_name TEXT NOT NULL,
  marked_by TEXT REFERENCES users(id),
  marked_at TEXT,
  note TEXT,
  PRIMARY KEY (lesson_session_id,student_id)
);
CREATE INDEX idx_lesson_roster_student ON lesson_roster(store_id,student_id,lesson_session_id);

CREATE TABLE attendance_changes (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  lesson_session_id TEXT NOT NULL REFERENCES lesson_sessions(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  from_status TEXT NOT NULL CHECK (from_status IN ('UNCONFIRMED','PRESENT','EXCUSED','ABSENT','MAKEUP','CANCELLED')),
  to_status TEXT NOT NULL CHECK (to_status IN ('UNCONFIRMED','PRESENT','EXCUSED','ABSENT','MAKEUP','CANCELLED')),
  reason TEXT,
  actor_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_attendance_changes_student ON attendance_changes(store_id,student_id,created_at DESC);
