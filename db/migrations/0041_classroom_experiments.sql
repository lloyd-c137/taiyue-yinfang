-- A bounded, class-randomized comparison for the teacher classroom roster.
-- Assignments are persisted at creation; later class membership changes do not
-- move a class between variants.
CREATE TABLE experiments (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  hypothesis TEXT NOT NULL CHECK (length(hypothesis) BETWEEN 1 AND 1000),
  version TEXT NOT NULL CHECK (version = 'compact-roster-v1'),
  primary_metric TEXT NOT NULL CHECK (primary_metric IN ('MEDIAN_DURATION','COMPLETION_RATE')),
  guardrail_metric TEXT NOT NULL CHECK (guardrail_metric = 'FAILURE_RATE'),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','COMPLETED')),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (ends_at > starts_at)
);
CREATE INDEX idx_experiments_store_status ON experiments(store_id,status,starts_at DESC);
CREATE UNIQUE INDEX uq_experiment_active_per_store ON experiments(store_id) WHERE status='ACTIVE';

CREATE TABLE experiment_assignments (
  experiment_id TEXT NOT NULL REFERENCES experiments(id),
  store_id TEXT NOT NULL REFERENCES stores(id),
  class_id TEXT NOT NULL REFERENCES classes(id),
  variant TEXT NOT NULL CHECK (variant IN ('STANDARD','COMPACT')),
  assigned_at TEXT NOT NULL,
  PRIMARY KEY (experiment_id,class_id)
);
CREATE INDEX idx_experiment_assignments_class ON experiment_assignments(store_id,class_id,experiment_id);

CREATE TABLE experiment_exposures (
  id TEXT PRIMARY KEY,
  experiment_id TEXT NOT NULL REFERENCES experiments(id),
  store_id TEXT NOT NULL REFERENCES stores(id),
  class_id TEXT NOT NULL REFERENCES classes(id),
  lesson_session_id TEXT NOT NULL REFERENCES lesson_sessions(id),
  teacher_id TEXT NOT NULL REFERENCES users(id),
  flow_id TEXT NOT NULL,
  variant TEXT NOT NULL CHECK (variant IN ('STANDARD','COMPACT')),
  exposed_at TEXT NOT NULL,
  UNIQUE (experiment_id,lesson_session_id)
);
CREATE INDEX idx_experiment_exposures_result ON experiment_exposures(store_id,experiment_id,variant,exposed_at);
