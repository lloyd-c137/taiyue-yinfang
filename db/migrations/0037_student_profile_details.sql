-- Optional, administrator-only student details. Guardian phone numbers are
-- encrypted by the application with DATA_KEY; existing students stay blank.
CREATE TABLE student_profile_details (
  student_id TEXT PRIMARY KEY REFERENCES users(id),
  store_id TEXT NOT NULL REFERENCES stores(id),
  grade_label TEXT,
  guardian_name TEXT,
  guardian_phone_enc TEXT,
  updated_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (student_id, store_id)
);
CREATE INDEX idx_student_profile_details_store ON student_profile_details(store_id, updated_at DESC);
