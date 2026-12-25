-- Global feature switches. Disabling a feature releases reserved resources.

CREATE TABLE IF NOT EXISTS feature_switches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT REFERENCES "user"(id)
);

CREATE TABLE IF NOT EXISTS feature_reservations (
  id TEXT PRIMARY KEY,
  feature_id TEXT NOT NULL REFERENCES feature_switches(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES "user"(id) ON DELETE CASCADE,
  region_id TEXT REFERENCES regions(id),
  resource_kind TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('reserved', 'released')),
  reserved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_feature_reservations_feature
  ON feature_reservations (feature_id, status);

INSERT INTO feature_switches (id, name, enabled) VALUES
  ('build-service', 'Build service', TRUE),
  ('t3code', 'T3 Code', TRUE),
  ('openbot', 'OpenBot', TRUE)
ON CONFLICT (id) DO NOTHING;
