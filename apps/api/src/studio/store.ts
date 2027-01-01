import { newId } from "@devspace/db";
import { pageSize, STUDIO_LIMITS } from "@devspace/studio-kit";
import type { Pool, PoolClient } from "pg";
import { redactSecrets } from "../audit.js";

type Db = Pool | PoolClient;

export type ArtifactRow = {
  id: string;
  user_id: string;
  kind: string;
  slug: string;
  title: string;
  project: string | null;
  revision: number;
  path: string;
  payload: unknown;
  created_at: Date;
  updated_at: Date;
};

export type JobRow = {
  id: string;
  user_id: string;
  kind: string;
  state: string;
  idempotency_key: string | null;
  artifact_id: string | null;
  input_revision: number | null;
  progress: number;
  output_path: string | null;
  error: string | null;
  payload: unknown;
  created_at: Date;
  updated_at: Date;
};

function decodeCursor(cursor?: string): { updatedAt: string; id: string } | null {
  if (!cursor) return null;
  const [updatedAt, id] = cursor.split("|");
  if (!updatedAt || !id) return null;
  return { updatedAt, id };
}

export function encodeCursor(updatedAt: Date, id: string): string {
  return `${updatedAt.toISOString()}|${id}`;
}

export function publicJob(row: JobRow) {
  return {
    id: row.id,
    kind: row.kind,
    state: row.state,
    progress: row.progress,
    artifactId: row.artifact_id,
    outputPath: row.output_path,
    error: row.error,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export function publicArtifact(row: ArtifactRow) {
  return {
    id: row.id,
    kind: row.kind,
    slug: row.slug,
    title: row.title,
    project: row.project,
    revision: row.revision,
    path: row.path,
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function insertArtifact(
  db: Db,
  input: {
    userId: string;
    kind: string;
    slug: string;
    title: string;
    project: string | null;
    path: string;
    payload: unknown;
  },
): Promise<ArtifactRow> {
  const id = newId("sta");
  const result = await db.query<ArtifactRow>(
    `INSERT INTO studio_artifacts (id, user_id, kind, slug, title, project, path, payload)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
     RETURNING *`,
    [id, input.userId, input.kind, input.slug, input.title, input.project, input.path, JSON.stringify(input.payload)],
  );
  return result.rows[0];
}

export async function getArtifact(db: Db, userId: string, id: string): Promise<ArtifactRow | null> {
  const result = await db.query<ArtifactRow>(`SELECT * FROM studio_artifacts WHERE id = $1 AND user_id = $2`, [id, userId]);
  return result.rows[0] ?? null;
}

export async function updateArtifact(
  db: Db,
  userId: string,
  id: string,
  expectedRevision: number,
  payload: unknown,
): Promise<ArtifactRow | "conflict"> {
  const result = await db.query<ArtifactRow>(
    `UPDATE studio_artifacts
     SET payload = $4::jsonb, revision = revision + 1, updated_at = now()
     WHERE id = $1 AND user_id = $2 AND revision = $3
     RETURNING *`,
    [id, userId, expectedRevision, JSON.stringify(payload)],
  );
  if (!result.rows[0]) {
    const exists = await getArtifact(db, userId, id);
    return exists ? "conflict" : "conflict";
  }
  return result.rows[0];
}

export async function listArtifacts(db: Db, userId: string, kind: string, cursor?: string, limit?: number) {
  const params: unknown[] = [userId, kind];
  const where = [`user_id = $1`, `kind = $2`];
  const cur = decodeCursor(cursor);
  if (cur) {
    params.push(cur.updatedAt, cur.id);
    where.push(`(updated_at, id) < ($${params.length - 1}::timestamptz, $${params.length})`);
  }
  const take = pageSize(limit);
  params.push(take + 1);
  const result = await db.query<ArtifactRow>(
    `SELECT * FROM studio_artifacts WHERE ${where.join(" AND ")}
     ORDER BY updated_at DESC, id DESC LIMIT $${params.length}`,
    params,
  );
  const total = await db.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM studio_artifacts WHERE user_id = $1 AND kind = $2`,
    [userId, kind],
  );
  const rows = result.rows;
  const extra = rows.length > take;
  const page = extra ? rows.slice(0, take) : rows;
  const last = page[page.length - 1];
  return {
    items: page,
    nextCursor: extra && last ? encodeCursor(last.updated_at, last.id) : null,
    total: total.rows[0]?.total ?? 0,
  };
}

export async function insertJob(
  db: Db,
  input: {
    userId: string;
    kind: string;
    artifactId?: string | null;
    inputRevision?: number | null;
    idempotencyKey?: string | null;
    payload: unknown;
  },
): Promise<JobRow> {
  if (input.idempotencyKey) {
    const existing = await db.query<JobRow>(
      `SELECT * FROM studio_jobs WHERE user_id = $1 AND idempotency_key = $2`,
      [input.userId, input.idempotencyKey],
    );
    if (existing.rows[0]) return existing.rows[0];
  }
  const queued = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM studio_jobs WHERE user_id = $1 AND state IN ('queued','running')`,
    [input.userId],
  );
  if ((queued.rows[0]?.n ?? 0) >= STUDIO_LIMITS.maxQueuedPerUser) {
    throw Object.assign(new Error("queue_full"), { code: "queue_full", status: 429 });
  }
  const cluster = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM studio_jobs WHERE state IN ('queued','running')`,
  );
  if ((cluster.rows[0]?.n ?? 0) >= STUDIO_LIMITS.maxQueuedCluster) {
    throw Object.assign(new Error("queue_full"), { code: "queue_full", status: 429 });
  }
  const id = newId("sjb");
  const result = await db.query<JobRow>(
    `INSERT INTO studio_jobs (id, user_id, kind, state, idempotency_key, artifact_id, input_revision, payload)
     VALUES ($1,$2,$3,'queued',$4,$5,$6,$7::jsonb)
     RETURNING *`,
    [
      id,
      input.userId,
      input.kind,
      input.idempotencyKey ?? null,
      input.artifactId ?? null,
      input.inputRevision ?? null,
      JSON.stringify(input.payload),
    ],
  );
  return result.rows[0];
}

export async function getJob(db: Db, userId: string | null, id: string): Promise<JobRow | null> {
  if (userId) {
    const result = await db.query<JobRow>(`SELECT * FROM studio_jobs WHERE id = $1 AND user_id = $2`, [id, userId]);
    return result.rows[0] ?? null;
  }
  const result = await db.query<JobRow>(`SELECT * FROM studio_jobs WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
}

const STUDIO_JOB_GROUPS: Record<string, string[]> = {
  video: ["video_probe", "video_preview", "video_render"],
  presentations: ["slides_preview", "slides_export", "slides_import_pptx", "document_pdf"],
  finance: ["finance_export", "finance_parse"],
  documents: ["docs_export", "docs_pdf", "docs_ocr"],
  diagrams: ["diagrams_render"],
  data: ["data_query", "data_export"],
  images: ["images_transform"],
  audio: ["audio_process", "audio_transcribe"],
};

export async function listJobs(db: Db, userId: string, cursor?: string, limit?: number, state?: string, kind?: string) {
  const params: unknown[] = [userId];
  const where = [`user_id = $1`];
  const kinds = kind ? (Object.hasOwn(STUDIO_JOB_GROUPS, kind) ? STUDIO_JOB_GROUPS[kind]! : [kind]) : null;
  if (kinds) {
    params.push(kinds);
    where.push(`kind = ANY($${params.length}::text[])`);
  }
  if (state) {
    params.push(state);
    where.push(`state = $${params.length}`);
  }
  const cur = decodeCursor(cursor);
  if (cur) {
    params.push(cur.updatedAt, cur.id);
    where.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length})`);
  }
  const take = pageSize(limit);
  params.push(take + 1);
  const result = await db.query<JobRow>(
    `SELECT * FROM studio_jobs WHERE ${where.join(" AND ")}
     ORDER BY created_at DESC, id DESC LIMIT $${params.length}`,
    params,
  );
  const total = kinds
    ? await db.query<{ total: number }>(`SELECT count(*)::int AS total FROM studio_jobs WHERE user_id = $1 AND kind = ANY($2::text[])`, [userId, kinds])
    : await db.query<{ total: number }>(`SELECT count(*)::int AS total FROM studio_jobs WHERE user_id = $1`, [userId]);
  const extra = result.rows.length > take;
  const page = extra ? result.rows.slice(0, take) : result.rows;
  const last = page[page.length - 1];
  return {
    jobs: page,
    nextCursor: extra && last ? encodeCursor(last.created_at, last.id) : null,
    total: total.rows[0]?.total ?? 0,
  };
}

export async function claimNextJob(db: Pool): Promise<JobRow | null> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const next = await client.query<JobRow>(
      `SELECT j.* FROM studio_jobs j
       WHERE j.state = 'queued'
         AND (SELECT count(*) FROM studio_jobs r WHERE r.user_id = j.user_id AND r.state = 'running') < $1
         AND (SELECT count(*) FROM studio_jobs r WHERE r.state = 'running') < 5
       ORDER BY j.created_at ASC, j.id ASC
       FOR UPDATE SKIP LOCKED
       LIMIT 1`,
      [STUDIO_LIMITS.maxHeavyJobsPerUser],
    );
    const row = next.rows[0];
    if (!row) {
      await client.query("COMMIT");
      return null;
    }
    const updated = await client.query<JobRow>(
      `UPDATE studio_jobs
       SET state = 'running', lease_until = now() + interval '2 minutes', heartbeat_at = now(), updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [row.id],
    );
    await client.query("COMMIT");
    return updated.rows[0] ?? null;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function finishJob(
  db: Db,
  id: string,
  state: "succeeded" | "failed" | "cancelled",
  extra: { outputPath?: string | null; error?: string | null; progress?: number } = {},
): Promise<void> {
  await db.query(
    `UPDATE studio_jobs
     SET state = $2, output_path = COALESCE($3, output_path), error = $4, progress = COALESCE($5, progress),
         finished_at = now(), updated_at = now(), lease_until = NULL
     WHERE id = $1 AND state IN ('queued','running')`,
    [id, state, extra.outputPath ?? null, extra.error ?? null, extra.progress ?? (state === "succeeded" ? 100 : 0)],
  );
}

export async function cancelJob(db: Db, userId: string, id: string): Promise<JobRow | null> {
  const result = await db.query<JobRow>(
    `UPDATE studio_jobs
     SET state = 'cancelled', finished_at = now(), updated_at = now(), error = 'cancelled'
     WHERE id = $1 AND user_id = $2 AND state IN ('queued','running')
     RETURNING *`,
    [id, userId],
  );
  return result.rows[0] ?? null;
}

export async function reapJobs(db: Db): Promise<{ expired: number; deleted: number }> {
  const expired = await db.query(
    `UPDATE studio_jobs
     SET state = 'failed', error = 'lease_expired', finished_at = now(), updated_at = now()
     WHERE state = 'running' AND lease_until < now()`,
  );
  const deleted = await db.query(
    `DELETE FROM studio_jobs
     WHERE state IN ('succeeded','failed','cancelled') AND finished_at < now() - interval '14 days'`,
  );
  await db.query(`DELETE FROM studio_stream_tickets WHERE expires_at < now()`);
  return { expired: expired.rowCount ?? 0, deleted: deleted.rowCount ?? 0 };
}

export async function insertAudit(db: Db, actorUserId: string, userId: string, action: string, artifactId: string | null, detail: unknown) {
  await db.query(
    `INSERT INTO studio_audit (id, actor_user_id, user_id, action, artifact_id, detail)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
    [newId("staud"), actorUserId, userId, action, artifactId, JSON.stringify(redactSecrets(detail) ?? {})],
  );
}

export async function insertTicket(db: Db, userId: string, tokenHash: string, pathName: string, expiresAt: Date) {
  const id = newId("sst");
  await db.query(
    `INSERT INTO studio_stream_tickets (id, user_id, token_hash, path, expires_at) VALUES ($1,$2,$3,$4,$5)`,
    [id, userId, tokenHash, pathName, expiresAt],
  );
  return id;
}

export async function getTicket(db: Db, tokenHash: string) {
  const result = await db.query<{ user_id: string; path: string; expires_at: Date }>(
    `SELECT user_id, path, expires_at FROM studio_stream_tickets WHERE token_hash = $1`,
    [tokenHash],
  );
  return result.rows[0] ?? null;
}

export async function nextInvoiceNumber(db: PoolClient, userId: string): Promise<number> {
  await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`studio_inv:${userId}`]);
  const result = await db.query<{ n: number }>(
    `SELECT coalesce(max(number), 0) + 1 AS n FROM studio_invoices WHERE user_id = $1`,
    [userId],
  );
  return Number(result.rows[0]?.n ?? 1);
}

export async function moneyActuals(db: Db, userId: string, from?: string, to?: string, project?: string) {
  const params: unknown[] = [userId];
  const where = [`m.user_id = $1`];
  if (from) {
    params.push(from);
    where.push(`m.day >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    where.push(`m.day <= $${params.length}::date`);
  }
  if (project) {
    params.push(project);
    where.push(`p.slug = $${params.length}`);
  }
  const months = await db.query(
    `SELECT to_char(date_trunc('month', m.day), 'YYYY-MM') AS month,
            p.slug AS project,
            m.currency,
            m.category,
            m.direction,
            sum(m.amount_minor)::bigint AS total_minor
     FROM brain_money m
     LEFT JOIN brain_projects p ON p.id = m.project_id
     WHERE ${where.join(" AND ")}
     GROUP BY 1, 2, 3, 4, 5
     ORDER BY 1, 2, 3`,
    params,
  );
  const totals = await db.query(
    `SELECT m.currency,
            sum(CASE WHEN m.direction = 'in' THEN m.amount_minor ELSE 0 END)::bigint AS in_minor,
            sum(CASE WHEN m.direction = 'out' THEN m.amount_minor ELSE 0 END)::bigint AS out_minor
     FROM brain_money m
     LEFT JOIN brain_projects p ON p.id = m.project_id
     WHERE ${where.join(" AND ")}
     GROUP BY m.currency`,
    params,
  );
  return { months: months.rows, totals: totals.rows };
}
