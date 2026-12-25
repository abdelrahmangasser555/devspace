-- Analytics filters usage by provider and time across regions.

CREATE INDEX IF NOT EXISTS idx_usage_provider_created ON usage_records (provider, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_created ON usage_records (created_at DESC);
