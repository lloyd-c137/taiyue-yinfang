-- Every pending device command belongs to exactly one store/StoreHub.
ALTER TABLE gateway_commands ADD COLUMN store_id TEXT REFERENCES stores(id);

-- Older config reload commands encoded their printer ID in the dedupe key.
UPDATE gateway_commands
SET printer_id=substr(dedupe_key,8,26)
WHERE type='config.reload' AND printer_id IS NULL AND dedupe_key LIKE 'reload:%'
  AND EXISTS (SELECT 1 FROM printers p WHERE p.id=substr(gateway_commands.dedupe_key,8,26));

WITH command_owners AS (
  SELECT c.id,
    (SELECT MIN(owner_store_id) FROM (
      SELECT store_id AS owner_store_id FROM printers WHERE id=c.printer_id
      UNION SELECT store_id FROM gateways WHERE id=c.gateway_id
      UNION SELECT store_id FROM print_tasks WHERE id=c.task_id
      UNION SELECT u.store_id FROM models m JOIN users u ON u.id=m.created_by WHERE m.id=c.model_id
    ) WHERE owner_store_id IS NOT NULL) AS store_id,
    (SELECT COUNT(DISTINCT owner_store_id) FROM (
      SELECT store_id AS owner_store_id FROM printers WHERE id=c.printer_id
      UNION SELECT store_id FROM gateways WHERE id=c.gateway_id
      UNION SELECT store_id FROM print_tasks WHERE id=c.task_id
      UNION SELECT u.store_id FROM models m JOIN users u ON u.id=m.created_by WHERE m.id=c.model_id
    ) WHERE owner_store_id IS NOT NULL) AS owner_count
  FROM gateway_commands c WHERE c.store_id IS NULL
)
UPDATE gateway_commands SET store_id=(SELECT store_id FROM command_owners WHERE id=gateway_commands.id)
WHERE id IN (SELECT id FROM command_owners WHERE owner_count=1);

CREATE INDEX idx_gateway_commands_store_status_created
  ON gateway_commands(store_id,status,created_at);
