import { readFile } from "node:fs/promises";
import {
  adaptersForBrain,
  appendDailyLog,
  appendTableRow,
  assertBrainRelativePath,
  assertDay,
  assertEventKind,
  assertSlug,
  BRAIN_LIMITS,
  BrainError,
  CANONICAL_BRAIN_DIR,
  formatFinanceRow,
  ensureJournalLink,
  listBrainTree,
  listProjectSlugs,
  livingRelative,
  projectFile,
  refreshRootReadme,
  sanitiseName,
  sanitiseText,
  scaffoldProjectBrain,
  scaffoldUserBrain,
  slugify,
  utcDay,
  writeLivingDocument,
  type BrainAdapter,
  type BrainLogInput,
} from "@devspace/brain-kit";
import type { Pool } from "pg";
import { userWorkspaceRoot } from "../skills/workspace.js";
import { insertAudit, insertLog, insertMoney, upsertProject, getProject, replaceUserIndex, updateProjectRow } from "./store.js";

export { userWorkspaceRoot };

export type BrainUser = { id: string; name: string };

export async function ensureUserBrain(pool: Pool, user: BrainUser): Promise<{ adapters: BrainAdapter[] }> {
  const root = userWorkspaceRoot(user.id);
  let adapters = adaptersForBrain();
  try {
    const result = await scaffoldUserBrain(root, { userId: user.id, name: user.name });
    adapters = result.adapters;
  } catch {
    // Volume may be unmounted.
  }
  return { adapters };
}

export async function createBrainProject(
  pool: Pool,
  user: BrainUser,
  input: { name: string; slug?: string; origin: "auto" | "manual"; workspaceProject?: string | null },
) {
  const name = sanitiseName(input.name);
  const slug = input.slug ? assertSlug(input.slug) : slugify(name);
  const existing = await getProject(pool, user.id, slug);
  if (!existing) {
    const count = await pool.query<{ total: number }>(`SELECT count(*)::int AS total FROM brain_projects WHERE user_id = $1`, [user.id]);
    if ((count.rows[0]?.total ?? 0) >= BRAIN_LIMITS.maxProjectsPerUser) {
      throw new BrainError("quota", `A user may have at most ${BRAIN_LIMITS.maxProjectsPerUser} brain projects.`, 400);
    }
  }
  const row = await upsertProject(pool, user.id, {
    slug,
    name,
    origin: input.origin,
    workspaceProject: input.workspaceProject ?? (input.origin === "auto" ? name : null),
  });
  const root = userWorkspaceRoot(user.id);
  try {
    await scaffoldUserBrain(root, { userId: user.id, name: user.name });
    await scaffoldProjectBrain(root, { slug, name, origin: input.origin, workspaceProject: row.workspace_project });
    await refreshRootReadme(root, { userId: user.id, name: user.name });
  } catch {
    // unmounted
  }
  if (!existing) {
    await appendBrainLog(pool, user, {
      projectSlug: slug,
      day: utcDay(),
      kind: "project_created",
      source: "system",
      body: `Project ${name} created.`,
    });
  }
  await insertAudit(pool, { actorUserId: user.id, userId: user.id, action: "project_create", projectSlug: slug });
  return row;
}

export async function autoCreateProjectFromWorkspace(pool: Pool, user: BrainUser, folderName: string): Promise<void> {
  if (!folderName || folderName.startsWith(".")) return;
  try {
    const slug = slugify(folderName);
    await createBrainProject(pool, user, { name: folderName, slug, origin: "auto", workspaceProject: folderName });
  } catch {
    // reserved slug or volume missing — Explorer mkdir still succeeds
  }
}

export async function appendBrainLog(
  pool: Pool,
  user: BrainUser,
  input: Omit<BrainLogInput, "source"> & { source?: BrainLogInput["source"]; idempotencyKey?: string | null },
) {
  const kind = assertEventKind(input.kind);
  const day = assertDay(input.day);
  const body = sanitiseText(input.body, BRAIN_LIMITS.maxAppendBytes, "log body").trim();
  const projectSlug = input.projectSlug ? assertSlug(input.projectSlug) : null;
  const project = projectSlug ? await getProject(pool, user.id, projectSlug) : null;
  if (projectSlug && !project) throw new BrainError("not_found", "Project not found.", 404);
  const source = input.source ?? "user";
  let pathWritten = "";
  try {
    const root = userWorkspaceRoot(user.id);
    const written = await appendDailyLog(
      root,
      { projectSlug, day, kind, source, body, metadata: input.metadata },
      project?.name,
    );
    pathWritten = written.path;
    await ensureJournalLink(root, day, projectSlug);
  } catch (err) {
    if (err instanceof BrainError) throw err;
    // unmounted: index still records
  }
  const row = await insertLog(pool, user.id, {
    projectId: project?.id ?? null,
    projectSlug,
    day,
    kind,
    source,
    body,
    metadata: input.metadata,
    idempotencyKey: input.idempotencyKey ?? null,
  });
  await insertAudit(pool, {
    actorUserId: user.id,
    userId: user.id,
    action: "append_log",
    projectSlug,
    detail: { kind, day },
  });
  return { row, path: pathWritten };
}

export async function recordMoney(
  pool: Pool,
  user: BrainUser,
  input: {
    projectSlug?: string | null;
    day: string;
    direction: "in" | "out";
    amountMinor: number;
    currency: string;
    category: string;
    note: string;
  },
) {
  const day = assertDay(input.day);
  const projectSlug = input.projectSlug ? assertSlug(input.projectSlug) : null;
  const project = projectSlug ? await getProject(pool, user.id, projectSlug) : null;
  if (projectSlug && !project) throw new BrainError("not_found", "Project not found.", 404);
  const row = await insertMoney(pool, user.id, {
    projectId: project?.id ?? null,
    projectSlug,
    day,
    direction: input.direction,
    amountMinor: input.amountMinor,
    currency: input.currency,
    category: input.category,
    note: input.note,
  });
  const financeLine = formatFinanceRow(input);
  try {
    const root = userWorkspaceRoot(user.id);
    if (projectSlug) {
      const file = input.direction === "in" ? "finance/income.md" : "finance/costs.md";
      await appendTableRow(root, projectFile(projectSlug, file), financeLine);
    }
    await appendTableRow(root, `${CANONICAL_BRAIN_DIR}/finance.md`, financeLine);
    await appendDailyLog(root, {
      projectSlug,
      day,
      kind: "money",
      source: "user",
      body: `${input.direction} ${input.currency} ${(input.amountMinor / 100).toFixed(2)} (${input.category}) ${input.note}`.trim(),
    });
    await ensureJournalLink(root, day, projectSlug);
  } catch (err) {
    if (err instanceof BrainError) throw err;
  }
  await insertLog(pool, user.id, {
    projectId: project?.id ?? null,
    projectSlug,
    day,
    kind: "money",
    source: "user",
    body: `${input.direction} ${input.currency} ${(input.amountMinor / 100).toFixed(2)}`,
  });
  await insertAudit(pool, { actorUserId: user.id, userId: user.id, action: "record_money", projectSlug, detail: { day, direction: input.direction } });
  return row;
}

export async function updateProjectDocuments(
  pool: Pool,
  user: BrainUser,
  slug: string,
  patch: { name?: string; status?: string; overview?: string; timeline?: string; decisions?: string },
) {
  const project = await getProject(pool, user.id, slug);
  if (!project) throw new BrainError("not_found", "Project not found.", 404);
  const row = await updateProjectRow(pool, user.id, slug, {
    name: patch.name,
    status: patch.status,
    overview: patch.overview,
  });
  try {
    const root = userWorkspaceRoot(user.id);
    if (patch.overview !== undefined) await writeLivingDocument(root, livingRelative(slug, "overview"), patch.overview);
    if (patch.timeline !== undefined) await writeLivingDocument(root, livingRelative(slug, "timeline"), patch.timeline);
    if (patch.decisions !== undefined) await writeLivingDocument(root, livingRelative(slug, "decisions"), patch.decisions);
    if (patch.status !== undefined) {
      const status = `# Status — ${patch.name ?? project.name}\n\n## Now {#now}\n\n${patch.status}\n`;
      await writeLivingDocument(root, livingRelative(slug, "status"), status);
    }
  } catch (err) {
    if (err instanceof BrainError) throw err;
  }
  await insertAudit(pool, { actorUserId: user.id, userId: user.id, action: "update_project", projectSlug: slug });
  return row;
}

export async function readBrainFile(userId: string, relative: string): Promise<string> {
  const safe = assertBrainRelativePath(relative);
  const { absInside } = await import("@devspace/brain-kit");
  try {
    return await readFile(absInside(userWorkspaceRoot(userId), `${CANONICAL_BRAIN_DIR}/${safe}`), "utf8");
  } catch {
    throw new BrainError("not_found", "File not found.", 404);
  }
}

export async function treeFor(userId: string) {
  return listBrainTree(userWorkspaceRoot(userId));
}

export async function reindexFromDisk(pool: Pool, user: BrainUser) {
  const root = userWorkspaceRoot(user.id);
  const slugs = await listProjectSlugs(root);
  const projects: Array<{ slug: string; name: string; origin: "auto" | "manual"; overview: string }> = [];
  const logs: Array<{ slug: string | null; day: string; kind: string; source: string; body: string }> = [];
  for (const slug of slugs) {
    let overview = "";
    let name = slug;
    try {
      overview = await readFile(
        (await import("@devspace/brain-kit")).absInside(root, `${CANONICAL_BRAIN_DIR}/${slug}/overview.md`),
        "utf8",
      );
      const readme = await readFile(
        (await import("@devspace/brain-kit")).absInside(root, `${CANONICAL_BRAIN_DIR}/${slug}/README.md`),
        "utf8",
      );
      name = readme.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? slug;
    } catch {
      // missing files
    }
    projects.push({ slug, name, origin: "manual", overview });
  }
  const counts = await replaceUserIndex(pool, user.id, { projects, logs, money: [] });
  await insertAudit(pool, { actorUserId: user.id, userId: user.id, action: "reindex", detail: counts });
  return counts;
}
