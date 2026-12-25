-- DevSpace core schema. Company ownership is nullable so a later company
-- dashboard can attach without rewriting users, allowances, or usage.

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS regions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Better Auth core tables. Extra DevSpace columns live on "user".
CREATE TABLE IF NOT EXISTS "user" (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  "emailVerified" BOOLEAN NOT NULL DEFAULT FALSE,
  image TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  role TEXT NOT NULL DEFAULT 'developer' CHECK (role IN ('developer', 'admin')),
  disabled BOOLEAN NOT NULL DEFAULT FALSE,
  "companyId" TEXT REFERENCES companies(id),
  "regionId" TEXT REFERENCES regions(id)
);

CREATE TABLE IF NOT EXISTS session (
  id TEXT PRIMARY KEY,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  token TEXT NOT NULL UNIQUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "userId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS account (
  id TEXT PRIMARY KEY,
  "accountId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  "accessToken" TEXT,
  "refreshToken" TEXT,
  "idToken" TEXT,
  "accessTokenExpiresAt" TIMESTAMPTZ,
  "refreshTokenExpiresAt" TIMESTAMPTZ,
  scope TEXT,
  password TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS verification (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Linked identity providers. Email/password is provider = 'credential'.
-- Another IdP can add rows here later without changing users.
CREATE TABLE IF NOT EXISTS identity_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, subject)
);

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  company_id TEXT REFERENCES companies(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plan_allowances (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  meter_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('session', 'weekly', 'monthly', 'other')),
  label TEXT NOT NULL,
  limit_units BIGINT NOT NULL CHECK (limit_units >= 0),
  window_duration_mins INTEGER,
  UNIQUE (plan_id, provider, meter_id)
);

-- Per-user allowance meters. Several meters per provider are allowed.
CREATE TABLE IF NOT EXISTS allowances (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  company_id TEXT REFERENCES companies(id),
  provider TEXT NOT NULL,
  meter_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('session', 'weekly', 'monthly', 'other')),
  label TEXT NOT NULL,
  limit_units BIGINT NOT NULL CHECK (limit_units >= 0),
  used_units BIGINT NOT NULL DEFAULT 0 CHECK (used_units >= 0),
  reserved_units BIGINT NOT NULL DEFAULT 0 CHECK (reserved_units >= 0),
  window_duration_mins INTEGER,
  resets_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider, meter_id)
);

CREATE TABLE IF NOT EXISTS allowance_reservations (
  id TEXT PRIMARY KEY,
  allowance_id TEXT NOT NULL REFERENCES allowances(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  units BIGINT NOT NULL CHECK (units > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

-- DevSpace tokens: only a SHA-256 hash is stored. Prefix is for display.
CREATE TABLE IF NOT EXISTS devspace_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS usage_records (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  company_id TEXT REFERENCES companies(id),
  token_id TEXT REFERENCES devspace_tokens(id),
  provider TEXT NOT NULL,
  meter_id TEXT,
  units BIGINT NOT NULL CHECK (units >= 0),
  input_tokens BIGINT NOT NULL DEFAULT 0,
  output_tokens BIGINT NOT NULL DEFAULT 0,
  request_id TEXT,
  status TEXT NOT NULL DEFAULT 'complete',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Pooled upstream accounts stay admin-only. Users never see these rows.
CREATE TABLE IF NOT EXISTS pooled_accounts (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  region_id TEXT REFERENCES regions(id),
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Future MCP connections: connect once, reuse in every app.
CREATE TABLE IF NOT EXISTS mcp_connections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  company_id TEXT REFERENCES companies(id),
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_session_user ON session ("userId");
CREATE INDEX IF NOT EXISTS idx_account_user ON account ("userId");
CREATE INDEX IF NOT EXISTS idx_tokens_user ON devspace_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_allowances_user ON allowances (user_id);
CREATE INDEX IF NOT EXISTS idx_usage_user ON usage_records (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reservations_exp ON allowance_reservations (expires_at);

INSERT INTO regions (id, name) VALUES ('local', 'Local')
ON CONFLICT (id) DO NOTHING;
