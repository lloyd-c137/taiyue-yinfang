CREATE TABLE gateway_pairings (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  code_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  gateway_id TEXT REFERENCES gateways(id)
);
CREATE UNIQUE INDEX idx_gateway_pairings_one_active_store ON gateway_pairings(store_id) WHERE used_at IS NULL;
CREATE INDEX idx_gateway_pairings_expiry ON gateway_pairings(expires_at);
