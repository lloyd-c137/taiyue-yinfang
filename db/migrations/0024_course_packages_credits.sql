-- V2.0: enrollment facts and independent immutable course-credit ledger.
-- No legacy attendance or point history is backfilled into this ledger.
CREATE TABLE enrollments (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  course_type TEXT NOT NULL,
  enrolled_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','PAUSED','COMPLETED','CANCELLED')),
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_enrollments_student ON enrollments(store_id, student_id, enrolled_at DESC);

CREATE TABLE course_packages (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  enrollment_id TEXT REFERENCES enrollments(id),
  name TEXT NOT NULL,
  purchased_credits INTEGER NOT NULL DEFAULT 0 CHECK (purchased_credits >= 0),
  gifted_credits INTEGER NOT NULL DEFAULT 0 CHECK (gifted_credits >= 0),
  paid_amount_cents INTEGER CHECK (paid_amount_cents IS NULL OR paid_amount_cents >= 0),
  purchased_at TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','PAUSED','COMPLETED','REFUNDED')),
  note TEXT,
  create_key TEXT NOT NULL UNIQUE,
  request_fingerprint TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0 CHECK (version >= 0),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (purchased_credits + gifted_credits > 0),
  CHECK (expires_at IS NULL OR expires_at > valid_from)
);
CREATE INDEX idx_course_packages_student ON course_packages(store_id, student_id, purchased_at DESC);
CREATE INDEX idx_course_packages_status ON course_packages(store_id, status, expires_at);

CREATE TABLE course_credit_ledger (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  package_id TEXT NOT NULL REFERENCES course_packages(id),
  kind TEXT NOT NULL CHECK (kind IN ('PURCHASE','GIFT','CONSUME','REFUND','EXPIRE','ADJUSTMENT','REVERSAL')),
  credits_delta INTEGER NOT NULL CHECK (credits_delta <> 0),
  amount_cents INTEGER CHECK (amount_cents IS NULL OR amount_cents >= 0),
  reference_type TEXT,
  reference_id TEXT,
  reason TEXT,
  actor_id TEXT NOT NULL REFERENCES users(id),
  reverses_id TEXT REFERENCES course_credit_ledger(id),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  CHECK (
    (kind IN ('PURCHASE','GIFT') AND credits_delta > 0) OR
    (kind IN ('CONSUME','REFUND','EXPIRE') AND credits_delta < 0) OR
    kind IN ('ADJUSTMENT','REVERSAL')
  ),
  CHECK ((kind = 'REVERSAL') = (reverses_id IS NOT NULL))
);
CREATE INDEX idx_course_credit_student ON course_credit_ledger(store_id, student_id, created_at DESC);
CREATE INDEX idx_course_credit_package ON course_credit_ledger(package_id, created_at, id);
CREATE UNIQUE INDEX uq_course_credit_reversal ON course_credit_ledger(reverses_id) WHERE reverses_id IS NOT NULL;
CREATE UNIQUE INDEX uq_lesson_session_consumed_once ON course_credit_ledger(store_id,student_id,reference_id)
  WHERE kind='CONSUME' AND reference_type='lesson_session' AND reference_id IS NOT NULL;
