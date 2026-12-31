-- Client label for AI usage (g3-code, openbot, claude-code, codex, grok-build)
-- and indexes for usage-by-user-day / remaining-allowance hot paths.

ALTER TABLE usage_records
  ADD COLUMN IF NOT EXISTS client TEXT NOT NULL DEFAULT 'unknown';

CREATE INDEX IF NOT EXISTS idx_usage_user_provider_day
  ON usage_records (user_id, provider, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_usage_user_client_created
  ON usage_records (user_id, client, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_allowances_user_provider_remaining
  ON allowances (user_id, provider, used_units, reserved_units, limit_units);

CREATE INDEX IF NOT EXISTS idx_usage_records_request
  ON usage_records (request_id);
