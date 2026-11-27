CREATE TABLE legacy_account_mappings (
  source_system TEXT NOT NULL CHECK (source_system='TECH_OWNER'),
  source_account_id TEXT NOT NULL,
  user_id TEXT REFERENCES users(id),
  store_id TEXT NOT NULL REFERENCES stores(id),
  outcome TEXT NOT NULL CHECK (outcome IN ('MIGRATED','MAIN_ACCOUNT_WINS')),
  approval_ref TEXT NOT NULL,
  approved_by TEXT NOT NULL REFERENCES users(id),
  approved_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK ((outcome='MIGRATED' AND user_id IS NOT NULL) OR (outcome='MAIN_ACCOUNT_WINS' AND user_id IS NULL)),
  PRIMARY KEY (source_system, source_account_id),
  UNIQUE (source_system, user_id)
);

CREATE INDEX idx_legacy_account_mappings_user ON legacy_account_mappings(user_id);

CREATE TRIGGER legacy_account_mappings_scope_insert
BEFORE INSERT ON legacy_account_mappings
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM users WHERE id=NEW.approved_by AND store_id=NEW.store_id
      AND role IN ('ADMIN','TECH') AND status='ACTIVE'
  ) THEN RAISE(ABORT, 'legacy account approver must be an active same-store administrator') END;
  SELECT CASE WHEN NEW.outcome='MIGRATED' AND NOT EXISTS (
    SELECT 1 FROM users WHERE id=NEW.user_id AND store_id=NEW.store_id AND role='TECH'
  ) THEN RAISE(ABORT, 'migrated account must be a same-store TECH user') END;
END;

CREATE TRIGGER legacy_account_mappings_immutable_update
BEFORE UPDATE ON legacy_account_mappings
BEGIN
  SELECT RAISE(ABORT, 'legacy account mapping records are immutable');
END;

CREATE TRIGGER legacy_account_mappings_immutable_delete
BEFORE DELETE ON legacy_account_mappings
BEGIN
  SELECT RAISE(ABORT, 'legacy account mapping records are immutable');
END;
