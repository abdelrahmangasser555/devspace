-- Personal brain: rebuildable index of per-user markdown under /workspaces/.devspace/brain.
-- Range 060-069 is reserved for the brain. Markdown on disk stays the source of truth.

CREATE TABLE IF NOT EXISTS brain_projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('auto', 'manual')),
  workspace_project TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  overview TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  search_tsv TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(name, '')), 'A')
    || setweight(to_tsvector('english', coalesce(slug, '')), 'A')
    || setweight(to_tsvector('english', coalesce(overview, '')), 'B')
    || setweight(to_tsvector('english', coalesce(status, '')), 'C')
  ) STORED,
  UNIQUE (user_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_brain_projects_user_list
  ON brain_projects (user_id, updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_brain_projects_search
  ON brain_projects USING GIN (search_tsv);

CREATE TABLE IF NOT EXISTS brain_log_entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES brain_projects(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  kind TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('system', 'agent', 'user')),
  body TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  search_tsv TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(body, '')), 'A')
    || setweight(to_tsvector('english', coalesce(kind, '')), 'B')
  ) STORED
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_brain_log_idempotency
  ON brain_log_entries (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_brain_log_user_day
  ON brain_log_entries (user_id, day DESC, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_brain_log_user_project_day
  ON brain_log_entries (user_id, project_id, day DESC);
CREATE INDEX IF NOT EXISTS idx_brain_log_search
  ON brain_log_entries USING GIN (search_tsv);
CREATE INDEX IF NOT EXISTS idx_brain_log_day
  ON brain_log_entries (day, user_id);

CREATE TABLE IF NOT EXISTS brain_money (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES brain_projects(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  category TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_brain_money_user_day
  ON brain_money (user_id, day DESC, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_brain_money_user_project
  ON brain_money (user_id, project_id, day DESC);

CREATE TABLE IF NOT EXISTS brain_digests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  markdown TEXT NOT NULL,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, day)
);

CREATE INDEX IF NOT EXISTS idx_brain_digests_user_day
  ON brain_digests (user_id, day DESC);

CREATE TABLE IF NOT EXISTS brain_digest_runs (
  id TEXT PRIMARY KEY,
  day DATE NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  cursor_user_id TEXT,
  processed INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_brain_digest_runs_status
  ON brain_digest_runs (status, day DESC);

CREATE TABLE IF NOT EXISTS brain_audit (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  project_slug TEXT,
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_brain_audit_user
  ON brain_audit (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_audit_actor
  ON brain_audit (actor_user_id, created_at DESC);
