ALTER TABLE gateways ADD COLUMN connector_id TEXT;
CREATE UNIQUE INDEX idx_gateways_store_connector ON gateways(store_id, connector_id)
WHERE connector_id IS NOT NULL AND revoked_at IS NULL;
DROP TABLE gateway_pairings;
