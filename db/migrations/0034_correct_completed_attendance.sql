-- Allow audited administrator corrections to completed attendance and keep the
-- current effective credit entry attached to each attended roster outcome.
DROP INDEX idx_lesson_credit_outcomes_student;
ALTER TABLE lesson_credit_outcomes RENAME TO lesson_credit_outcomes_v0030;

CREATE TABLE lesson_credit_outcomes (
  lesson_session_id TEXT NOT NULL REFERENCES lesson_sessions(id),
  store_id TEXT NOT NULL REFERENCES stores(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  package_id TEXT REFERENCES course_packages(id),
  status TEXT NOT NULL CHECK (status IN ('CONSUMED','NO_VALID_CREDITS','REVERSED','NOT_ATTENDED')),
  credit_ledger_id TEXT REFERENCES course_credit_ledger(id),
  resolved_at TEXT NOT NULL,
  PRIMARY KEY (lesson_session_id, student_id),
  CHECK (
    (status='CONSUMED' AND package_id IS NOT NULL AND credit_ledger_id IS NOT NULL) OR
    (status IN ('NO_VALID_CREDITS','REVERSED','NOT_ATTENDED') AND package_id IS NULL AND credit_ledger_id IS NULL)
  )
);
CREATE INDEX idx_lesson_credit_outcomes_student ON lesson_credit_outcomes(store_id,student_id,resolved_at DESC);

INSERT INTO lesson_credit_outcomes(lesson_session_id,store_id,student_id,package_id,status,credit_ledger_id,resolved_at)
SELECT old.lesson_session_id,old.store_id,old.student_id,
  CASE WHEN current_credit.id IS NOT NULL THEN current_credit.package_id ELSE NULL END,
  CASE WHEN current_credit.id IS NOT NULL THEN 'CONSUMED'
       WHEN original_credit.id IS NOT NULL THEN 'REVERSED'
       ELSE old.status END,
  current_credit.id,
  old.resolved_at
FROM lesson_credit_outcomes_v0030 old
LEFT JOIN course_credit_ledger original_credit
  ON original_credit.store_id=old.store_id AND original_credit.student_id=old.student_id
  AND original_credit.kind='CONSUME' AND original_credit.reference_type='lesson_session'
  AND original_credit.reference_id=old.lesson_session_id
LEFT JOIN course_credit_ledger current_credit
  ON current_credit.id=original_credit.id
  AND NOT EXISTS (SELECT 1 FROM course_credit_ledger reversal WHERE reversal.reverses_id=current_credit.id)
WHERE old.status='NO_VALID_CREDITS' OR original_credit.id IS NOT NULL;

DROP TABLE lesson_credit_outcomes_v0030;
