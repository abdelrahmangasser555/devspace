-- Signed platform release manifests (Dev Box, Admin, container images, fork pins).

CREATE TABLE IF NOT EXISTS platform_releases (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('stable', 'beta')),
  manifest JSONB NOT NULL,
  signature TEXT NOT NULL,
  created_by TEXT REFERENCES "user"(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (version, channel)
);

CREATE INDEX IF NOT EXISTS idx_platform_releases_channel_created
  ON platform_releases (channel, created_at DESC);
