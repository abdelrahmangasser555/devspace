-- Identity, multi-email, per-user sign-in methods, 2FA, roles, and audit history.
-- Does not edit 001. Existing admins keep equivalent access; the first admin becomes owner.

ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "isOwner" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "twoFactorEnforced" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "devboxEnabled" BOOLEAN NOT NULL DEFAULT FALSE;

-- Keep role for display during the transition; authorization no longer reads it.
ALTER TABLE "user" DROP CONSTRAINT IF EXISTS user_role_check;
ALTER TABLE "user" ADD CONSTRAINT user_role_check CHECK (role IN ('developer', 'admin', 'owner'));

CREATE TABLE IF NOT EXISTS user_emails (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (email)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_emails_primary
  ON user_emails (user_id) WHERE is_primary;

CREATE TABLE IF NOT EXISTS auth_providers (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO auth_providers (id, display_name) VALUES
  ('password', 'Email and password'),
  ('github', 'GitHub')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_auth_methods (
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL REFERENCES auth_providers(id),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (user_id, provider_id)
);

CREATE TABLE IF NOT EXISTS user_totp (
  user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  secret_encrypted TEXT NOT NULL,
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_recovery_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('totp', 'setup')),
  sign_in_method TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS setup_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL DEFAULT 'password_setup',
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_by TEXT REFERENCES "user"(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS oauth_states (
  id TEXT PRIMARY KEY,
  state_hash TEXT NOT NULL UNIQUE,
  provider_id TEXT NOT NULL,
  redirect_to TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key TEXT NOT NULL,
  kind TEXT NOT NULL,
  failures INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until TIMESTAMPTZ,
  PRIMARY KEY (key, kind)
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  built_in BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT REFERENCES "user"(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- region_id NULL means the permission applies to every region.
CREATE TABLE IF NOT EXISTS role_permissions (
  id TEXT PRIMARY KEY,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  region_id TEXT REFERENCES regions(id),
  UNIQUE (role_id, permission, region_id)
);

-- UNIQUE treats NULLs as distinct, so all-region grants need a partial unique index.
CREATE UNIQUE INDEX IF NOT EXISTS idx_role_permissions_all_regions
  ON role_permissions (role_id, permission) WHERE region_id IS NULL;

CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  assigned_by TEXT REFERENCES "user"(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS admin_actions (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES "user"(id),
  action TEXT NOT NULL,
  target_user_id TEXT,
  target_role_id TEXT,
  target_region_id TEXT,
  before_json JSONB,
  after_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_actions_created ON admin_actions (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_actions_actor ON admin_actions (actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_actions_target_user ON admin_actions (target_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_actions_region ON admin_actions (target_region_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_emails_user ON user_emails (user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON user_roles (role_id);
CREATE INDEX IF NOT EXISTS idx_setup_links_user ON setup_links (user_id);
CREATE INDEX IF NOT EXISTS idx_challenges_user ON auth_challenges (user_id);

CREATE OR REPLACE FUNCTION prevent_admin_actions_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'admin_actions is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS admin_actions_no_update ON admin_actions;
CREATE TRIGGER admin_actions_no_update
  BEFORE UPDATE OR DELETE ON admin_actions
  FOR EACH ROW EXECUTE PROCEDURE prevent_admin_actions_mutation();

INSERT INTO regions (id, name) VALUES ('roushdy', 'Roushdy')
ON CONFLICT (id) DO NOTHING;

-- Backfill emails and password sign-in for every existing user.
INSERT INTO user_emails (id, user_id, email, is_primary)
SELECT 'eml_' || substr(md5(u.id || lower(u.email)), 1, 24), u.id, lower(u.email), TRUE
FROM "user" u
ON CONFLICT (email) DO NOTHING;

INSERT INTO user_auth_methods (user_id, provider_id, enabled)
SELECT u.id, 'password', TRUE FROM "user" u
ON CONFLICT (user_id, provider_id) DO NOTHING;

INSERT INTO user_auth_methods (user_id, provider_id, enabled)
SELECT u.id, 'github', FALSE FROM "user" u
ON CONFLICT (user_id, provider_id) DO NOTHING;

-- Existing users already used tokens; keep that access until an admin turns it off.
UPDATE "user" SET "devboxEnabled" = TRUE WHERE "devboxEnabled" = FALSE;

-- Built-in administrator role: every permission in every region.
INSERT INTO roles (id, name, description, built_in)
VALUES (
  'role_administrator',
  'Administrator',
  'Equivalent to the previous admin role: every dashboard permission in every region.',
  TRUE
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_permissions (id, role_id, permission, region_id)
SELECT 'rp_' || substr(md5('role_administrator:' || p.permission), 1, 24),
       'role_administrator',
       p.permission,
       NULL
FROM (VALUES
  ('users.view'),
  ('users.create'),
  ('users.edit'),
  ('users.disable'),
  ('users.2fa'),
  ('users.setup_links'),
  ('roles.view'),
  ('roles.manage'),
  ('roles.assign'),
  ('devbox.view'),
  ('devbox.manage'),
  ('allowances.view'),
  ('allowances.manage'),
  ('usage.view'),
  ('history.view'),
  ('servers.view'),
  ('servers.add'),
  ('servers.remove'),
  ('servers.health')
) AS p(permission)
ON CONFLICT DO NOTHING;

-- First existing admin becomes the owner.
UPDATE "user" SET "isOwner" = TRUE, role = 'owner', "updatedAt" = now()
WHERE id = (
  SELECT id FROM "user" WHERE role = 'admin' ORDER BY "createdAt" ASC, id ASC LIMIT 1
);

-- Remaining admins keep equivalent access through the Administrator role.
INSERT INTO user_roles (user_id, role_id)
SELECT u.id, 'role_administrator'
FROM "user" u
WHERE u.role = 'admin' AND u."isOwner" = FALSE
ON CONFLICT DO NOTHING;
