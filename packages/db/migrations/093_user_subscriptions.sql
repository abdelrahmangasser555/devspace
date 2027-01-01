-- Phase 16: Per-user BYOK ("My subscriptions") provider credentials and routing mode.
-- Strictly additive. Credentials are encrypted at rest with DEVSPACE_PROXY_KEK.

CREATE TABLE IF NOT EXISTS user_provider_credentials (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('claude', 'codex', 'grok', 'openrouter')),
  mode TEXT NOT NULL DEFAULT 'pooled' CHECK (mode IN ('pooled', 'own')),
  auth_type TEXT NOT NULL DEFAULT 'api_key' CHECK (auth_type IN ('api_key', 'oauth_token', 'subscription_token')),
  credential_ciphertext TEXT,
  credential_iv TEXT,
  credential_tag TEXT,
  credential_last4 TEXT NOT NULL DEFAULT '',
  base_url TEXT,
  last_tested_at TIMESTAMPTZ,
  last_test_ok BOOLEAN,
  last_status_code INTEGER,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_user_provider_creds_user
  ON user_provider_credentials (user_id);
