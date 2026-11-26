-- Versioned domain facts complement, but do not replace, authoritative tables/audit logs.
CREATE TABLE domain_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  schema_version INTEGER NOT NULL CHECK (schema_version > 0),
  store_id TEXT NOT NULL REFERENCES stores(id),
  actor_id TEXT REFERENCES users(id),
  actor_role TEXT NOT NULL CHECK (actor_role IN ('ADMIN','TEACHER','SYSTEM')),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  student_id TEXT REFERENCES users(id),
  teacher_id TEXT REFERENCES users(id),
  occurred_at TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('API','SYSTEM','IMPORT')),
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE INDEX idx_domain_events_store_time ON domain_events(store_id,occurred_at DESC,id);
CREATE INDEX idx_domain_events_type_time ON domain_events(store_id,type,occurred_at DESC);
CREATE INDEX idx_domain_events_student_time ON domain_events(store_id,student_id,occurred_at DESC) WHERE student_id IS NOT NULL;
CREATE INDEX idx_domain_events_correlation ON domain_events(store_id,correlation_id);
