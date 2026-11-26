CREATE TABLE student_favorites (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  model_id TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, model_id)
);

CREATE INDEX idx_student_favorites_model ON student_favorites(model_id);
