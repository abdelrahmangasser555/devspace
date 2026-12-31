import { newId } from "@devspace/db";
import { BRAIN_LIMITS } from "@devspace/brain-kit";
import type { BrainListQuery } from "@devspace/contracts";
import type { Pool, PoolClient } from "pg";
import { decodeCursor, encodeCursor, isoDay, isoTime, toDigest, toLog, toMoney, toProject, toProjectDetail, type DigestRow, type LogRow, type MoneyRow, type ProjectRow } from "./map.js";

type Db = Pool | PoolClient;

export type ListSql = { text: string; values: unknown[] };

function pageSize(query: BrainListQuery): number {
  return Math.min(Math.max(query.limit ?? 20, 1), BRAIN_LIMITS.maxPageSize);
}

function addParam(params: unknown[], value: unknown): string {
  params.push(value);
  return `$${params.length}`;
}

export function buildProjectListQuery(userId: string, query: BrainListQuery): ListSql {
  const params: unknown[] = [];
  const where = [`user_id = ${addParam(params, userId)}`];
  const cursor = decodeCursor(query.cursor);
  if (cursor) where.push(`(updated_at, id) < (${addParam(params, cursor.updatedAt)}::timestamptz, ${addParam(params, cursor.id)})`);
  const limit = addParam(params, pageSize(query) + 1);
  return {
    text: `SELECT id, slug, name, origin, workspace_project, status, overview, created_at, updated_at
           FROM brain_projects
           WHERE ${where.join(" AND ")}
           ORDER BY updated_at DESC, id DESC
           LIMIT ${limit}`,
    values: params,
  };
}

export function buildLogListQuery(userId: string, query: BrainListQuery): ListSql {
  const params: unknown[] = [];
  const where = [`e.user_id = ${addParam(params, userId)}`];
  if (query.project) where.push(`p.slug = ${addParam(params, query.project)}`);
  if (query.day) where.push(`e.day = ${addParam(params, query.day)}::date`);
  if (query.kind) where.push(`e.kind = ${addParam(params, query.kind)}`);
  const cursor = decodeCursor(query.cursor);
  if (cursor) where.push(`(e.created_at, e.id) < (${addParam(params, cursor.updatedAt)}::timestamptz, ${addParam(params, cursor.id)})`);
  const limit = addParam(params, pageSize(query) + 1);
  return {
    text: `SELECT e.id, p.slug, e.day, e.kind, e.source, e.body, e.metadata, e.created_at
           FROM brain_log_entries e
           LEFT JOIN brain_projects p ON p.id = e.project_id
           WHERE ${where.join(" AND ")}
           ORDER BY e.created_at DESC, e.id DESC
           LIMIT ${limit}`,
    values: params,
  };
}

export function buildSearchQuery(userId: string, query: BrainListQuery): ListSql {
  const q = query.q?.trim() ?? "";
  const params: unknown[] = [];
  const user = addParam(params, userId);
  const ts = addParam(params, q);
  const cursor = decodeCursor(query.cursor);
  const cursorSql = cursor
    ? `AND (sort_at, id) < (${addParam(params, cursor.updatedAt)}::timestamptz, ${addParam(params, cursor.id)})`
    : "";
  const limit = addParam(params, pageSize(query) + 1);
  return {
    text: `SELECT kind, id, project_slug, day, title, snippet, path, sort_at, id AS sort_id
           FROM (
             SELECT 'project'::text AS kind, p.id, p.slug AS project_slug, NULL::date AS day,
                    p.name AS title, left(p.overview, 180) AS snippet,
                    '/workspaces/.devspace/brain/' || p.slug || '/README.md' AS path,
                    p.updated_at AS sort_at
             FROM brain_projects p
             WHERE p.user_id = ${user} AND p.search_tsv @@ websearch_to_tsquery('english', ${ts})
             UNION ALL
             SELECT 'log'::text, e.id, p.slug, e.day, e.kind, left(e.body, 180),
                    '/workspaces/.devspace/brain/' || coalesce(p.slug || '/daily/' || to_char(e.day, 'YYYY-MM-DD') || '.md', 'journal/' || to_char(e.day, 'YYYY-MM-DD') || '.md'),
                    e.created_at
             FROM brain_log_entries e
             LEFT JOIN brain_projects p ON p.id = e.project_id
             WHERE e.user_id = ${user} AND e.search_tsv @@ websearch_to_tsquery('english', ${ts})
           ) hits
           WHERE TRUE ${cursorSql}
           ORDER BY sort_at DESC, id DESC
           LIMIT ${limit}`,
    values: params,
  };
}

export async function countProjects(db: Db, userId: string): Promise<number> {
  const result = await db.query<{ total: number }>(`SELECT count(*)::int AS total FROM brain_projects WHERE user_id = $1`, [userId]);
  return result.rows[0]?.total ?? 0;
}

export async function listProjects(db: Db, userId: string, query: BrainListQuery) {
  const sql = buildProjectListQuery(userId, query);
  const result = await db.query<ProjectRow>(sql.text, sql.values);
  const total = await countProjects(db, userId);
  const size = pageSize(query);
  const extra = result.rows.length > size;
  const rows = extra ? result.rows.slice(0, size) : result.rows;
  const last = rows[rows.length - 1];
  return {
    projects: rows.map(toProject),
    nextCursor: extra && last ? encodeCursor(isoTime(last.updated_at), last.id) : null,
    total,
  };
}

export async function getProject(db: Db, userId: string, slug: string): Promise<ProjectRow | null> {
  const result = await db.query<ProjectRow>(
    `SELECT id, slug, name, origin, workspace_project, status, overview, created_at, updated_at
     FROM brain_projects WHERE user_id = $1 AND slug = $2`,
    [userId, slug],
  );
  return result.rows[0] ?? null;
}

export async function upsertProject(
  db: Db,
  userId: string,
  input: { slug: string; name: string; origin: "auto" | "manual"; workspaceProject?: string | null; status?: string; overview?: string },
): Promise<ProjectRow> {
  const id = newId("brn");
  const result = await db.query<ProjectRow>(
    `INSERT INTO brain_projects (id, user_id, slug, name, origin, workspace_project, status, overview)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (user_id, slug) DO UPDATE SET
       name = EXCLUDED.name,
       workspace_project = COALESCE(EXCLUDED.workspace_project, brain_projects.workspace_project),
       status = COALESCE(EXCLUDED.status, brain_projects.status),
       overview = CASE WHEN EXCLUDED.overview = '' THEN brain_projects.overview ELSE EXCLUDED.overview END,
       updated_at = now()
     RETURNING id, slug, name, origin, workspace_project, status, overview, created_at, updated_at`,
    [id, userId, input.slug, input.name, input.origin, input.workspaceProject ?? null, input.status ?? "active", input.overview ?? ""],
  );
  return result.rows[0];
}

export async function updateProjectRow(
  db: Db,
  userId: string,
  slug: string,
  patch: { name?: string; status?: string; overview?: string },
): Promise<ProjectRow | null> {
  const result = await db.query<ProjectRow>(
    `UPDATE brain_projects SET
       name = COALESCE($3, name),
       status = COALESCE($4, status),
       overview = COALESCE($5, overview),
       updated_at = now()
     WHERE user_id = $1 AND slug = $2
     RETURNING id, slug, name, origin, workspace_project, status, overview, created_at, updated_at`,
    [userId, slug, patch.name ?? null, patch.status ?? null, patch.overview ?? null],
  );
  return result.rows[0] ?? null;
}

export async function listLogs(db: Db, userId: string, query: BrainListQuery) {
  const sql = buildLogListQuery(userId, query);
  const result = await db.query<LogRow>(sql.text, sql.values);
  const count = await db.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM brain_log_entries e
     LEFT JOIN brain_projects p ON p.id = e.project_id
     WHERE e.user_id = $1
       AND ($2::text IS NULL OR p.slug = $2)
       AND ($3::date IS NULL OR e.day = $3::date)
       AND ($4::text IS NULL OR e.kind = $4)`,
    [userId, query.project ?? null, query.day ?? null, query.kind ?? null],
  );
  const size = pageSize(query);
  const extra = result.rows.length > size;
  const rows = extra ? result.rows.slice(0, size) : result.rows;
  const last = rows[rows.length - 1];
  return {
    entries: rows.map(toLog),
    nextCursor: extra && last ? encodeCursor(isoTime(last.created_at), last.id) : null,
    total: count.rows[0]?.total ?? 0,
  };
}

export async function insertLog(
  db: Db,
  userId: string,
  input: {
    projectId: string | null;
    projectSlug: string | null;
    day: string;
    kind: string;
    source: string;
    body: string;
    metadata?: Record<string, unknown>;
    idempotencyKey?: string | null;
  },
): Promise<LogRow> {
  if (input.idempotencyKey) {
    const existing = await db.query<LogRow>(
      `SELECT e.id, p.slug, e.day, e.kind, e.source, e.body, e.metadata, e.created_at
       FROM brain_log_entries e
       LEFT JOIN brain_projects p ON p.id = e.project_id
       WHERE e.user_id = $1 AND e.idempotency_key = $2`,
      [userId, input.idempotencyKey],
    );
    if (existing.rows[0]) return existing.rows[0];
  }
  const id = newId("blg");
  const result = await db.query<LogRow>(
    `INSERT INTO brain_log_entries (id, user_id, project_id, day, kind, source, body, metadata, idempotency_key)
     VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8::jsonb,$9)
     RETURNING id, $10::text AS slug, day, kind, source, body, metadata, created_at`,
    [
      id,
      userId,
      input.projectId,
      input.day,
      input.kind,
      input.source,
      input.body,
      JSON.stringify(input.metadata ?? {}),
      input.idempotencyKey ?? null,
      input.projectSlug,
    ],
  );
  return result.rows[0];
}

export async function searchBrain(db: Db, userId: string, query: BrainListQuery) {
  const q = query.q?.trim() ?? "";
  if (!q) return { hits: [], nextCursor: null as string | null, total: 0 };
  const sql = buildSearchQuery(userId, query);
  const result = await db.query<{
    kind: "project" | "log";
    id: string;
    project_slug: string | null;
    day: Date | string | null;
    title: string;
    snippet: string;
    path: string;
    sort_at: Date | string;
  }>(sql.text, sql.values);
  const count = await db.query<{ total: number }>(
    `SELECT (
       (SELECT count(*) FROM brain_projects WHERE user_id = $1 AND search_tsv @@ websearch_to_tsquery('english', $2))
       + (SELECT count(*) FROM brain_log_entries WHERE user_id = $1 AND search_tsv @@ websearch_to_tsquery('english', $2))
     )::int AS total`,
    [userId, q],
  );
  const size = pageSize(query);
  const extra = result.rows.length > size;
  const rows = extra ? result.rows.slice(0, size) : result.rows;
  const last = rows[rows.length - 1];
  return {
    hits: rows.map((row) => ({
      kind: row.kind,
      id: row.id,
      projectSlug: row.project_slug,
      day: row.day ? isoDay(row.day) : null,
      title: row.title,
      snippet: row.snippet,
      path: row.path,
    })),
    nextCursor: extra && last ? encodeCursor(isoTime(last.sort_at), last.id) : null,
    total: count.rows[0]?.total ?? 0,
  };
}

export async function listMoney(db: Db, userId: string, query: BrainListQuery) {
  const params: unknown[] = [userId];
  const where = [`m.user_id = $1`];
  if (query.project) {
    params.push(query.project);
    where.push(`p.slug = $${params.length}`);
  }
  if (query.day) {
    params.push(query.day);
    where.push(`m.day = $${params.length}::date`);
  }
  const cursor = decodeCursor(query.cursor);
  if (cursor) {
    params.push(cursor.updatedAt, cursor.id);
    where.push(`(m.created_at, m.id) < ($${params.length - 1}::timestamptz, $${params.length})`);
  }
  params.push(pageSize(query) + 1);
  const result = await db.query<MoneyRow>(
    `SELECT m.id, p.slug, m.day, m.direction, m.amount_minor, m.currency, m.category, m.note, m.created_at
     FROM brain_money m
     LEFT JOIN brain_projects p ON p.id = m.project_id
     WHERE ${where.join(" AND ")}
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT $${params.length}`,
    params,
  );
  const count = await db.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM brain_money m
     LEFT JOIN brain_projects p ON p.id = m.project_id
     WHERE m.user_id = $1 AND ($2::text IS NULL OR p.slug = $2) AND ($3::date IS NULL OR m.day = $3::date)`,
    [userId, query.project ?? null, query.day ?? null],
  );
  const size = pageSize(query);
  const extra = result.rows.length > size;
  const rows = extra ? result.rows.slice(0, size) : result.rows;
  const last = rows[rows.length - 1];
  return {
    records: rows.map(toMoney),
    nextCursor: extra && last ? encodeCursor(isoTime(last.created_at), last.id) : null,
    total: count.rows[0]?.total ?? 0,
  };
}

export async function insertMoney(
  db: Db,
  userId: string,
  input: {
    projectId: string | null;
    projectSlug: string | null;
    day: string;
    direction: string;
    amountMinor: number;
    currency: string;
    category: string;
    note: string;
  },
): Promise<MoneyRow> {
  const id = newId("bmy");
  const result = await db.query<MoneyRow>(
    `INSERT INTO brain_money (id, user_id, project_id, day, direction, amount_minor, currency, category, note)
     VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9)
     RETURNING id, $10::text AS slug, day, direction, amount_minor, currency, category, note, created_at`,
    [id, userId, input.projectId, input.day, input.direction, input.amountMinor, input.currency, input.category, input.note, input.projectSlug],
  );
  return result.rows[0];
}

export async function listDigests(db: Db, userId: string, query: BrainListQuery) {
  const params: unknown[] = [userId];
  const cursor = decodeCursor(query.cursor);
  const where = [`user_id = $1`];
  if (cursor) {
    params.push(cursor.updatedAt, cursor.id);
    where.push(`(day, id) < ($${params.length - 1}::date, $${params.length})`);
  }
  params.push(pageSize(query) + 1);
  const result = await db.query<DigestRow>(
    `SELECT id, day, markdown, summary, created_at FROM brain_digests
     WHERE ${where.join(" AND ")}
     ORDER BY day DESC, id DESC
     LIMIT $${params.length}`,
    params,
  );
  const count = await db.query<{ total: number }>(`SELECT count(*)::int AS total FROM brain_digests WHERE user_id = $1`, [userId]);
  const size = pageSize(query);
  const extra = result.rows.length > size;
  const rows = extra ? result.rows.slice(0, size) : result.rows;
  const last = rows[rows.length - 1];
  return {
    digests: rows.map(toDigest),
    nextCursor: extra && last ? encodeCursor(isoDay(last.day), last.id) : null,
    total: count.rows[0]?.total ?? 0,
  };
}

export async function getDigest(db: Db, userId: string, day: string): Promise<DigestRow | null> {
  const result = await db.query<DigestRow>(
    `SELECT id, day, markdown, summary, created_at FROM brain_digests WHERE user_id = $1 AND day = $2::date`,
    [userId, day],
  );
  return result.rows[0] ?? null;
}

export async function latestDigestDay(db: Db, userId: string): Promise<string | null> {
  const result = await db.query<{ day: Date | string }>(
    `SELECT day FROM brain_digests WHERE user_id = $1 ORDER BY day DESC LIMIT 1`,
    [userId],
  );
  return result.rows[0] ? isoDay(result.rows[0].day) : null;
}

export async function upsertDigest(
  db: Db,
  userId: string,
  input: { day: string; markdown: string; summary: unknown },
): Promise<DigestRow> {
  const id = newId("bdg");
  const result = await db.query<DigestRow>(
    `INSERT INTO brain_digests (id, user_id, day, markdown, summary)
     VALUES ($1,$2,$3::date,$4,$5::jsonb)
     ON CONFLICT (user_id, day) DO UPDATE SET markdown = EXCLUDED.markdown, summary = EXCLUDED.summary, updated_at = now()
     RETURNING id, day, markdown, summary, created_at`,
    [id, userId, input.day, input.markdown, JSON.stringify(input.summary)],
  );
  return result.rows[0];
}

export async function insertAudit(
  db: Db,
  input: { actorUserId: string | null; userId: string | null; action: string; projectSlug?: string | null; detail?: unknown },
): Promise<void> {
  await db.query(
    `INSERT INTO brain_audit (id, actor_user_id, user_id, action, project_slug, detail)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
    [newId("bat"), input.actorUserId, input.userId, input.action, input.projectSlug ?? null, JSON.stringify(input.detail ?? {})],
  );
}

export async function replaceUserIndex(
  db: Pool,
  userId: string,
  data: {
    projects: Array<{ slug: string; name: string; origin: "auto" | "manual"; overview: string }>;
    logs: Array<{ slug: string | null; day: string; kind: string; source: string; body: string }>;
    money: Array<{ slug: string | null; day: string; direction: string; amountMinor: number; currency: string; category: string; note: string }>;
  },
): Promise<{ projects: number; logs: number; money: number }> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(`DELETE FROM brain_log_entries WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM brain_money WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM brain_projects WHERE user_id = $1`, [userId]);
    const idBySlug = new Map<string, string>();
    for (const project of data.projects) {
      const row = await upsertProject(client, userId, {
        slug: project.slug,
        name: project.name,
        origin: project.origin,
        overview: project.overview,
      });
      idBySlug.set(project.slug, row.id);
    }
    for (const log of data.logs) {
      await insertLog(client, userId, {
        projectId: log.slug ? idBySlug.get(log.slug) ?? null : null,
        projectSlug: log.slug,
        day: log.day,
        kind: log.kind,
        source: log.source,
        body: log.body,
      });
    }
    for (const row of data.money) {
      await insertMoney(client, userId, {
        projectId: row.slug ? idBySlug.get(row.slug) ?? null : null,
        projectSlug: row.slug,
        day: row.day,
        direction: row.direction,
        amountMinor: row.amountMinor,
        currency: row.currency,
        category: row.category,
        note: row.note,
      });
    }
    await client.query("COMMIT");
    return { projects: data.projects.length, logs: data.logs.length, money: data.money.length };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export { toProject, toProjectDetail, toLog, toMoney, toDigest };
