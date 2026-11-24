ALTER TABLE users ADD COLUMN preferred_locale TEXT NOT NULL DEFAULT 'zh-CN' CHECK (preferred_locale IN ('zh-CN','en-US'));
ALTER TABLE tech_owners ADD COLUMN preferred_locale TEXT NOT NULL DEFAULT 'zh-CN' CHECK (preferred_locale IN ('zh-CN','en-US'));

ALTER TABLE printers ADD COLUMN gateway_id TEXT REFERENCES gateways(id);
UPDATE printers SET gateway_id=(SELECT id FROM gateways WHERE gateways.store_id=printers.store_id AND revoked_at IS NULL ORDER BY created_at LIMIT 1)
WHERE gateway_id IS NULL;
ALTER TABLE printers ADD COLUMN connection_status TEXT NOT NULL DEFAULT 'NOT_TESTED';
ALTER TABLE printers ADD COLUMN activation_level TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (activation_level IN ('UNVERIFIED','CONNECTED','PRINT_READY'));
ALTER TABLE printers ADD COLUMN last_connection_test_at TEXT;
ALTER TABLE printers ADD COLUMN last_connection_error TEXT;
ALTER TABLE printers ADD COLUMN certificate_fingerprint TEXT;
ALTER TABLE printers ADD COLUMN firmware_version TEXT;

CREATE TABLE printer_connection_tests (
  id TEXT PRIMARY KEY,
  printer_id TEXT NOT NULL REFERENCES printers(id),
  gateway_id TEXT NOT NULL REFERENCES gateways(id),
  status TEXT NOT NULL CHECK (status IN ('QUEUED','RUNNING','PASS','FAIL','TIMEOUT')),
  network_result TEXT NOT NULL DEFAULT 'NOT_TESTED',
  tls_result TEXT NOT NULL DEFAULT 'NOT_TESTED',
  identity_result TEXT NOT NULL DEFAULT 'NOT_TESTED',
  mqtt_auth_result TEXT NOT NULL DEFAULT 'NOT_TESTED',
  subscribe_result TEXT NOT NULL DEFAULT 'NOT_TESTED',
  telemetry_result TEXT NOT NULL DEFAULT 'NOT_TESTED',
  ftps_result TEXT NOT NULL DEFAULT 'NOT_TESTED',
  error_code TEXT,
  sanitized_details TEXT,
  requested_by TEXT NOT NULL,
  started_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX idx_printer_connection_tests_printer ON printer_connection_tests(printer_id, started_at DESC);
CREATE UNIQUE INDEX idx_printer_connection_test_single_active ON printer_connection_tests(printer_id) WHERE status IN ('QUEUED','RUNNING');
