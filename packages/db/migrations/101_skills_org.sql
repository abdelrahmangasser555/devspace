-- Org-wide skills: an admin can publish a skill to every user in the company.

ALTER TABLE skills_catalogue DROP CONSTRAINT IF EXISTS skills_catalogue_visibility_check;
ALTER TABLE skills_catalogue
  ADD CONSTRAINT skills_catalogue_visibility_check
  CHECK (visibility IN ('private', 'public', 'org'));

ALTER TABLE skills_catalogue DROP CONSTRAINT IF EXISTS skills_catalogue_origin_check;
ALTER TABLE skills_catalogue
  ADD CONSTRAINT skills_catalogue_origin_check
  CHECK (origin IN ('curated', 'upload', 'org'));

ALTER TABLE skills_catalogue ADD COLUMN IF NOT EXISTS company_id TEXT;
ALTER TABLE skills_catalogue ADD COLUMN IF NOT EXISTS org_auto_install BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_skills_catalogue_org
  ON skills_catalogue (company_id, updated_at DESC, id DESC)
  WHERE visibility = 'org' AND status = 'approved';
