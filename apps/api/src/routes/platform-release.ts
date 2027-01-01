import { newId } from "@devspace/db";
import {
  assertValidSignature,
  isPlatformChannel,
  parsePlatformManifest,
  toTauriUpdater,
  type PlatformChannel,
} from "@devspace/release";
import { requireAdminActorPermission, requireGlobalPermission } from "../admin-auth.js";
import { recordAction } from "../audit.js";
import type { AppContext } from "../context.js";

function publicKey(): string | null {
  return process.env.DEVSPACE_RELEASE_PUBLIC_KEY?.trim() || null;
}

function mapRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    version: String(row.version),
    channel: String(row.channel) as PlatformChannel,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

function envelope(row: Record<string, unknown>) {
  return {
    manifest: row.manifest,
    signature: String(row.signature),
    algorithm: "ed25519" as const,
  };
}

export function registerPlatformReleaseRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/releases/latest", async (request, reply) => {
    const channelRaw = String((request.query as { channel?: string }).channel ?? "stable");
    if (!isPlatformChannel(channelRaw)) return reply.code(400).send({ error: "Unknown channel." });
    const result = await pool.query(
      `SELECT * FROM platform_releases WHERE channel = $1 ORDER BY created_at DESC LIMIT 1`,
      [channelRaw],
    );
    const row = result.rows[0];
    if (!row) return reply.code(404).send({ error: "No platform release is published for that channel." });
    return envelope(row);
  });

  app.get("/v1/releases/tauri/:target/:arch/:currentVersion", async (request, reply) => {
    const channelRaw = String((request.query as { channel?: string }).channel ?? "stable");
    if (!isPlatformChannel(channelRaw)) return reply.code(400).send({ error: "Unknown channel." });
    const { target } = request.params as { target: string; arch: string; currentVersion: string };
    const appId = target === "admin" || target === "admin-desktop" ? "admin-desktop" : "dev-box";
    const result = await pool.query(
      `SELECT * FROM platform_releases WHERE channel = $1 ORDER BY created_at DESC LIMIT 1`,
      [channelRaw],
    );
    const row = result.rows[0];
    if (!row) return reply.code(404).send({ error: "No platform release is published for that channel." });
    const key = publicKey();
    if (key) {
      try {
        assertValidSignature(row.manifest, String(row.signature), key);
      } catch {
        return reply.code(500).send({ error: "The stored release signature is invalid." });
      }
    }
    const manifest = parsePlatformManifest(row.manifest);
    const signatures = (row.manifest as { tauriSignatures?: Record<string, string> }).tauriSignatures ?? {};
    return toTauriUpdater(manifest, appId, signatures);
  });

  app.get("/v1/admin/platform-releases", async (request, reply) => {
    const admin = await requireAdminActorPermission(auth, pool, request, reply, "releases.view");
    if (!admin) return;
    const channelRaw = String((request.query as { channel?: string }).channel ?? "stable");
    if (!isPlatformChannel(channelRaw)) return reply.code(400).send({ error: "Unknown channel." });
    const result = await pool.query(
      `SELECT id, version, channel, created_at FROM platform_releases WHERE channel = $1 ORDER BY created_at DESC`,
      [channelRaw],
    );
    return { releases: result.rows.map((row) => mapRow(row)) };
  });

  app.post("/v1/admin/platform-releases", async (request, reply) => {
    const admin = await requireGlobalPermission(auth, pool, request, reply, "releases.manage");
    if (!admin) return;
    const body = (request.body ?? {}) as { channel?: string; manifest?: unknown; signature?: string };
    const channel = body.channel ?? "stable";
    if (!isPlatformChannel(channel)) return reply.code(400).send({ error: "Unknown channel." });
    const signature = typeof body.signature === "string" ? body.signature.trim() : "";
    if (!signature) return reply.code(400).send({ error: "signature is required." });
    let manifest;
    try {
      manifest = parsePlatformManifest(body.manifest);
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : "Invalid manifest." });
    }
    if (manifest.channel !== channel) {
      return reply.code(400).send({ error: "manifest.channel must match the publish channel." });
    }
    const key = publicKey();
    if (!key) return reply.code(503).send({ error: "DEVSPACE_RELEASE_PUBLIC_KEY is not configured." });
    try {
      assertValidSignature(manifest, signature, key);
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : "Invalid signature." });
    }
    const duplicate = await pool.query(
      `SELECT id FROM platform_releases WHERE version = $1 AND channel = $2`,
      [manifest.platformVersion, channel],
    );
    if (duplicate.rowCount) return reply.code(409).send({ error: "That version is already published on this channel." });
    const id = newId("prel");
    await pool.query(
      `INSERT INTO platform_releases (id, version, channel, manifest, signature, created_by)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6)`,
      [id, manifest.platformVersion, channel, JSON.stringify(manifest), signature, admin.id],
    );
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "platform_release.publish",
      after: { version: manifest.platformVersion, channel },
    });
    return { manifest, signature, algorithm: "ed25519" as const };
  });
}
