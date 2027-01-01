-- Shared MCP marketplace: curated catalogue, multi-account connections,
-- OAuth PKCE state, envelope-encrypted secrets, per-app tokens, and audit.
-- Range 100-109 is reserved for the MCP / skills marketplace backend.

INSERT INTO role_permissions (id, role_id, permission, region_id)
SELECT 'rp_' || substr(md5('role_administrator:marketplace.manage'), 1, 24),
       'role_administrator',
       'marketplace.manage',
       NULL
ON CONFLICT DO NOTHING;

ALTER TABLE devspace_tokens ADD COLUMN IF NOT EXISTS app_id TEXT;
ALTER TABLE devspace_tokens DROP CONSTRAINT IF EXISTS devspace_tokens_app_id_check;
ALTER TABLE devspace_tokens
  ADD CONSTRAINT devspace_tokens_app_id_check
  CHECK (app_id IS NULL OR app_id IN ('g3-code', 'openbot'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_devspace_tokens_user_app_active
  ON devspace_tokens (user_id, app_id)
  WHERE revoked_at IS NULL AND app_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS mcp_catalogue_entries (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  publisher TEXT NOT NULL,
  icon TEXT,
  categories TEXT[] NOT NULL DEFAULT '{}',
  description TEXT NOT NULL,
  docs_url TEXT,
  transport JSONB NOT NULL,
  auth JSONB NOT NULL,
  config_schema JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL CHECK (status IN ('verified', 'unverified', 'deprecated')),
  verification JSONB NOT NULL DEFAULT '{}'::jsonb,
  origin TEXT NOT NULL CHECK (origin IN ('curated', 'admin')),
  enabled BOOLEAN NOT NULL DEFAULT true,
  version TEXT NOT NULL DEFAULT '1.0.0',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  search_tsv TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(name, '')), 'A')
    || setweight(to_tsvector('english', coalesce(slug, '')), 'A')
    || setweight(to_tsvector('english', coalesce(publisher, '')), 'B')
    || setweight(to_tsvector('english', coalesce(description, '')), 'C')
  ) STORED
);

CREATE INDEX IF NOT EXISTS idx_mcp_catalogue_list
  ON mcp_catalogue_entries (enabled DESC, name ASC, id ASC)
  WHERE enabled;
CREATE INDEX IF NOT EXISTS idx_mcp_catalogue_status
  ON mcp_catalogue_entries (status, name ASC);
CREATE INDEX IF NOT EXISTS idx_mcp_catalogue_search
  ON mcp_catalogue_entries USING GIN (search_tsv);
CREATE INDEX IF NOT EXISTS idx_mcp_catalogue_categories
  ON mcp_catalogue_entries USING GIN (categories);

CREATE TABLE IF NOT EXISTS mcp_marketplace_connections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  company_id TEXT,
  catalogue_id TEXT REFERENCES mcp_catalogue_entries(id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  slug TEXT NOT NULL,
  transport JSONB NOT NULL,
  auth_kind TEXT NOT NULL CHECK (auth_kind IN ('none', 'oauth2', 'api_key', 'aws', 'bearer')),
  secret_ciphertext TEXT,
  oauth_tokens_ciphertext TEXT,
  enabled BOOLEAN NOT NULL DEFAULT true,
  enabled_apps JSONB NOT NULL DEFAULT '{"g3-code":true,"openbot":true}'::jsonb,
  health JSONB,
  custom BOOLEAN NOT NULL DEFAULT false,
  allow_private_url BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  disconnected_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_mcp_mkt_conn_user_slug_active
  ON mcp_marketplace_connections (user_id, slug)
  WHERE disconnected_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_mcp_mkt_conn_user_active
  ON mcp_marketplace_connections (user_id, created_at ASC)
  WHERE disconnected_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_mcp_mkt_conn_catalogue
  ON mcp_marketplace_connections (catalogue_id)
  WHERE disconnected_at IS NULL;

CREATE TABLE IF NOT EXISTS mcp_oauth_states (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES mcp_marketplace_connections(id) ON DELETE CASCADE,
  state TEXT NOT NULL UNIQUE,
  code_verifier_ciphertext TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mcp_oauth_states_expires
  ON mcp_oauth_states (expires_at);

CREATE TABLE IF NOT EXISTS mcp_connection_audit (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  connection_id TEXT,
  action TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mcp_connection_audit_user
  ON mcp_connection_audit (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mcp_connection_audit_connection
  ON mcp_connection_audit (connection_id, created_at DESC);

CREATE TABLE IF NOT EXISTS mcp_marketplace_idempotency (
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, idempotency_key)
);
