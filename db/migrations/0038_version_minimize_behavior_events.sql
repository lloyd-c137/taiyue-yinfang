-- Version behavior telemetry without rewriting historical values. New events
-- receive a server-validated version and the privacy-minimized field set.
ALTER TABLE events ADD COLUMN schema_version INTEGER NOT NULL DEFAULT 1 CHECK (schema_version IN (1, 2));
