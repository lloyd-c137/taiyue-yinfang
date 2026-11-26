-- Admin follow-up loop for evidence-based, explainable operations insights.
CREATE TABLE followup_records (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('CONSECUTIVE_ABSENCE','PACKAGE_EXPIRING')),
  trigger_fingerprint TEXT NOT NULL,
  trigger_refs_json TEXT NOT NULL,
  issue TEXT NOT NULL,
  action TEXT NOT NULL,
  assignee_id TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','WAITING','RESOLVED','CLOSED')),
  result TEXT,
  next_followup_at TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX idx_followups_store_status ON followup_records(store_id,status,updated_at DESC);
CREATE INDEX idx_followups_student ON followup_records(store_id,student_id,created_at DESC);
CREATE UNIQUE INDEX uq_followups_open_fingerprint ON followup_records(store_id,student_id,trigger_type,trigger_fingerprint)
  WHERE status IN ('OPEN','WAITING');
