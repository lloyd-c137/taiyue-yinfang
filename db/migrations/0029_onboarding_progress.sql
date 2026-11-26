-- Minimal versioned progress for resumable role-specific onboarding guides.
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
