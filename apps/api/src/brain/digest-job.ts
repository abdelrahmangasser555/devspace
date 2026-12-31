import { newId } from "@devspace/db";
import {
  BRAIN_LIMITS,
  buildDigestSummary,
  renderDigestMarkdown,
  utcWeekday,
  writeDigestFile,
  yesterdayUtc,
  type DigestInput,
} from "@devspace/brain-kit";
import type { Pool } from "pg";
import { userWorkspaceRoot } from "../skills/workspace.js";
import { insertAudit } from "./store.js";

export type DigestRunRow = {
  id: string;
  day: string;
  status: "running" | "completed" | "failed";
  cursor_user_id: string | null;
  processed: number;
  started_at: Date | string;
  finished_at: Date | string | null;
};

export type DigestJobOptions = {
  day?: string;
  crashAfterProcessed?: number;
  writeDisk?: boolean;
};

function asDay(value: Date | string): string {
  return typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}

export async function loadOrStartRun(pool: Pool, day: string): Promise<DigestRunRow> {
  const existing = await pool.query<DigestRunRow>(
    `SELECT id, day::text, status, cursor_user_id, processed, started_at, finished_at
     FROM brain_digest_runs WHERE day = $1::date`,
    [day],
  );
  if (existing.rows[0]) {
    const row = existing.rows[0];
    return { ...row, day: asDay(row.day) };
  }
  const id = newId("bdr");
  const inserted = await pool.query<DigestRunRow>(
    `INSERT INTO brain_digest_runs (id, day, status)
     VALUES ($1,$2::date,'running')
     ON CONFLICT (day) DO UPDATE SET updated_at = now()
     RETURNING id, day::text, status, cursor_user_id, processed, started_at, finished_at`,
    [id, day],
  );
  const row = inserted.rows[0];
  return { ...row, day: asDay(row.day) };
}

type UserRow = { id: string; name: string };
type LogBit = { user_id: string; slug: string | null; name: string | null; kind: string; body: string };
type MoneyBit = {
  user_id: string;
  slug: string | null;
  name: string | null;
  direction: "in" | "out";
  amount_minor: string | number;
  currency: string;
  category: string;
  note: string;
};

function groupInput(day: string, weekday: string, users: UserRow[], logs: LogBit[], money: MoneyBit[]): Map<string, DigestInput> {
  const byUser = new Map<string, DigestInput>();
  for (const user of users) {
    byUser.set(user.id, { ownerName: user.name, day, weekday, projects: [] });
  }
  const projectIndex = new Map<string, number>();
  const ensureProject = (userId: string, slug: string, name: string) => {
    const input = byUser.get(userId);
    if (!input) return null;
    const key = `${userId}:${slug}`;
    const existing = projectIndex.get(key);
    if (existing !== undefined) return input.projects[existing];
    input.projects.push({ slug, name, logs: [], money: [], next: [] });
    projectIndex.set(key, input.projects.length - 1);
    return input.projects[input.projects.length - 1];
  };
  for (const log of logs) {
    const slug = log.slug ?? "_journal";
    const project = ensureProject(log.user_id, slug, log.name ?? slug);
    project?.logs.push({ kind: log.kind, body: log.body });
  }
  for (const row of money) {
    const slug = row.slug ?? "_journal";
    const project = ensureProject(row.user_id, slug, row.name ?? slug);
    project?.money.push({
      direction: row.direction,
      amountMinor: Number(row.amount_minor),
      currency: row.currency,
      category: row.category,
      note: row.note,
    });
  }
  return byUser;
}

export async function runDigestJob(pool: Pool, options: DigestJobOptions = {}): Promise<DigestRunRow> {
  const day = options.day ?? yesterdayUtc();
  const weekday = utcWeekday(day);
  let run = await loadOrStartRun(pool, day);
  if (run.status === "completed") return run;
  if (run.status === "failed") {
    await pool.query(`UPDATE brain_digest_runs SET status = 'running', updated_at = now() WHERE id = $1`, [run.id]);
    run = { ...run, status: "running" };
  }

  const started = Date.now();
  let cursor = run.cursor_user_id;
  let processed = run.processed;

  while (Date.now() - started < BRAIN_LIMITS.digestUserBudgetMs) {
    const users = await pool.query<UserRow>(
      `SELECT id, name FROM "user"
       WHERE "devboxEnabled" = TRUE
         AND ($1::text IS NULL OR id > $1)
       ORDER BY id
       LIMIT $2`,
      [cursor, BRAIN_LIMITS.digestBatchSize],
    );
    if (users.rows.length === 0) break;

    const ids = users.rows.map((row) => row.id);
    const logs = await pool.query<LogBit>(
      `SELECT e.user_id, p.slug, p.name, e.kind, e.body
       FROM brain_log_entries e
       LEFT JOIN brain_projects p ON p.id = e.project_id
       WHERE e.user_id = ANY($1) AND e.day = $2::date`,
      [ids, day],
    );
    const money = await pool.query<MoneyBit>(
      `SELECT m.user_id, p.slug, p.name, m.direction, m.amount_minor, m.currency, m.category, m.note
       FROM brain_money m
       LEFT JOIN brain_projects p ON p.id = m.project_id
       WHERE m.user_id = ANY($1) AND m.day = $2::date`,
      [ids, day],
    );
    const grouped = groupInput(day, weekday, users.rows, logs.rows, money.rows);

    const values: unknown[] = [];
    const placeholders: string[] = [];
    let i = 1;
    for (const user of users.rows) {
      const input = grouped.get(user.id) ?? { ownerName: user.name, day, weekday, projects: [] };
      const summary = buildDigestSummary(input);
      const markdown = renderDigestMarkdown(input, summary);
      placeholders.push(`($${i++},$${i++},$${i++}::date,$${i++},$${i++}::jsonb)`);
      values.push(newId("bdg"), user.id, day, markdown, JSON.stringify(summary));
      if (options.writeDisk !== false) {
        try {
          await writeDigestFile(userWorkspaceRoot(user.id), day, markdown);
        } catch {
          // unmounted
        }
      }
    }
    if (placeholders.length) {
      await pool.query(
        `INSERT INTO brain_digests (id, user_id, day, markdown, summary)
         VALUES ${placeholders.join(",")}
         ON CONFLICT (user_id, day) DO UPDATE SET markdown = EXCLUDED.markdown, summary = EXCLUDED.summary, updated_at = now()`,
        values,
      );
    }

    cursor = users.rows[users.rows.length - 1].id;
    processed += users.rows.length;
    await pool.query(
      `UPDATE brain_digest_runs SET cursor_user_id = $2, processed = $3, updated_at = now() WHERE id = $1`,
      [run.id, cursor, processed],
    );

    if (options.crashAfterProcessed !== undefined && processed >= options.crashAfterProcessed) {
      throw new Error("digest crash requested");
    }
    if (users.rows.length < BRAIN_LIMITS.digestBatchSize) break;
  }

  const remaining = await pool.query<{ leftover: number }>(
    `SELECT count(*)::int AS leftover FROM "user"
     WHERE "devboxEnabled" = TRUE AND ($1::text IS NULL OR id > $1)`,
    [cursor],
  );
  const done = (remaining.rows[0]?.leftover ?? 0) === 0;
  if (done) {
    await pool.query(
      `UPDATE brain_digest_runs SET status = 'completed', processed = $2, finished_at = now(), updated_at = now() WHERE id = $1`,
      [run.id, processed],
    );
    await insertAudit(pool, { actorUserId: null, userId: null, action: "digest_run", detail: { day, processed } });
  }
  const latest = await pool.query<DigestRunRow>(
    `SELECT id, day::text, status, cursor_user_id, processed, started_at, finished_at FROM brain_digest_runs WHERE id = $1`,
    [run.id],
  );
  const row = latest.rows[0];
  return { ...row, day: asDay(row.day) };
}

export function publicRun(row: DigestRunRow) {
  return {
    id: row.id,
    day: asDay(row.day),
    status: row.status,
    cursorUserId: row.cursor_user_id,
    processed: row.processed,
    startedAt: typeof row.started_at === "string" ? row.started_at : row.started_at.toISOString(),
    finishedAt: row.finished_at ? (typeof row.finished_at === "string" ? row.finished_at : row.finished_at.toISOString()) : null,
  };
}
