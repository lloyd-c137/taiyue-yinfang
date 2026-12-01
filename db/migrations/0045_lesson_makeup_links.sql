-- Link a completed excused/absent lesson to its single-student makeup lesson.
CREATE TABLE lesson_makeup_links (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  original_session_id TEXT NOT NULL REFERENCES lesson_sessions(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  makeup_session_id TEXT NOT NULL UNIQUE REFERENCES lesson_sessions(id),
  original_attendance_status TEXT NOT NULL CHECK (original_attendance_status IN ('EXCUSED','ABSENT')),
  status TEXT NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED','COMPLETED','CANCELLED')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (original_session_id, student_id) REFERENCES lesson_roster(lesson_session_id, student_id)
);

CREATE UNIQUE INDEX uq_lesson_makeup_active_source
  ON lesson_makeup_links(store_id, original_session_id, student_id)
  WHERE status='PLANNED';
CREATE INDEX idx_lesson_makeup_student ON lesson_makeup_links(store_id, student_id, created_at DESC);
