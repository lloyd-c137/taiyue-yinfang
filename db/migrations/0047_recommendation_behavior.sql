CREATE TABLE recommendation_behavior (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  model_id TEXT NOT NULL REFERENCES models(id),
  card_seconds REAL NOT NULL DEFAULT 0,
  detail_seconds REAL NOT NULL DEFAULT 0,
  detail_visits INTEGER NOT NULL DEFAULT 0,
  quick_swipes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_recommendation_behavior_lookup ON recommendation_behavior(store_id, student_id, created_at);
CREATE INDEX idx_recommendation_behavior_retention ON recommendation_behavior(created_at);
