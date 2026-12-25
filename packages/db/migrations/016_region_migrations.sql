-- Audit trail for moving a user's devbox assignment between regions.

CREATE TABLE IF NOT EXISTS region_migrations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  from_region_id TEXT REFERENCES regions(id),
  to_region_id TEXT NOT NULL REFERENCES regions(id),
  status TEXT NOT NULL CHECK (status IN ('completed', 'failed')),
  reason TEXT NOT NULL DEFAULT '',
  actor_user_id TEXT REFERENCES "user"(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_region_migrations_user
  ON region_migrations (user_id, created_at DESC);
