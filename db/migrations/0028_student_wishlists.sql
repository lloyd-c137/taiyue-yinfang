-- Teacher-mediated learning incentives; students still do not log in.
CREATE TABLE student_wishlists (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  model_id TEXT NOT NULL REFERENCES models(id),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','REMOVED')),
  is_goal INTEGER NOT NULL DEFAULT 0 CHECK (is_goal IN (0,1)),
  selected_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  removed_at TEXT
);
CREATE UNIQUE INDEX uq_student_wishlist_active_model ON student_wishlists(store_id,student_id,model_id) WHERE status='ACTIVE';
CREATE UNIQUE INDEX uq_student_wishlist_goal ON student_wishlists(store_id,student_id) WHERE status='ACTIVE' AND is_goal=1;
CREATE INDEX idx_student_wishlist_lookup ON student_wishlists(store_id,student_id,status,updated_at DESC);
