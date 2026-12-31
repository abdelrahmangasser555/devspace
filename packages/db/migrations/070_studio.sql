-- Studio artefacts, on-demand render jobs, stream tickets, and invoices.
-- Range 070-079 is reserved for video / presentations / finance.

CREATE TABLE IF NOT EXISTS studio_artifacts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('video', 'presentations', 'finance')),
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  project TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  path TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind, slug)
);

CREATE INDEX IF NOT EXISTS idx_studio_artifacts_user_list
  ON studio_artifacts (user_id, kind, updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS studio_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  idempotency_key TEXT,
  artifact_id TEXT REFERENCES studio_artifacts(id) ON DELETE SET NULL,
  input_revision INTEGER,
  progress INTEGER NOT NULL DEFAULT 0,
  output_path TEXT,
  error TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  lease_until TIMESTAMPTZ,
  heartbeat_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_studio_jobs_idempotency
  ON studio_jobs (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_studio_jobs_queued
  ON studio_jobs (created_at, id)
  WHERE state = 'queued';
CREATE INDEX IF NOT EXISTS idx_studio_jobs_user_created
  ON studio_jobs (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_studio_jobs_running
  ON studio_jobs (user_id, state)
  WHERE state IN ('queued', 'running');

CREATE TABLE IF NOT EXISTS studio_stream_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  path TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_studio_stream_expiry
  ON studio_stream_tickets (expires_at);

CREATE TABLE IF NOT EXISTS studio_invoices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  number INTEGER,
  state TEXT NOT NULL CHECK (state IN ('draft', 'issued', 'paid', 'void')),
  customer TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EGP',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  total_minor BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_studio_invoices_number
  ON studio_invoices (user_id, number)
  WHERE number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_studio_invoices_user
  ON studio_invoices (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS studio_audit (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  artifact_id TEXT,
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_studio_audit_user
  ON studio_audit (user_id, created_at DESC);
