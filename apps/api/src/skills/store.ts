import { newId } from "@devspace/db";
import type { Pool, PoolClient } from "pg";
import type {
  SkillDetail,
  SkillInstall,
  SkillListQuery,
  SkillListResponse,
  SkillMetadata,
  SkillSourceFormat,
  SkillStatus,
  SkillSummary,
  SkillVisibility,
} from "@devspace/contracts";
import { SKILL_LIMITS, type CanonicalSkill } from "@devspace/skills-kit";
import { cacheGet, cacheInvalidatePrefix, cacheSet } from "./cache.js";
import { canonicalFromRow, decodeCursor, encodeCursor, toDetail, toInstall, toSummary, type CatalogueRow, type InstallRow } from "./map.js";

type Db = Pool | PoolClient;

const LIST_COLUMNS = `id, slug, name, description, body, files, source_format, version, category, tags,
         metadata, visibility, status, origin, owner_user_id, created_at, updated_at, company_id, org_auto_install`;

export type CatalogueListSql = { text: string; values: unknown[] };

function catalogueFilters(query: SkillListQuery): { where: string[]; params: unknown[] } {
  const params: unknown[] = [];
  const where: string[] = [];
  const add = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };

  if (query.visibility) where.push(`visibility = ${add(query.visibility)}`);
  else if (!query.ownerUserId && !query.status) {
    if (query.viewerCompanyId) {
      where.push(
        `((visibility = 'public' AND status = 'approved') OR (visibility = 'org' AND status = 'approved' AND company_id = ${add(query.viewerCompanyId)}))`,
      );
    } else {
      where.push(`visibility = 'public'`);
      where.push(`status = 'approved'`);
    }
  }
  if (query.status) where.push(`status = ${add(query.status)}`);
  if (query.category) where.push(`category = ${add(query.category)}`);
  if (query.origin) where.push(`origin = ${add(query.origin)}`);
  if (query.ownerUserId) where.push(`owner_user_id = ${add(query.ownerUserId)}`);
  if (query.q?.trim()) {
    where.push(`search_tsv @@ websearch_to_tsquery('english', ${add(query.q.trim())})`);
  }
  return { where, params };
}

/** Page query only — LIMIT so Postgres can use the list btree / search GIN. Does not count. */
export function buildCatalogueListQuery(query: SkillListQuery): CatalogueListSql {
  const pageSize = Math.min(Math.max(query.limit ?? 20, 1), SKILL_LIMITS.maxPageSize);
  const { where, params } = catalogueFilters(query);
  const add = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  const cursor = decodeCursor(query.cursor);
  if (cursor) {
    where.push(`(updated_at, id) < (${add(cursor.updatedAt)}::timestamptz, ${add(cursor.id)})`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const limit = add(pageSize + 1);
  return {
    text: `SELECT ${LIST_COLUMNS}
           FROM skills_catalogue
           ${whereSql}
           ORDER BY updated_at DESC, id DESC
           LIMIT ${limit}`,
    values: params,
  };
}

export function buildCatalogueCountQuery(query: SkillListQuery): CatalogueListSql {
  const { where, params } = catalogueFilters({ ...query, cursor: undefined });
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  return {
    text: `SELECT count(*)::int AS total FROM skills_catalogue ${whereSql}`,
    values: params,
  };
}

export async function listCatalogue(pool: Db, query: SkillListQuery): Promise<SkillListResponse> {
  const pageSize = Math.min(Math.max(query.limit ?? 20, 1), SKILL_LIMITS.maxPageSize);
  const cacheKey = `skills:list:${JSON.stringify({ ...query, limit: pageSize })}`;
  const cached = cacheGet<SkillListResponse>(cacheKey);
  if (cached) return cached;

  const pageQuery = { ...query, limit: pageSize };
  const sql = buildCatalogueListQuery(pageQuery);
  const countSql = buildCatalogueCountQuery(pageQuery);
  const [result, count] = await Promise.all([
    pool.query<CatalogueRow>(sql.text, sql.values),
    pool.query<{ total: number }>(countSql.text, countSql.values),
  ]);
  const rows = result.rows;
  const hasMore = rows.length > pageSize;
  const page = hasMore ? rows.slice(0, pageSize) : rows;
  const last = page[page.length - 1];
  const response: SkillListResponse = {
    skills: page.map(toSummary),
    nextCursor: hasMore && last ? encodeCursor(toSummary(last).updatedAt, last.id) : null,
    total: count.rows[0]?.total ?? page.length,
  };
  cacheSet(cacheKey, response);
  return response;
}

export async function getCatalogueSkill(pool: Db, idOrSlug: string, viewerId?: string): Promise<CatalogueRow | null> {
  const result = await pool.query<CatalogueRow>(
    `SELECT ${LIST_COLUMNS}
     FROM skills_catalogue
     WHERE id = $1
        OR slug = $1
     ORDER BY
       CASE
         WHEN id = $1 THEN 0
         WHEN owner_user_id = $2 THEN 1
         WHEN visibility = 'public' AND status = 'approved' THEN 2
         ELSE 3
       END,
       updated_at DESC
     LIMIT 1`,
    [idOrSlug, viewerId ?? null],
  );
  return result.rows[0] ?? null;
}

export async function insertUploadedSkill(
  pool: Db,
  userId: string,
  skill: CanonicalSkill,
  metadata: SkillMetadata,
  sourceFormat: SkillSourceFormat,
): Promise<CatalogueRow> {
  const id = newId("skl");
  const result = await pool.query<CatalogueRow>(
    `INSERT INTO skills_catalogue (
       id, slug, name, description, body, files, source_format, version, category, tags,
       metadata, visibility, status, origin, owner_user_id
     ) VALUES (
       $1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10::text[], $11::jsonb,
       'private', 'draft', 'upload', $12
     )
     RETURNING ${LIST_COLUMNS}`,
    [
      id,
      skill.slug,
      skill.name,
      skill.description,
      skill.body,
      JSON.stringify(skill.files),
      sourceFormat,
      skill.version,
      metadata.category,
      metadata.tags,
      JSON.stringify(metadata),
      userId,
    ],
  );
  cacheInvalidatePrefix("skills:list:");
  return result.rows[0];
}

export async function updateUploadedSkill(
  pool: Db,
  id: string,
  skill: CanonicalSkill,
  metadata: SkillMetadata,
  sourceFormat: SkillSourceFormat,
): Promise<CatalogueRow> {
  const result = await pool.query<CatalogueRow>(
    `UPDATE skills_catalogue SET
       name = $2, description = $3, body = $4, files = $5::jsonb, source_format = $6,
       version = $7, category = $8, tags = $9::text[], metadata = $10::jsonb, updated_at = now()
     WHERE id = $1
     RETURNING ${LIST_COLUMNS}`,
    [
      id,
      skill.name,
      skill.description,
      skill.body,
      JSON.stringify(skill.files),
      sourceFormat,
      skill.version,
      metadata.category,
      metadata.tags,
      JSON.stringify(metadata),
    ],
  );
  cacheInvalidatePrefix("skills:list:");
  return result.rows[0];
}

export async function countUserUploads(pool: Db, userId: string): Promise<number> {
  const result = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM skills_catalogue WHERE owner_user_id = $1 AND origin = 'upload'`,
    [userId],
  );
  return result.rows[0]?.n ?? 0;
}

export async function upsertCuratedSkill(
  pool: Db,
  skill: CanonicalSkill,
  metadata: SkillMetadata,
): Promise<void> {
  const id = newId("skl");
  await pool.query(
    `INSERT INTO skills_catalogue (
       id, slug, name, description, body, files, source_format, version, category, tags,
       metadata, visibility, status, origin, owner_user_id
     ) VALUES (
       $1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10::text[], $11::jsonb,
       'public', 'approved', 'curated', NULL
     )
     ON CONFLICT (slug) WHERE origin = 'curated' DO UPDATE SET
       name = EXCLUDED.name,
       description = EXCLUDED.description,
       body = EXCLUDED.body,
       files = EXCLUDED.files,
       source_format = EXCLUDED.source_format,
       version = EXCLUDED.version,
       category = EXCLUDED.category,
       tags = EXCLUDED.tags,
       metadata = EXCLUDED.metadata,
       visibility = 'public',
       status = 'approved',
       origin = 'curated',
       owner_user_id = NULL,
       updated_at = now()`,
    [
      id,
      skill.slug,
      skill.name,
      skill.description,
      skill.body,
      JSON.stringify(skill.files),
      skill.sourceFormat,
      skill.version,
      metadata.category,
      metadata.tags,
      JSON.stringify(metadata),
    ],
  );
}

export async function requestPublish(pool: Db, id: string, userId: string): Promise<CatalogueRow | null> {
  const result = await pool.query<CatalogueRow>(
    `UPDATE skills_catalogue SET status = 'pending', updated_at = now()
     WHERE id = $1 AND owner_user_id = $2 AND origin = 'upload' AND status IN ('draft', 'rejected')
     RETURNING ${LIST_COLUMNS}`,
    [id, userId],
  );
  cacheInvalidatePrefix("skills:list:");
  return result.rows[0] ?? null;
}

export async function moderateSkill(
  pool: Db,
  id: string,
  action: "approve" | "reject",
): Promise<CatalogueRow | null> {
  const status: SkillStatus = action === "approve" ? "approved" : "rejected";
  const visibility: SkillVisibility = action === "approve" ? "public" : "private";
  const result = await pool.query<CatalogueRow>(
    `UPDATE skills_catalogue SET status = $2, visibility = $3, updated_at = now()
     WHERE id = $1 AND origin = 'upload' AND status = 'pending'
     RETURNING ${LIST_COLUMNS}`,
    [id, status, visibility],
  );
  cacheInvalidatePrefix("skills:list:");
  return result.rows[0] ?? null;
}

type InstalledJoinRow = CatalogueRow & {
  install_id: string;
  skill_id: string;
  install_version: string;
  installed_at: Date | string;
  install_updated_at: Date | string;
};

export async function listInstalled(pool: Db, userId: string): Promise<Array<SkillSummary & { install: SkillInstall }>> {
  const result = await pool.query<InstalledJoinRow>(
    `SELECT c.id, c.slug, c.name, c.description, c.body, c.files, c.source_format, c.version,
            c.category, c.tags, c.metadata, c.visibility, c.status, c.origin, c.owner_user_id, c.created_at, c.updated_at,
            i.id AS install_id, i.skill_id, i.version AS install_version, i.installed_at, i.updated_at AS install_updated_at
     FROM skill_installs i
     JOIN skills_catalogue c ON c.id = i.skill_id
     WHERE i.user_id = $1
     ORDER BY i.updated_at DESC`,
    [userId],
  );
  return result.rows.map((row) => ({
    ...toSummary(row),
    install: toInstall({
      id: row.install_id,
      skill_id: row.skill_id,
      slug: row.slug,
      version: row.install_version,
      installed_at: row.installed_at,
      updated_at: row.install_updated_at,
    }),
  }));
}

export async function getInstallBySlug(pool: Db, userId: string, slug: string): Promise<(InstallRow & { skill: CatalogueRow }) | null> {
  const result = await pool.query<InstallRow>(
    `SELECT id, skill_id, slug, version, installed_at, updated_at
     FROM skill_installs
     WHERE user_id = $1 AND slug = $2`,
    [userId, slug],
  );
  const install = result.rows[0];
  if (!install) return null;
  const skill = await getCatalogueSkill(pool, install.skill_id);
  if (!skill) return null;
  return { ...install, skill };
}

export async function countInstalls(pool: Db, userId: string): Promise<number> {
  const result = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM skill_installs WHERE user_id = $1`,
    [userId],
  );
  return result.rows[0]?.n ?? 0;
}

export async function upsertInstall(
  pool: Db,
  userId: string,
  skillId: string,
  slug: string,
  version: string,
): Promise<InstallRow> {
  const id = newId("ins");
  const result = await pool.query<InstallRow>(
    `INSERT INTO skill_installs (id, user_id, skill_id, slug, version)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, slug) DO UPDATE SET
       skill_id = EXCLUDED.skill_id,
       version = EXCLUDED.version,
       updated_at = now()
     RETURNING id, skill_id, slug, version, installed_at, updated_at`,
    [id, userId, skillId, slug, version],
  );
  return result.rows[0];
}

export async function deleteInstall(pool: Db, userId: string, slug: string): Promise<InstallRow | null> {
  const result = await pool.query<InstallRow>(
    `DELETE FROM skill_installs WHERE user_id = $1 AND slug = $2
     RETURNING id, skill_id, slug, version, installed_at, updated_at`,
    [userId, slug],
  );
  return result.rows[0] ?? null;
}

export async function insertAudit(
  pool: Db,
  input: {
    actorUserId: string | null;
    userId?: string | null;
    action: string;
    skillId?: string | null;
    slug?: string | null;
    detail?: Record<string, unknown>;
  },
): Promise<void> {
  await pool.query(
    `INSERT INTO skill_audit (id, actor_user_id, user_id, action, skill_id, slug, detail)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      newId("aud"),
      input.actorUserId,
      input.userId ?? null,
      input.action,
      input.skillId ?? null,
      input.slug ?? null,
      JSON.stringify(input.detail ?? {}),
    ],
  );
}

export function summarise(row: CatalogueRow): SkillSummary {
  return toSummary(row);
}

export function detail(row: CatalogueRow): SkillDetail {
  return toDetail(row);
}

export function canonical(row: CatalogueRow): CanonicalSkill {
  return canonicalFromRow(row);
}

export function canViewSkill(row: CatalogueRow, userId: string, moderate: boolean, companyId?: string | null): boolean {
  if (row.visibility === "public" && row.status === "approved") return true;
  if (row.visibility === "org" && row.status === "approved") {
    const rowCompany = (row as CatalogueRow & { company_id?: string | null }).company_id;
    if (rowCompany && companyId && rowCompany === companyId) return true;
  }
  if (row.owner_user_id === userId) return true;
  if (moderate && row.status === "pending") return true;
  return false;
}
