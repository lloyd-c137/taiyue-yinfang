ALTER TABLE gateways ADD COLUMN slicer_available INTEGER NOT NULL DEFAULT 0 CHECK (slicer_available IN (0,1));
ALTER TABLE gateways ADD COLUMN slice_profiles_json TEXT NOT NULL DEFAULT '[]';

CREATE TABLE model_slice_jobs (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  model_id TEXT NOT NULL REFERENCES models(id),
  requested_by TEXT NOT NULL REFERENCES users(id),
  gateway_id TEXT NOT NULL REFERENCES gateways(id),
  source_key TEXT NOT NULL,
  source_sha256 TEXT NOT NULL CHECK (length(source_sha256)=64),
  nozzle_id TEXT NOT NULL CHECK (nozzle_id IN ('0.2','0.4','0.6','0.8')),
  filament_id TEXT NOT NULL,
  output_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','RUNNING','DONE','FAILED','UNKNOWN')),
  output_sha256 TEXT,
  output_size INTEGER,
  metadata_json TEXT,
  error_code TEXT,
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((status='DONE' AND output_sha256 IS NOT NULL AND output_size IS NOT NULL AND metadata_json IS NOT NULL)
      OR status<>'DONE')
);

CREATE INDEX idx_model_slice_jobs_store_created ON model_slice_jobs(store_id, created_at DESC);
CREATE INDEX idx_model_slice_jobs_gateway_status ON model_slice_jobs(gateway_id, status, updated_at);
