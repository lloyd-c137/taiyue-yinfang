ALTER TABLE printer_file_operations ADD COLUMN metadata_json TEXT;

CREATE TABLE printer_native_operations (
  id TEXT PRIMARY KEY,
  printer_id TEXT NOT NULL REFERENCES printers(id),
  gateway_id TEXT NOT NULL REFERENCES gateways(id),
  actor_id TEXT NOT NULL,
  dedupe_key TEXT UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('TRIAL_START','PAUSE','RESUME','STOP','SPEED')),
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','SENT','ACKED','PRINTING','PAUSED','COMPLETED','FAILED','UNKNOWN')),
  file_name TEXT,
  plate_id INTEGER,
  ams_mapping_json TEXT,
  payload_json TEXT NOT NULL,
  result_json TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  acked_at TEXT,
  telemetry_confirmed_at TEXT,
  completed_at TEXT
);
CREATE INDEX idx_printer_native_operations_printer ON printer_native_operations(printer_id, created_at DESC);
CREATE UNIQUE INDEX idx_printer_native_trial_active ON printer_native_operations(printer_id)
  WHERE kind='TRIAL_START' AND status IN ('QUEUED','SENT','ACKED','PRINTING','PAUSED','UNKNOWN');
CREATE UNIQUE INDEX idx_printer_native_command_active ON printer_native_operations(printer_id)
  WHERE kind<>'TRIAL_START' AND status IN ('QUEUED','SENT','ACKED','UNKNOWN');
