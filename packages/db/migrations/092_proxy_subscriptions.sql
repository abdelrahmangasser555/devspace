-- Phase 16: Pooled proxy subscriptions (encrypted at rest) and per-user allowed providers.
-- Strictly additive so existing databases (including Neon dev) upgrade without data loss.

ALTER TABLE pooled_accounts
  ADD COLUMN IF NOT EXISTS auth_type TEXT NOT NULL DEFAULT 'api_key'
    CHECK (auth_type IN ('api_key', 'oauth_token', 'subscription_token')),
  ADD COLUMN IF NOT EXISTS credential_ciphertext TEXT,
  ADD COLUMN IF NOT EXISTS credential_iv TEXT,
  ADD COLUMN IF NOT EXISTS credential_tag TEXT,
  ADD COLUMN IF NOT EXISTS credential_last4 TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS upstream_url TEXT,
  ADD COLUMN IF NOT EXISTS weight INTEGER NOT NULL DEFAULT 1 CHECK (weight >= 1 AND weight <= 100),
  ADD COLUMN IF NOT EXISTS max_concurrency INTEGER NOT NULL DEFAULT 4 CHECK (max_concurrency >= 1 AND max_concurrency <= 128),
  ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS cooldown_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error TEXT,
  ADD COLUMN IF NOT EXISTS last_status_code INTEGER,
  ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_tested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_test_ok BOOLEAN,
  ADD COLUMN IF NOT EXISTS requests_total BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS errors_total BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rate_limits_total BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS units_total BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_pooled_accounts_provider_enabled
  ON pooled_accounts (provider, enabled, cooldown_until);

ALTER TABLE "user"
  ADD COLUMN IF NOT EXISTS allowed_providers TEXT[];

ALTER TABLE usage_records
  ADD COLUMN IF NOT EXISTS pooled_account_id TEXT REFERENCES pooled_accounts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_usage_records_pooled_account
  ON usage_records (pooled_account_id, created_at DESC)
  WHERE pooled_account_id IS NOT NULL;
