-- Per-user apps and release channels for A/B testing.

CREATE TABLE IF NOT EXISTS user_devbox_apps (
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  app_id TEXT NOT NULL CHECK (app_id IN ('t3code', 'openbot')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  channel TEXT NOT NULL DEFAULT 'stable' CHECK (channel IN ('stable', 'beta', 'canary')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, app_id)
);

CREATE INDEX IF NOT EXISTS idx_user_devbox_apps_channel
  ON user_devbox_apps (app_id, channel);
