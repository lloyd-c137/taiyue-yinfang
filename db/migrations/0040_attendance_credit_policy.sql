-- Freeze historical non-attendance outcomes so a later billing-policy change
-- can never retroactively debit completed absences or excused lessons.
ALTER TABLE lesson_sessions ADD COLUMN credit_policy_json TEXT;

-- Before V2 policy settings, attended PRESENT/MAKEUP records were charged and
-- all other statuses were left uncharged. Preserve that behavior for history.
UPDATE lesson_sessions
SET credit_policy_json='{"chargeMakeupLessonCredits":true,"chargeExcusedLessonCredits":false,"chargeAbsentLessonCredits":false}'
WHERE status='COMPLETED' AND credit_policy_json IS NULL;

INSERT OR IGNORE INTO lesson_credit_outcomes
  (lesson_session_id,store_id,student_id,package_id,status,credit_ledger_id,resolved_at)
SELECT s.id,s.store_id,r.student_id,NULL,'NOT_ATTENDED',NULL,COALESCE(s.updated_at,s.created_at)
FROM lesson_sessions s
JOIN lesson_roster r ON r.lesson_session_id=s.id AND r.store_id=s.store_id
WHERE s.status='COMPLETED'
  AND r.attendance_status NOT IN ('PRESENT','MAKEUP')
  AND NOT EXISTS (
    SELECT 1 FROM lesson_credit_outcomes o
    WHERE o.store_id=s.store_id AND o.lesson_session_id=s.id AND o.student_id=r.student_id
  );
