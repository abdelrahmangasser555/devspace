-- Per-user MCP connections. Secrets are stored only as ciphertext.
-- Connect once; the gateway exposes the same row to every app for that user.

ALTER TABLE mcp_connections ADD COLUMN IF NOT EXISTS url TEXT;
ALTER TABLE mcp_connections ADD COLUMN IF NOT EXISTS auth_kind TEXT NOT NULL DEFAULT 'none';
ALTER TABLE mcp_connections ADD COLUMN IF NOT EXISTS secret_ciphertext TEXT;
ALTER TABLE mcp_connections ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE mcp_connections ADD COLUMN IF NOT EXISTS disconnected_at TIMESTAMPTZ;

ALTER TABLE mcp_connections DROP CONSTRAINT IF EXISTS mcp_connections_kind_check;
ALTER TABLE mcp_connections
  ADD CONSTRAINT mcp_connections_kind_check
  CHECK (kind IN ('http-mcp', 'google-drive'));

ALTER TABLE mcp_connections DROP CONSTRAINT IF EXISTS mcp_connections_auth_kind_check;
ALTER TABLE mcp_connections
  ADD CONSTRAINT mcp_connections_auth_kind_check
  CHECK (auth_kind IN ('none', 'bearer'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_mcp_connections_user_name_active
  ON mcp_connections (user_id, name)
  WHERE disconnected_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_mcp_connections_user_active
  ON mcp_connections (user_id)
  WHERE disconnected_at IS NULL;
