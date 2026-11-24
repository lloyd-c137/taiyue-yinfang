CREATE TABLE printer_file_operations (
  id TEXT PRIMARY KEY,
  printer_id TEXT NOT NULL REFERENCES printers(id),
  gateway_id TEXT NOT NULL REFERENCES gateways(id),
  actor_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('LIST','UPLOAD')),
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','RUNNING','DONE','FAILED','UNKNOWN')),
  file_name TEXT,
  object_key TEXT,
  expected_size INTEGER,
  expected_sha256 TEXT,
  progress_bytes INTEGER NOT NULL DEFAULT 0,
  progress_total INTEGER NOT NULL DEFAULT 0,
  result_json TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX idx_printer_file_operations_printer ON printer_file_operations(printer_id, created_at DESC);
CREATE INDEX idx_printer_file_operations_gateway_status ON printer_file_operations(gateway_id, status, created_at);
