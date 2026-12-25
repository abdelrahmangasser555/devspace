-- Per-user files for the DevSpace cloud app. The cloud MCP tools read and write these rows.

CREATE TABLE IF NOT EXISTS cloud_files (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, path)
);

CREATE INDEX IF NOT EXISTS idx_cloud_files_user ON cloud_files (user_id);
