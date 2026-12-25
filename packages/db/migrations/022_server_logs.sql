-- Log lines forwarded by the node agent. Live streams poll this table; the pooled
-- address cannot use LISTEN/NOTIFY.

CREATE TABLE IF NOT EXISTS server_logs (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  seq BIGINT NOT NULL,
  source TEXT NOT NULL DEFAULT 'agent',
  level TEXT NOT NULL DEFAULT 'info',
  message TEXT NOT NULL,
  logged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (server_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_server_logs_server_time ON server_logs (server_id, logged_at DESC);
CREATE INDEX IF NOT EXISTS idx_server_logs_server_seq ON server_logs (server_id, seq DESC);
