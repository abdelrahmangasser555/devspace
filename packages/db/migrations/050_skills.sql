-- Skills marketplace: curated catalogue, user uploads, installs, and audit.
-- Range 050-059 is reserved for the skills library.

INSERT INTO role_permissions (id, role_id, permission, region_id)
SELECT 'rp_' || substr(md5('role_administrator:skills.moderate'), 1, 24),
       'role_administrator',
       'skills.moderate',
       NULL
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS skills_catalogue (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  body TEXT NOT NULL,
  files JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_format TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '1.0.0',
  category TEXT NOT NULL DEFAULT 'general',
  tags TEXT[] NOT NULL DEFAULT '{}',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  visibility TEXT NOT NULL CHECK (visibility IN ('private', 'public')),
  status TEXT NOT NULL CHECK (status IN ('draft', 'pending', 'approved', 'rejected')),
  origin TEXT NOT NULL CHECK (origin IN ('curated', 'upload')),
  owner_user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  search_tsv TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(name, '')), 'A')
    || setweight(to_tsvector('english', coalesce(slug, '')), 'A')
    || setweight(to_tsvector('english', coalesce(description, '')), 'B')
    || setweight(to_tsvector('english', coalesce(category, '')), 'C')
  ) STORED
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_skills_catalogue_curated_slug
  ON skills_catalogue (slug) WHERE origin = 'curated';
CREATE UNIQUE INDEX IF NOT EXISTS idx_skills_catalogue_owner_slug
  ON skills_catalogue (owner_user_id, slug) WHERE owner_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_skills_catalogue_public_slug
  ON skills_catalogue (slug) WHERE visibility = 'public' AND status = 'approved';
CREATE INDEX IF NOT EXISTS idx_skills_catalogue_public_list
  ON skills_catalogue (updated_at DESC, id DESC)
  WHERE visibility = 'public' AND status = 'approved';
CREATE INDEX IF NOT EXISTS idx_skills_catalogue_public_category
  ON skills_catalogue (category, updated_at DESC, id DESC)
  WHERE visibility = 'public' AND status = 'approved';
CREATE INDEX IF NOT EXISTS idx_skills_catalogue_search
  ON skills_catalogue USING GIN (search_tsv);
CREATE INDEX IF NOT EXISTS idx_skills_catalogue_public_search
  ON skills_catalogue USING GIN (search_tsv)
  WHERE visibility = 'public' AND status = 'approved';
CREATE INDEX IF NOT EXISTS idx_skills_catalogue_pending
  ON skills_catalogue (created_at DESC, id)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_skills_catalogue_owner
  ON skills_catalogue (owner_user_id, updated_at DESC)
  WHERE owner_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS skill_installs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL REFERENCES skills_catalogue(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  version TEXT NOT NULL,
  installed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_skill_installs_user
  ON skill_installs (user_id, installed_at DESC);
CREATE INDEX IF NOT EXISTS idx_skill_installs_skill
  ON skill_installs (skill_id);

CREATE TABLE IF NOT EXISTS skill_audit (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  user_id TEXT REFERENCES "user"(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  skill_id TEXT,
  slug TEXT,
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_skill_audit_user
  ON skill_audit (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_skill_audit_actor
  ON skill_audit (actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_skill_audit_skill
  ON skill_audit (skill_id, created_at DESC);
