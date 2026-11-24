-- Bind cached responses to the exact request and distinguish in-flight writes.
ALTER TABLE idempotency ADD COLUMN request_fingerprint TEXT;
ALTER TABLE idempotency ADD COLUMN state TEXT NOT NULL DEFAULT 'COMPLETED'
  CHECK (state IN ('IN_PROGRESS','COMPLETED','UNKNOWN'));
