-- TECH 后台海报素材库：统一上传管理实验海报，创建对照实验时直接选择复用
CREATE TABLE poster_assets (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  title TEXT NOT NULL,
  file_key TEXT NOT NULL REFERENCES files(key),
  note TEXT NOT NULL DEFAULT '',
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE INDEX idx_poster_assets_store ON poster_assets(store_id, archived_at, created_at DESC);
