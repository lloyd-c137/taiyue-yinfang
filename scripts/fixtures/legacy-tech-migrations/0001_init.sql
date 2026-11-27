-- 太悦印坊 V1 · D1 (SQLite) 初始结构
-- 约束写在库里：余额、冻结、唯一键、状态取值。多表写入一律 db.batch()（整体提交或整体回滚）。

CREATE TABLE stores (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai'
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  login TEXT NOT NULL,
  display_name TEXT NOT NULL,
  pinyin_initials TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('STUDENT','TEACHER','ADMIN')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DISABLED')),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_iter INTEGER NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 1,
  totp_secret_enc TEXT,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (store_id, login)
);

CREATE TABLE classes (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE'
);

CREATE TABLE class_members (
  class_id TEXT NOT NULL REFERENCES classes(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  member_role TEXT NOT NULL CHECK (member_role IN ('STUDENT','TEACHER')),
  PRIMARY KEY (class_id, user_id, member_role)
);
CREATE INDEX idx_class_members_user ON class_members(user_id);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,               -- SHA-256(令牌)
  user_id TEXT NOT NULL REFERENCES users(id),
  mfa_pending INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip TEXT, ua TEXT,
  revoked_at TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE wallets (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  balance INTEGER NOT NULL DEFAULT 0,
  held INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  CHECK (balance >= 0), CHECK (held >= 0), CHECK (held <= balance)
);

CREATE TABLE point_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('GRANT','DEDUCT','HOLD','RELEASE','CAPTURE','REFUND','REVERSAL')),
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  held_after INTEGER NOT NULL,
  reason_text TEXT,
  actor_id TEXT,
  task_id TEXT,
  grant_batch_id TEXT,
  reverses_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_ledger_user ON point_ledger(user_id, created_at);
CREATE INDEX idx_ledger_created ON point_ledger(created_at);

CREATE TABLE grant_batches (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('ADD','DEDUCT')),
  amount_each INTEGER NOT NULL,
  student_count INTEGER NOT NULL,
  total INTEGER NOT NULL,
  reason_text TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE teacher_daily_quota (
  teacher_id TEXT NOT NULL,
  date TEXT NOT NULL,
  granted INTEGER NOT NULL DEFAULT 0,
  limit_snapshot INTEGER NOT NULL,
  PRIMARY KEY (teacher_id, date),
  CHECK (granted <= limit_snapshot)
);

CREATE TABLE reason_templates (
  id TEXT PRIMARY KEY,
  direction TEXT NOT NULL CHECK (direction IN ('ADD','DEDUCT')),
  label TEXT NOT NULL,
  default_amount INTEGER NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE files (
  key TEXT PRIMARY KEY,               -- R2 key
  kind TEXT NOT NULL,                 -- model_source / handle_stl / cover / font / base_stl / proof / sliced / issue_photo / export
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE models (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'HANDLE' CHECK (kind IN ('HANDLE')),
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('动物','交通','经典')),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','VALIDATING','READY','LISTED','UNLISTED','INVALID')),
  source_key TEXT,
  handle_stl_key TEXT,                -- 已加装 QD18-v1 公轨后的 STL
  cover_key TEXT,
  size_x_mm REAL, size_y_mm REAL, size_z_mm REAL,
  est_grams REAL, est_seconds INTEGER,
  points INTEGER,                     -- 单独定价；NULL = 按规则
  license_note TEXT NOT NULL DEFAULT '',
  invalid_reason TEXT,
  adapter_version TEXT,
  created_by TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE model_price_changes (
  id TEXT PRIMARY KEY, model_id TEXT NOT NULL, from_points INTEGER, to_points INTEGER,
  actor_id TEXT NOT NULL, created_at TEXT NOT NULL
);

CREATE TABLE pricing_rules (
  version INTEGER PRIMARY KEY,
  rules_json TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE fonts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  style_tag TEXT NOT NULL CHECK (style_tag IN ('篆','隶','楷','行','宋','黑')),
  file_key TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  license_note TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE seal_designs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  design_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX idx_designs_owner ON seal_designs(owner_id);

CREATE TABLE printers (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  name TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT 'Bambu Lab P2S',
  serial TEXT NOT NULL UNIQUE,
  lan_ip TEXT NOT NULL,
  access_code_enc TEXT,
  driver TEXT NOT NULL DEFAULT 'LAN' CHECK (driver IN ('LAN','SIMULATED')),
  status TEXT NOT NULL DEFAULT 'OFFLINE' CHECK (status IN ('OFFLINE','IDLE','RESERVED','PRINTING','PAUSED','NEEDS_BED_CLEAR','ERROR','MAINTENANCE')),
  maintenance INTEGER NOT NULL DEFAULT 0,
  maintenance_note TEXT,
  needs_bed_clear INTEGER NOT NULL DEFAULT 0,
  current_task_id TEXT UNIQUE,
  telemetry_json TEXT,
  last_telemetry_at TEXT,
  bed_clear_confirmed_at TEXT,
  bed_clear_confirmed_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE gateways (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  sign_key_enc TEXT NOT NULL,
  version TEXT,
  last_seen_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE print_tasks (
  id TEXT PRIMARY KEY,
  task_no TEXT NOT NULL UNIQUE,
  store_id TEXT NOT NULL REFERENCES stores(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_by_role TEXT NOT NULL,
  handle_model_id TEXT NOT NULL REFERENCES models(id),
  handle_color TEXT NOT NULL,
  base_design_id TEXT REFERENCES seal_designs(id),
  base_color TEXT,
  snapshot_json TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 8),
  handle_points INTEGER NOT NULL,
  base_points INTEGER NOT NULL DEFAULT 0,
  points_total INTEGER NOT NULL CHECK (points_total >= 0),
  rule_version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING_REVIEW','QUEUED','PREPARING','READY','STARTING','PRINTING','PAUSED','COMPLETED','PICKED_UP','EXCEPTION','CANCELLED','REJECTED','CLOSED')),
  captured INTEGER NOT NULL DEFAULT 0,
  review_required INTEGER NOT NULL DEFAULT 0,
  reviewed_by TEXT, reviewed_at TEXT, reject_reason TEXT,
  queue_priority INTEGER NOT NULL DEFAULT 0,
  printer_id TEXT,
  artifact_key TEXT, artifact_sha256 TEXT, proof_key TEXT, base_stl_key TEXT,
  est_seconds INTEGER, est_grams REAL,
  progress INTEGER NOT NULL DEFAULT 0,
  remaining_min INTEGER,
  started_at TEXT, finished_at TEXT,
  picked_up_at TEXT, picked_up_by TEXT,
  pickup_code TEXT,
  cancel_requested_at TEXT, cancel_reason TEXT,
  failure_code TEXT, failure_detail TEXT,
  resolution TEXT CHECK (resolution IN ('REPRINTED','REFUNDED','CLOSED')),
  reprint_of TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  status_changed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((base_design_id IS NULL) = (base_color IS NULL))
);
CREATE INDEX idx_tasks_status ON print_tasks(store_id, status);
CREATE INDEX idx_tasks_student ON print_tasks(student_id, created_at);
CREATE UNIQUE INDEX uq_pickup_code_open ON print_tasks(store_id, pickup_code) WHERE status = 'COMPLETED';

CREATE TABLE task_events (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES print_tasks(id),
  from_status TEXT, to_status TEXT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('USER','GATEWAY','SYSTEM')),
  actor_id TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_task_events_task ON task_events(task_id, created_at);

CREATE TABLE issues (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES print_tasks(id),
  reporter_id TEXT NOT NULL,
  type TEXT NOT NULL,
  description TEXT,
  photo_key TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED')),
  resolution_note TEXT, resolved_by TEXT, resolved_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE gateway_commands (
  id TEXT PRIMARY KEY,
  gateway_id TEXT,
  printer_id TEXT,
  task_id TEXT,
  model_id TEXT,
  type TEXT NOT NULL,
  dedupe_key TEXT UNIQUE,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT','ACKED','DONE','FAILED','EXPIRED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT, acked_at TEXT
);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  link TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_notifications_user ON notifications(user_id, created_at);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE idempotency (
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  status INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  detail_json TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_created ON audit_logs(created_at);

-- 门店（单门店起步）
INSERT INTO stores (id, name, timezone) VALUES ('main', '太悦书法', 'Asia/Shanghai');

-- 初始价格规则 v1（见 data/initial-config.json）
INSERT INTO pricing_rules (version, rules_json, created_by, created_at) VALUES (1,
 '{"handle":{"basePoints":10},"base":{"basePoints":20,"sizeSurcharge":[{"maxSideMm":45,"points":0},{"maxSideMm":60,"points":20}]},"materialPointsPerGram":{"PLA":2,"PETG":3}}',
 NULL, '2026-11-13T00:00:00.000Z');

INSERT INTO reason_templates (id, direction, label, default_amount, sort) VALUES
 ('r1','ADD','课堂表现好',10,1),('r2','ADD','书写进步',20,2),('r3','ADD','作业完成',5,3),('r4','ADD','作品获奖',50,4),
 ('r5','DEDUCT','作业没写完',5,1),('r6','DEDUCT','课堂纪律',5,2);

-- 批处理守卫：在 batch 中紧跟条件 UPDATE 之后执行
--   INSERT INTO guard_fail (x) SELECT 0 WHERE changes() = 0
-- 若上一条 UPDATE 没有改到任何行（状态已变/版本冲突），CHECK 失败，整批回滚。
CREATE TABLE guard_fail (x INTEGER NOT NULL CHECK (x = 1));
