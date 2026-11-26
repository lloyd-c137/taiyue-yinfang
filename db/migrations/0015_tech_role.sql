-- V1.3 技术员（TECH）身份：只进「技术员后台」处理订单（手动打印）；管理员后台不再出现打印相关内容
-- SQLite 不能改 CHECK 约束，按 0012 的做法重建 users 表
PRAGMA defer_foreign_keys = on;
CREATE TABLE users_new (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  login TEXT NOT NULL,
  display_name TEXT NOT NULL,
  pinyin_initials TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('STUDENT','TEACHER','ADMIN','TECH')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DISABLED')),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_iter INTEGER NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 1,
  totp_secret_enc TEXT,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  onboarding_json TEXT NOT NULL DEFAULT '{}',
  UNIQUE (store_id, login)
);
INSERT INTO users_new (id, store_id, login, display_name, pinyin_initials, role, status, password_hash, password_salt, password_iter, must_change_password,
  totp_secret_enc, failed_logins, locked_until, last_login_at, created_at, updated_at, onboarding_json)
  SELECT id, store_id, login, display_name, pinyin_initials, role, status, password_hash, password_salt, password_iter, must_change_password,
  totp_secret_enc, failed_logins, locked_until, last_login_at, created_at, updated_at, onboarding_json FROM users;
DROP TABLE users;
ALTER TABLE users_new RENAME TO users;
PRAGMA defer_foreign_keys = off;
