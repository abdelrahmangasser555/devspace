-- Desktop OS: RBAC role presets, workspaces, desktop preferences and policies,
-- release apps for the desktop shells, and richer device telemetry.

INSERT INTO regions (id, name) VALUES ('cairo', 'Cairo'), ('alex', 'Alexandria')
ON CONFLICT (id) DO NOTHING;

-- Role presets used by the admin desktop RBAC editor.
INSERT INTO roles (id, name, description, built_in) VALUES
  ('role_region_admin', 'Region Admin', 'Full control inside the regions granted to the admin.', TRUE),
  ('role_operator', 'Operator', 'Server health, logs, and releases.', TRUE),
  ('role_developer', 'Developer', 'Dev-box user. No admin routes.', TRUE)
ON CONFLICT (id) DO NOTHING;

-- Region Admin preset: user, devbox, quota, server and usage permissions.
-- Region scope is applied per assignment through role_permissions rows that the
-- assignment copies, so the preset itself is stored without a region and the
-- assignment endpoint writes region-scoped grants for the chosen regions.
INSERT INTO role_permissions (id, role_id, permission, region_id)
SELECT 'rp_' || substr(md5('role_operator:' || p.permission), 1, 24), 'role_operator', p.permission, NULL
FROM (VALUES ('servers.view'), ('servers.health'), ('releases.view'), ('releases.manage'), ('usage.view')) AS p(permission)
ON CONFLICT DO NOTHING;

-- Desktop workspaces shown in the dev-box Explorer.
CREATE TABLE IF NOT EXISTS devbox_workspaces (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  repo_url TEXT,
  branch TEXT NOT NULL DEFAULT 'main',
  dirty_files INTEGER NOT NULL DEFAULT 0,
  container_state TEXT NOT NULL DEFAULT 'stopped' CHECK (container_state IN ('running', 'stopped', 'starting', 'error')),
  last_opened_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_devbox_workspaces_user ON devbox_workspaces (user_id, updated_at DESC);

-- Per-user desktop preferences synced from the desktop apps.
CREATE TABLE IF NOT EXISTS desktop_preferences (
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  surface TEXT NOT NULL CHECK (surface IN ('dev-box', 'admin')),
  prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, surface)
);

-- Global desktop policy set by admins.
CREATE TABLE IF NOT EXISTS desktop_policies (
  id TEXT PRIMARY KEY,
  policy JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT REFERENCES "user"(id)
);

-- Releases for the desktop shells and G3 Code, alongside T3 Code and OpenBot.
ALTER TABLE app_releases DROP CONSTRAINT IF EXISTS app_releases_app_id_check;
ALTER TABLE app_releases ADD CONSTRAINT app_releases_app_id_check
  CHECK (app_id IN ('t3code', 'openbot', 'dev-box', 'g3-code', 'admin-desktop'));
ALTER TABLE app_release_state DROP CONSTRAINT IF EXISTS app_release_state_app_id_check;
ALTER TABLE app_release_state ADD CONSTRAINT app_release_state_app_id_check
  CHECK (app_id IN ('t3code', 'openbot', 'dev-box', 'g3-code', 'admin-desktop'));

-- Richer device telemetry reported by node agents (optional columns).
ALTER TABLE server_metrics ADD COLUMN IF NOT EXISTS telemetry_json JSONB;
