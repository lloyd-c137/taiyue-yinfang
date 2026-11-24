-- Persist one terminal credit decision for each attended roster member.
-- Backfill completed legacy sessions so retries can never charge them later.
CREATE TABLE lesson_credit_outcomes (
  lesson_session_id TEXT NOT NULL REFERENCES lesson_sessions(id),
  store_id TEXT NOT NULL REFERENCES stores(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  package_id TEXT REFERENCES course_packages(id),
  status TEXT NOT NULL CHECK (status IN ('CONSUMED','NO_VALID_CREDITS')),
  resolved_at TEXT NOT NULL,
  PRIMARY KEY (lesson_session_id, student_id),
  CHECK ((status='CONSUMED') = (package_id IS NOT NULL))
);
CREATE INDEX idx_lesson_credit_outcomes_student ON lesson_credit_outcomes(store_id,student_id,resolved_at DESC);

INSERT INTO lesson_credit_outcomes(lesson_session_id,store_id,student_id,package_id,status,resolved_at)
SELECT s.id,s.store_id,r.student_id,
  (SELECT l.package_id FROM course_credit_ledger l WHERE l.store_id=s.store_id AND l.student_id=r.student_id
    AND l.kind='CONSUME' AND l.reference_type='lesson_session' AND l.reference_id=s.id LIMIT 1),
  CASE WHEN EXISTS (SELECT 1 FROM course_credit_ledger l WHERE l.store_id=s.store_id AND l.student_id=r.student_id
    AND l.kind='CONSUME' AND l.reference_type='lesson_session' AND l.reference_id=s.id) THEN 'CONSUMED' ELSE 'NO_VALID_CREDITS' END,
  COALESCE(s.updated_at,s.created_at)
FROM lesson_sessions s JOIN lesson_roster r ON r.lesson_session_id=s.id AND r.store_id=s.store_id
WHERE s.status='COMPLETED' AND r.attendance_status IN ('PRESENT','MAKEUP');
