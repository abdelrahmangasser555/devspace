-- Keep the confirmed TOTP secret until a replacement is confirmed.
ALTER TABLE user_totp ADD COLUMN IF NOT EXISTS pending_secret_encrypted TEXT;
