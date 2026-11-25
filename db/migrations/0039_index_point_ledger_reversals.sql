-- Keep analytics and audit queries that exclude reversed point entries indexed.
CREATE INDEX IF NOT EXISTS idx_ledger_reverses_id ON point_ledger(reverses_id);
