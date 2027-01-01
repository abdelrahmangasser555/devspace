-- Per-user workspace volume metadata: PVC, quota, idle sleep.

CREATE TABLE IF NOT EXISTS user_workspaces (
  user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  pvc_name TEXT NOT NULL,
  storage_class TEXT NOT NULL DEFAULT 'longhorn-rwx',
  quota_bytes BIGINT NOT NULL CHECK (quota_bytes > 0),
  used_bytes BIGINT NOT NULL DEFAULT 0 CHECK (used_bytes >= 0),
  sleep_state TEXT NOT NULL DEFAULT 'sleeping' CHECK (sleep_state IN ('awake', 'sleeping')),
  last_wake_ms INTEGER,
  last_sleep_at TIMESTAMPTZ,
  last_wake_at TIMESTAMPTZ,
  snapshot_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_workspaces_sleep
  ON user_workspaces (sleep_state, updated_at DESC);
