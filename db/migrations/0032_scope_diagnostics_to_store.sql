-- Technical owners must only see diagnostics for their configured store.
ALTER TABLE app_logs ADD COLUMN store_id TEXT REFERENCES stores(id);

CREATE INDEX idx_app_logs_store_service_created
  ON app_logs(store_id, service, created_at DESC);
