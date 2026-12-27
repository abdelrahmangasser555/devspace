import { newId } from "@devspace/db";
import { requireAdminActorPermission, requireGlobalPermission } from "../admin-auth.js";
import { isAppId, isChannel, withTransaction, type ReleaseChannel } from "../admin-control.js";
import { recordAction } from "../audit.js";
import type { AppContext } from "../context.js";

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error) && typeof error === "object" && (error as { code?: string }).code === "23505";
}

function mapRelease(row: Record<string, unknown> | undefined) {
  if (!row) return null;
  return {
    id: row.id,
    appId: row.app_id,
    version: row.version,
    notes: row.notes,
    channel: row.channel,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

async function loadReleaseState(pool: AppContext["pool"], appId: string, channel: ReleaseChannel) {
  const state = await pool.query(
    `SELECT current_release_id, previous_release_id FROM app_release_state WHERE app_id = $1 AND channel = $2`,
    [appId, channel],
  );
  const releases = await pool.query(
    `SELECT * FROM app_releases WHERE app_id = $1 AND channel = $2 ORDER BY created_at DESC`,
    [appId, channel],
  );
  const byId = new Map(releases.rows.map((row) => [row.id as string, row]));
  const currentId = state.rows[0]?.current_release_id as string | undefined;
  const previousId = state.rows[0]?.previous_release_id as string | undefined;
  return {
    appId,
    channel,
    current: mapRelease(currentId ? byId.get(currentId) : undefined),
    previous: mapRelease(previousId ? byId.get(previousId) : undefined),
    releases: releases.rows.map((row) => mapRelease(row)),
  };
}

export function registerAdminReleaseRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/admin/apps/:appId/releases", async (request, reply) => {
    const admin = await requireAdminActorPermission(auth, pool, request, reply, "releases.view");
    if (!admin) return;
    const { appId } = request.params as { appId: string };
    if (!isAppId(appId)) return reply.code(404).send({ error: "App not found." });
    const channelRaw = String((request.query as { channel?: string }).channel ?? "stable");
    if (!isChannel(channelRaw)) return reply.code(400).send({ error: "Unknown channel." });
    return loadReleaseState(pool, appId, channelRaw);
  });

  app.post("/v1/admin/apps/:appId/releases", async (request, reply) => {
    const admin = await requireGlobalPermission(auth, pool, request, reply, "releases.manage");
    if (!admin) return;
    const { appId } = request.params as { appId: string };
    if (!isAppId(appId)) return reply.code(404).send({ error: "App not found." });
    const body = (request.body ?? {}) as { version?: string; notes?: string; channel?: string };
    const version = typeof body.version === "string" ? body.version.trim() : "";
    const notes = typeof body.notes === "string" ? body.notes.trim() : "";
    const channel = body.channel ?? "stable";
    // Keep accepting existing numeric versions, and accept the fork format <upstream>-devspace.<N>.
    const legacyVersion = /^\d+\.\d+\.\d+$/.test(version);
    const forkVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)-devspace\.[1-9]\d*$/.test(version);
    if (!legacyVersion && !forkVersion) {
      return reply.code(400).send({ error: "version must be dotted numbers or <upstream>-devspace.<N>." });
    }
    if (!notes) return reply.code(400).send({ error: "notes are required." });
    if (!isChannel(channel)) return reply.code(400).send({ error: "Unknown channel." });
    const duplicate = await pool.query(`SELECT id FROM app_releases WHERE app_id = $1 AND version = $2`, [appId, version]);
    if (duplicate.rowCount) return reply.code(409).send({ error: "That version is already registered." });
    const releaseId = newId("rel");
    try {
      await withTransaction(pool, async (client) => {
        await client.query(
          `INSERT INTO app_releases (id, app_id, version, notes, channel, created_by)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [releaseId, appId, version, notes, channel, admin.id],
        );
        const state = await client.query(
          `SELECT current_release_id FROM app_release_state WHERE app_id = $1 AND channel = $2`,
          [appId, channel],
        );
        const previous = state.rows[0]?.current_release_id ?? null;
        await client.query(
          `INSERT INTO app_release_state (app_id, channel, current_release_id, previous_release_id, updated_at)
           VALUES ($1,$2,$3,$4, now())
           ON CONFLICT (app_id, channel) DO UPDATE SET
             previous_release_id = app_release_state.current_release_id,
             current_release_id = EXCLUDED.current_release_id,
             updated_at = now()`,
          [appId, channel, releaseId, previous],
        );
        await recordAction(client, {
          actorUserId: admin.id,
          action: "releases.register",
          after: { appId, version, channel, notes },
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) return reply.code(409).send({ error: "That version is already registered." });
      throw error;
    }
    return loadReleaseState(pool, appId, channel);
  });

  app.post("/v1/admin/apps/:appId/rollback", async (request, reply) => {
    const admin = await requireGlobalPermission(auth, pool, request, reply, "releases.manage");
    if (!admin) return;
    const { appId } = request.params as { appId: string };
    if (!isAppId(appId)) return reply.code(404).send({ error: "App not found." });
    const body = (request.body ?? {}) as { channel?: string };
    const channel = body.channel ?? "stable";
    if (!isChannel(channel)) return reply.code(400).send({ error: "Unknown channel." });
    const state = await pool.query(
      `SELECT current_release_id, previous_release_id FROM app_release_state WHERE app_id = $1 AND channel = $2`,
      [appId, channel],
    );
    if (!state.rowCount || !state.rows[0].previous_release_id) {
      return reply.code(409).send({ error: "No previous version is available to roll back to." });
    }
    await withTransaction(pool, async (client) => {
      await client.query(
        `UPDATE app_release_state
         SET current_release_id = previous_release_id,
             previous_release_id = current_release_id,
             updated_at = now()
         WHERE app_id = $1 AND channel = $2`,
        [appId, channel],
      );
      await recordAction(client, {
        actorUserId: admin.id,
        action: "releases.rollback",
        before: {
          current: state.rows[0].current_release_id,
          previous: state.rows[0].previous_release_id,
        },
        after: {
          current: state.rows[0].previous_release_id,
          previous: state.rows[0].current_release_id,
        },
      });
    });
    return loadReleaseState(pool, appId, channel);
  });
}
