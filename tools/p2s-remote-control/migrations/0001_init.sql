PRAGMA foreign_keys = ON;

CREATE TABLE commands (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type = 'light'),
  value TEXT NOT NULL CHECK (value IN ('on', 'off')),
  status TEXT NOT NULL CHECK (status IN ('QUEUED', 'CLAIMED', 'SUCCEEDED', 'FAILED', 'UNKNOWN', 'EXPIRED')),
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  claimed_at TEXT,
  completed_at TEXT,
  result TEXT,
  error TEXT,
  requested_by TEXT NOT NULL,
  physical_confirmed_at TEXT,
  physical_confirmed_by TEXT,
  UNIQUE (device_id, idempotency_key)
);

CREATE UNIQUE INDEX commands_one_active_per_device
  ON commands(device_id) WHERE status IN ('QUEUED', 'CLAIMED', 'UNKNOWN');
CREATE INDEX commands_queue ON commands(device_id, status, created_at);

CREATE TABLE command_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  command_id TEXT NOT NULL REFERENCES commands(id),
  event TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT 'gateway',
  detail TEXT
);

CREATE TABLE device_status (
  device_id TEXT PRIMARY KEY,
  last_seen TEXT NOT NULL,
  telemetry_at TEXT,
  mqtt_connected INTEGER NOT NULL CHECK (mqtt_connected IN (0, 1)),
  telemetry_fresh INTEGER NOT NULL CHECK (telemetry_fresh IN (0, 1)),
  printer_state TEXT,
  light_state TEXT CHECK (light_state IS NULL OR light_state IN ('on', 'off', 'flashing')),
  progress_percent INTEGER
);

CREATE TABLE rate_limits (
  actor TEXT PRIMARY KEY,
  window_started_at INTEGER NOT NULL,
  request_count INTEGER NOT NULL
);
