-- Pin a user to one PC so the OpenBot pod and the T3 Code pod land on the same machine.

CREATE TABLE IF NOT EXISTS user_server_pins (
  user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  server_id TEXT NOT NULL REFERENCES servers(id),
  region_id TEXT NOT NULL REFERENCES regions(id),
  pinned_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_server_pins_server ON user_server_pins (server_id);
