-- Consumption quota scaffolding per AI provider. Enforcement stays in the AI proxy later.

CREATE TABLE IF NOT EXISTS provider_quotas (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  period TEXT NOT NULL CHECK (period IN ('session', 'weekly', 'monthly', 'other')),
  limit_units BIGINT NOT NULL CHECK (limit_units >= 0),
  used_units BIGINT NOT NULL DEFAULT 0 CHECK (used_units >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider, period)
);

CREATE INDEX IF NOT EXISTS idx_provider_quotas_user
  ON provider_quotas (user_id, provider);
