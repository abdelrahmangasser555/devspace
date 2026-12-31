-- Per-user G3 Code / Devsist launcher sessions and short-lived handoff tickets.
-- Range 080-089 is reserved for the native dock launcher.

CREATE TABLE IF NOT EXISTS launcher_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  app_id TEXT NOT NULL CHECK (app_id IN ('g3-code', 'openbot')),
  state TEXT NOT NULL CHECK (state IN ('stopped', 'starting', 'ready', 'unhealthy', 'stopping', 'crashed')),
  port INTEGER,
  origin TEXT,
  pid INTEGER,
  executor TEXT NOT NULL DEFAULT 'local',
  version TEXT,
  restart_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  rss_bytes BIGINT,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ready_at TIMESTAMPTZ,
  stopped_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_launcher_sessions_one_live
  ON launcher_sessions (user_id, app_id)
  WHERE state IN ('starting', 'ready', 'unhealthy');

CREATE INDEX IF NOT EXISTS idx_launcher_sessions_user_updated
  ON launcher_sessions (user_id, updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_launcher_sessions_user_app
  ON launcher_sessions (user_id, app_id, created_at DESC);

CREATE TABLE IF NOT EXISTS launcher_handoff_tokens (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES launcher_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  app_id TEXT NOT NULL CHECK (app_id IN ('g3-code', 'openbot')),
  token_hash TEXT NOT NULL UNIQUE,
  origin TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'embed',
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_launcher_handoff_expiry
  ON launcher_handoff_tokens (expires_at);

CREATE INDEX IF NOT EXISTS idx_launcher_handoff_session
  ON launcher_handoff_tokens (session_id, created_at DESC);

CREATE TABLE IF NOT EXISTS launcher_audit (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  app_id TEXT NOT NULL,
  action TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_launcher_audit_user
  ON launcher_audit (user_id, created_at DESC, id DESC);
