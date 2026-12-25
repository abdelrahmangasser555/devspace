-- Latest and historical device metrics reported by the node agent.

CREATE TABLE IF NOT EXISTS server_heartbeats (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  ok BOOLEAN NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  cpu_percent DOUBLE PRECISION,
  memory_used_bytes BIGINT,
  memory_total_bytes BIGINT,
  disk_used_bytes BIGINT,
  disk_total_bytes BIGINT,
  gpu_count INTEGER NOT NULL DEFAULT 0,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS server_metrics (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  cpu_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
  cpu_cores INTEGER NOT NULL DEFAULT 1,
  memory_total_bytes BIGINT NOT NULL DEFAULT 0,
  memory_used_bytes BIGINT NOT NULL DEFAULT 0,
  memory_available_bytes BIGINT NOT NULL DEFAULT 0,
  disks_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  gpus_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  network_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_server_heartbeats_server ON server_heartbeats (server_id, collected_at DESC);
CREATE INDEX IF NOT EXISTS idx_server_metrics_server ON server_metrics (server_id, collected_at DESC);
