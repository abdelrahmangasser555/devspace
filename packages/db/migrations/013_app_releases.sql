-- App releases keep the previous version so an admin can roll back immediately.

CREATE TABLE IF NOT EXISTS app_releases (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL CHECK (app_id IN ('t3code', 'openbot')),
  version TEXT NOT NULL,
  notes TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'stable' CHECK (channel IN ('stable', 'beta', 'canary')),
  created_by TEXT REFERENCES "user"(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (app_id, version)
);

CREATE TABLE IF NOT EXISTS app_release_state (
  app_id TEXT NOT NULL CHECK (app_id IN ('t3code', 'openbot')),
  channel TEXT NOT NULL CHECK (channel IN ('stable', 'beta', 'canary')),
  current_release_id TEXT REFERENCES app_releases(id),
  previous_release_id TEXT REFERENCES app_releases(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (app_id, channel)
);

CREATE INDEX IF NOT EXISTS idx_app_releases_app_channel
  ON app_releases (app_id, channel, created_at DESC);
