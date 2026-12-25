-- Default setup for new users' devboxes, including a default OpenBot instance.
-- region_id NULL is the global default. A region row overrides it.

CREATE TABLE IF NOT EXISTS devbox_defaults (
  id TEXT PRIMARY KEY,
  region_id TEXT REFERENCES regions(id),
  apps JSONB NOT NULL,
  channel TEXT NOT NULL DEFAULT 'stable' CHECK (channel IN ('stable', 'beta', 'canary')),
  openbot_instance JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT REFERENCES "user"(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_devbox_defaults_region
  ON devbox_defaults (region_id) WHERE region_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_devbox_defaults_global
  ON devbox_defaults ((region_id IS NULL)) WHERE region_id IS NULL;

INSERT INTO devbox_defaults (id, region_id, apps, channel, openbot_instance)
VALUES (
  'defaults_global',
  NULL,
  '["t3code","openbot"]'::jsonb,
  'stable',
  '{"enabled":true,"instanceId":"default","displayName":"DevSpace OpenBot"}'::jsonb
)
ON CONFLICT (id) DO NOTHING;
