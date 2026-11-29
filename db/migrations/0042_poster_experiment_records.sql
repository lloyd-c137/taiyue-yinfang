-- 海报 A/B 实验数据记录（含建立数据基线、海报素材上传、多实验组/多对照组、周期消课、线下兴趣埋点、护栏巡检）
-- 与旧版课堂排版实验（experiments）和匿名埋点（events）完全独立，互不干扰。

CREATE TABLE field_experiments (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  hypothesis TEXT NOT NULL DEFAULT '',
  poster_variant TEXT NOT NULL DEFAULT '',
  poster_file_key TEXT,
  baseline_mode TEXT NOT NULL DEFAULT 'HISTORICAL' CHECK (baseline_mode IN ('HISTORICAL','LIVE')),
  baseline_start TEXT,
  baseline_end TEXT,
  intervention_start TEXT,
  intervention_end TEXT,
  baseline_locked_at TEXT,
  baseline_locked_by TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','BASELINE','INTERVENTION','COMPLETED')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (store_id, code)
);
CREATE INDEX idx_field_exp_store ON field_experiments(store_id, created_at DESC);

CREATE TABLE field_experiment_cohorts (
  id TEXT PRIMARY KEY,
  experiment_id TEXT NOT NULL REFERENCES field_experiments(id) ON DELETE CASCADE,
  store_id TEXT NOT NULL REFERENCES stores(id),
  class_id TEXT REFERENCES classes(id),
  class_name TEXT NOT NULL,
  classroom_label TEXT NOT NULL DEFAULT '',
  age_band TEXT NOT NULL DEFAULT '',
  group_code TEXT NOT NULL CHECK (length(group_code) BETWEEN 1 AND 16),
  group_role TEXT NOT NULL DEFAULT 'CONTROL' CHECK (group_role IN ('TREATMENT','CONTROL')),
  poster_file_key TEXT,
  teacher_id TEXT REFERENCES users(id),
  teacher_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_field_cohorts_exp ON field_experiment_cohorts(store_id, experiment_id, group_code);

CREATE TABLE field_experiment_participants (
  id TEXT PRIMARY KEY,
  experiment_id TEXT NOT NULL REFERENCES field_experiments(id) ON DELETE CASCADE,
  store_id TEXT NOT NULL REFERENCES stores(id),
  cohort_id TEXT REFERENCES field_experiment_cohorts(id) ON DELETE SET NULL,
  class_id TEXT REFERENCES classes(id),
  student_id TEXT REFERENCES users(id),
  student_name TEXT NOT NULL,
  age_years INTEGER,
  group_code TEXT NOT NULL CHECK (length(group_code) BETWEEN 1 AND 16),
  initial_credits REAL NOT NULL DEFAULT 0 CHECK (initial_credits >= 0),
  status TEXT NOT NULL DEFAULT 'LOCKED' CHECK (status IN ('LOCKED','DROPPED','LATE_JOIN')),
  note TEXT NOT NULL DEFAULT '',
  locked_at TEXT NOT NULL
);
CREATE INDEX idx_field_participants_exp ON field_experiment_participants(store_id, experiment_id, group_code, status);

CREATE TABLE field_experiment_events (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  experiment_id TEXT NOT NULL REFERENCES field_experiments(id) ON DELETE CASCADE,
  group_code TEXT NOT NULL CHECK (length(group_code) BETWEEN 1 AND 16),
  phase TEXT NOT NULL CHECK (phase IN ('BASELINE','INTERVENTION')),
  cohort_id TEXT REFERENCES field_experiment_cohorts(id) ON DELETE SET NULL,
  class_id TEXT REFERENCES classes(id),
  class_name TEXT NOT NULL DEFAULT '',
  student_id TEXT REFERENCES users(id),
  student_name TEXT NOT NULL,
  teacher_id TEXT REFERENCES users(id),
  teacher_name TEXT NOT NULL DEFAULT '',
  lesson_session_id TEXT REFERENCES lesson_sessions(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('poster_view','poster_ask','interest_express','goal_set','motivation_signal','parent_inquiry','complaint_feedback')),
  attribution_source TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (attribution_source IN ('UNKNOWN','POSTER','PEER','TEACHER_MENTION','MALL_BROWSE')),
  model_id TEXT REFERENCES models(id),
  interest_keyword TEXT NOT NULL DEFAULT '',
  params_json TEXT NOT NULL DEFAULT '{}',
  note TEXT NOT NULL DEFAULT '',
  occurred_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL REFERENCES users(id),
  voided_at TEXT,
  void_reason TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_field_events_exp ON field_experiment_events(store_id, experiment_id, occurred_at DESC);
CREATE INDEX idx_field_events_student ON field_experiment_events(store_id, experiment_id, student_id);

CREATE TABLE field_experiment_snapshots (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  experiment_id TEXT NOT NULL REFERENCES field_experiments(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('BASELINE','PERIOD_CREDIT','GUARDRAIL')),
  group_code TEXT NOT NULL CHECK (length(group_code) BETWEEN 1 AND 16),
  phase TEXT NOT NULL CHECK (phase IN ('BASELINE','INTERVENTION')),
  cohort_id TEXT REFERENCES field_experiment_cohorts(id) ON DELETE SET NULL,
  class_id TEXT REFERENCES classes(id),
  class_name TEXT NOT NULL DEFAULT '',
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  opening_credits REAL NOT NULL DEFAULT 0 CHECK (opening_credits >= 0),
  added_credits REAL NOT NULL DEFAULT 0 CHECK (added_credits >= 0),
  consumed_credits REAL NOT NULL DEFAULT 0 CHECK (consumed_credits >= 0),
  scheduled_attendances INTEGER NOT NULL DEFAULT 0 CHECK (scheduled_attendances >= 0),
  actual_attendances INTEGER NOT NULL DEFAULT 0 CHECK (actual_attendances >= 0),
  avg_gap_days REAL,
  poster_intact INTEGER,
  no_contamination INTEGER,
  teacher_extra_minutes REAL,
  workload_score INTEGER CHECK (workload_score IS NULL OR workload_score BETWEEN 1 AND 5),
  reward_cost_cents INTEGER CHECK (reward_cost_cents IS NULL OR reward_cost_cents >= 0),
  complaint_count INTEGER NOT NULL DEFAULT 0 CHECK (complaint_count >= 0),
  data_source TEXT NOT NULL DEFAULT 'MANUAL' CHECK (data_source IN ('SYSTEM_PULL','HISTORICAL_LEDGER','MANUAL')),
  evidence_file_key TEXT,
  note TEXT NOT NULL DEFAULT '',
  recorded_by TEXT NOT NULL REFERENCES users(id),
  voided_at TEXT,
  void_reason TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_field_snapshots_exp ON field_experiment_snapshots(store_id, experiment_id, kind, created_at DESC);
