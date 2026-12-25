-- Reserve a sign-in attempt before the password or code is checked.
-- pending is cleared when the attempt finishes, and expired pending rows
-- cannot keep an account locked after a crashed request.
ALTER TABLE auth_rate_limits ADD COLUMN IF NOT EXISTS pending INTEGER NOT NULL DEFAULT 0;
ALTER TABLE auth_rate_limits ADD COLUMN IF NOT EXISTS pending_expires_at TIMESTAMPTZ;
