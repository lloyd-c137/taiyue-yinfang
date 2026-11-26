-- Distinguish informational content that was read from operational tasks that
-- were verified against real business records. Carry existing guide progress
-- into the new catalog version without changing its recorded status.
DROP INDEX idx_onboarding_progress_user;
ALTER TABLE onboarding_progress RENAME TO onboarding_progress_v1;
CREATE TABLE onboarding_progress (
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('TEACHER','ADMIN')),
  guide_version INTEGER NOT NULL,
  step_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('COMPLETED','REVIEWED','SKIPPED')),
  completed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, role, guide_version, step_id)
);
INSERT INTO onboarding_progress(user_id,role,guide_version,step_id,status,completed_at)
SELECT user_id,role,2,step_id,status,completed_at FROM onboarding_progress_v1 WHERE guide_version=1;
DROP TABLE onboarding_progress_v1;
CREATE INDEX idx_onboarding_progress_user ON onboarding_progress(user_id, role, guide_version, completed_at);
