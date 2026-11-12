CREATE TABLE app_config (
  id TEXT PRIMARY KEY CHECK (id = 'singleton'),
  admin_username TEXT NOT NULL,
  admin_password_hash TEXT NOT NULL,
  gateway_token_hash TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
