import { adaptersFor, emitSkill, SKILL_LIMITS, SkillError } from "@devspace/skills-kit";
import type { SkillListQuery, SkillRejectRequest, SkillUploadRequest } from "@devspace/contracts";
import { requireGlobalPermission } from "../admin-auth.js";
import type { AppContext } from "../context.js";
import { cacheClear } from "../skills/cache.js";
import { parseUploadBody, skillErrorStatus } from "../skills/parse-upload.js";
import { admitSkillMutation, releaseSkillMutation } from "../skills/rate-limit.js";
import { seedCuratedSkills } from "../skills/seed.js";
import {
  canViewSkill,
  canonical,
  countInstalls,
  countUserUploads,
  deleteInstall,
  detail,
  getCatalogueSkill,
  getInstallBySlug,
  insertAudit,
  insertUploadedSkill,
  listCatalogue,
  listInstalled,
  moderateSkill,
  requestPublish,
  upsertInstall,
} from "../skills/store.js";
import { publicAdapters, toInstall } from "../skills/map.js";
import { removeSkillAdapters, writeSkillAdapters } from "../skills/workspace.js";
import { requireUser } from "../session.js";

const USER_OPTS = { requireDevbox: true, allowBearer: true } as const;

function queryOf(request: { query?: unknown }): SkillListQuery {
  const raw = (request.query ?? {}) as Record<string, string | undefined>;
  const limit = raw.limit ? Number(raw.limit) : undefined;
  return {
    q: raw.q,
    category: raw.category,
    cursor: raw.cursor,
    limit: Number.isFinite(limit) ? limit : undefined,
  };
}

export function registerSkillRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/skills/catalogue", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    return listCatalogue(pool, { ...queryOf(request), viewerCompanyId: user.companyId });
  });

  app.get("/v1/skills/catalogue/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { id } = request.params as { id: string };
    const row = await getCatalogueSkill(pool, id, user.id);
    if (!row || !canViewSkill(row, user.id, false, user.companyId)) {
      return reply.code(404).send({ error: "Skill not found." });
    }
    return { skill: detail(row) };
  });

  app.post("/v1/skills/catalogue/:id/install", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const admitted = admitSkillMutation(user.id, "install");
    if (admitted !== "ok") {
      return reply.code(429).send({
        error: admitted === "busy" ? "Too many skill operations in flight." : "Install rate limit exceeded.",
        code: "rate_limited",
      });
    }
    try {
      const { id } = request.params as { id: string };
      const row = await getCatalogueSkill(pool, id, user.id);
      if (!row || !canViewSkill(row, user.id, false, user.companyId)) {
        return reply.code(404).send({ error: "Skill not found." });
      }
      const installed = await countInstalls(pool, user.id);
      if (installed >= SKILL_LIMITS.maxSkillsPerUser) {
        return reply.code(400).send({ error: `A user may install at most ${SKILL_LIMITS.maxSkillsPerUser} skills.`, code: "quota" });
      }
      const skill = canonical(row);
      const install = await upsertInstall(pool, user.id, row.id, row.slug, row.version);
      const adapters = await writeSkillAdapters(user.id, skill);
      await insertAudit(pool, {
        actorUserId: user.id,
        userId: user.id,
        action: "install",
        skillId: row.id,
        slug: row.slug,
        detail: { version: row.version },
      });
      return { install: toInstall(install), skill: detail(row), adapters: publicAdapters(adapters) };
    } finally {
      releaseSkillMutation(user.id);
    }
  });

  app.get("/v1/skills/installed", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    return { skills: await listInstalled(pool, user.id) };
  });

  app.delete("/v1/skills/installed/:slug", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { slug } = request.params as { slug: string };
    const removed = await deleteInstall(pool, user.id, slug);
    if (!removed) return reply.code(404).send({ error: "That skill is not installed." });
    await removeSkillAdapters(user.id, slug);
    await insertAudit(pool, {
      actorUserId: user.id,
      userId: user.id,
      action: "uninstall",
      skillId: removed.skill_id,
      slug,
    });
    return { ok: true };
  });

  app.post("/v1/skills/installed/:slug/update", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { slug } = request.params as { slug: string };
    const existing = await getInstallBySlug(pool, user.id, slug);
    if (!existing) return reply.code(404).send({ error: "That skill is not installed." });
    const row = existing.skill;
    const skill = canonical(row);
    const install = await upsertInstall(pool, user.id, row.id, row.slug, row.version);
    const adapters = await writeSkillAdapters(user.id, skill);
    await insertAudit(pool, {
      actorUserId: user.id,
      userId: user.id,
      action: "update",
      skillId: row.id,
      slug,
      detail: { version: row.version },
    });
    return { install: toInstall(install), skill: detail(row), adapters: publicAdapters(adapters) };
  });

  app.get("/v1/skills/mine", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const q = queryOf(request);
    return listCatalogue(pool, { ...q, ownerUserId: user.id, origin: "upload", limit: q.limit ?? 100 });
  });

  app.post(
    "/v1/skills/preview",
    { bodyLimit: 2 * 1024 * 1024 },
    async (request, reply) => {
      const user = await requireUser(auth, pool, request, reply, USER_OPTS);
      if (!user) return;
      try {
        const skill = parseUploadBody((request.body ?? {}) as SkillUploadRequest);
        const formats = {
          skill_md: emitSkill(skill, "skill_md"),
          cursor_mdc: emitSkill(skill, "cursor_mdc"),
          agents_md: emitSkill(skill, "agents_md"),
          codex_prompt: emitSkill(skill, "codex_prompt"),
          json: emitSkill(skill, "json"),
          yaml: emitSkill(skill, "yaml"),
        };
        const adapters = publicAdapters(adaptersFor(skill));
        return {
          skill: {
            slug: skill.slug,
            name: skill.name,
            description: skill.description,
            version: skill.version,
            body: skill.body,
            files: skill.files,
            metadata: skill.metadata,
            sourceFormat: skill.sourceFormat,
          },
          formats,
          adapters,
        };
      } catch (error) {
        if (error instanceof SkillError) {
          return reply.code(skillErrorStatus(error)).send({ error: error.message, code: error.code });
        }
        throw error;
      }
    },
  );

  app.post(
    "/v1/skills/upload",
    { bodyLimit: 2 * 1024 * 1024 },
    async (request, reply) => {
      const user = await requireUser(auth, pool, request, reply, USER_OPTS);
      if (!user) return;
      const admitted = admitSkillMutation(user.id, "upload");
      if (admitted !== "ok") {
        return reply.code(429).send({
          error: admitted === "busy" ? "Too many skill operations in flight." : "Upload rate limit exceeded.",
          code: "rate_limited",
        });
      }
      try {
        const uploads = await countUserUploads(pool, user.id);
        if (uploads >= SKILL_LIMITS.maxSkillsPerUser) {
          return reply.code(400).send({ error: `A user may upload at most ${SKILL_LIMITS.maxSkillsPerUser} skills.`, code: "quota" });
        }
        let skill;
        try {
          skill = parseUploadBody((request.body ?? {}) as SkillUploadRequest);
        } catch (error) {
          if (error instanceof SkillError) {
            await insertAudit(pool, {
              actorUserId: user.id,
              userId: user.id,
              action: "upload_rejected",
              slug: skillSlugOrNull(error),
              detail: { code: error.code, message: error.message },
            });
            return reply.code(skillErrorStatus(error)).send({ error: error.message, code: error.code });
          }
          throw error;
        }
        try {
          const row = await insertUploadedSkill(pool, user.id, skill, skill.metadata, skill.sourceFormat);
          await insertAudit(pool, {
            actorUserId: user.id,
            userId: user.id,
            action: "upload",
            skillId: row.id,
            slug: row.slug,
            detail: { sourceFormat: skill.sourceFormat },
          });
          return { skill: detail(row) };
        } catch (error) {
          const code = (error as { code?: string }).code;
          if (code === "23505") {
            return reply.code(409).send({ error: "You already uploaded a skill with that slug.", code: "duplicate_slug" });
          }
          throw error;
        }
      } finally {
        releaseSkillMutation(user.id);
      }
    },
  );

  app.post("/v1/skills/:id/publish", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { id } = request.params as { id: string };
    const row = await requestPublish(pool, id, user.id);
    if (!row) return reply.code(404).send({ error: "Skill not found." });
    await insertAudit(pool, {
      actorUserId: user.id,
      userId: user.id,
      action: "publish",
      skillId: row.id,
      slug: row.slug,
    });
    return { skill: detail(row) };
  });

  app.get("/v1/admin/skills/pending", async (request, reply) => {
    const admin = await requireGlobalPermission(auth, pool, request, reply, "skills.moderate");
    if (!admin) return;
    const q = queryOf(request);
    return listCatalogue(pool, { ...q, status: "pending", visibility: "private" });
  });

  app.post("/v1/admin/skills/:id/approve", async (request, reply) => {
    const admin = await requireGlobalPermission(auth, pool, request, reply, "skills.moderate");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const row = await moderateSkill(pool, id, "approve");
    if (!row) return reply.code(404).send({ error: "Skill not found." });
    await insertAudit(pool, {
      actorUserId: admin.id,
      userId: row.owner_user_id,
      action: "approve",
      skillId: row.id,
      slug: row.slug,
    });
    return { skill: detail(row) };
  });

  app.post("/v1/admin/skills/:id/reject", async (request, reply) => {
    const admin = await requireGlobalPermission(auth, pool, request, reply, "skills.moderate");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as SkillRejectRequest;
    const row = await moderateSkill(pool, id, "reject");
    if (!row) return reply.code(404).send({ error: "Skill not found." });
    await insertAudit(pool, {
      actorUserId: admin.id,
      userId: row.owner_user_id,
      action: "reject",
      skillId: row.id,
      slug: row.slug,
      detail: { reason: body.reason ?? "" },
    });
    return { skill: detail(row) };
  });
}

function skillSlugOrNull(_error: SkillError): string | null {
  return null;
}

/** Test helper: seed catalogue and drop the in-process cache. */
export async function resetSkillsState(pool: Parameters<typeof seedCuratedSkills>[0]): Promise<number> {
  cacheClear();
  return seedCuratedSkills(pool);
}
