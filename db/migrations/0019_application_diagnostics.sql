-- Searchable operational diagnostics. Request bodies and credential headers are never stored.
CREATE TABLE app_logs (
  id TEXT PRIMARY KEY,
  level TEXT NOT NULL CHECK (level IN ('DEBUG','INFO','WARN','ERROR')),
  service TEXT NOT NULL,
  event TEXT NOT NULL,
  request_id TEXT,
  actor_id TEXT,
  method TEXT,
  path TEXT,
  status INTEGER,
  duration_ms INTEGER,
  error_code TEXT,
  message TEXT,
  context_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_app_logs_created ON app_logs(created_at DESC);
CREATE INDEX idx_app_logs_level_created ON app_logs(level, created_at DESC);
CREATE INDEX idx_app_logs_request ON app_logs(request_id);
CREATE INDEX idx_app_logs_service_created ON app_logs(service, created_at DESC);
