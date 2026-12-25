-- Region-scoped Linux PCs. The node token secret is returned once; only the hash is stored.

CREATE TABLE IF NOT EXISTS servers (
  id TEXT PRIMARY KEY,
  region_id TEXT NOT NULL REFERENCES regions(id),
  hostname TEXT NOT NULL,
  address TEXT NOT NULL,
  ssh_port INTEGER NOT NULL DEFAULT 22 CHECK (ssh_port > 0 AND ssh_port <= 65535),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'online', 'offline', 'removed')),
  node_token_hash TEXT NOT NULL UNIQUE,
  node_token_prefix TEXT NOT NULL,
  last_heartbeat_at TIMESTAMPTZ,
  last_heartbeat_ok BOOLEAN,
  last_heartbeat_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at TIMESTAMPTZ,
  UNIQUE (region_id, hostname)
);

CREATE INDEX IF NOT EXISTS idx_servers_region ON servers (region_id) WHERE removed_at IS NULL;
