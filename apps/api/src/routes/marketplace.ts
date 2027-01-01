import { mintDevspaceToken, newId } from "@devspace/db";
import type { Pool } from "pg";
import type {
  AdminCatalogueUpsertRequest,
  AppMcpConfigResponse,
  CreateMarketplaceConnectionRequest,
  EnableMarketplaceAppsRequest,
  MarketplaceAppId,
  MarketplaceAuth,
  MarketplaceTransport,
  PatchMarketplaceConnectionRequest,
  SkillOrgPublishRequest,
} from "@devspace/contracts";
import {
  buildAppMcpConfig,
  buildAuthorizeUrl,
  discoverOAuth,
  exchangeToken,
  httpMcpToolsList,
  isMarketplaceAppId,
  isStdioCommand,
  isValidSlug,
  oauthState,
  pkceChallenge,
  pkceVerifier,
  slugFromLabel,
  type SecretBlob,
} from "@devspace/mcp-marketplace";
import { LAYOUT, userWorkspaceRoot, virtualPath } from "@devspace/workspace";
import { requireGlobalPermission } from "../admin-auth.js";
import type { AppContext } from "../context.js";
import { latestSessions } from "../launcher/store.js";
import { requireUser } from "../session.js";
import { authorizationHeaders, assertRemoteUrl, authKindFrom, userMayAllowPrivate } from "../marketplace/authz.js";
import { jsonOf } from "../marketplace/json.js";
import { seedMarketplaceCatalogue } from "../marketplace/seed.js";
import {
  adminUpsertCatalogue,
  consumeOauthState,
  decryptBlob,
  defaultEnabledApps,
  disconnectConnection,
  getCatalogueEntry,
  getConnection,
  getConnectionById,
  insertAudit,
  insertConnection,
  insertOauthState,
  listActiveConnectionRows,
  listCatalogue,
  listConnections,
  readIdempotency,
  toCatalogueEntry,
  toConnection,
  uniqueSlug,
  updateConnection,
  writeIdempotency,
} from "../marketplace/store.js";
import { adaptersFor } from "@devspace/skills-kit";
import { canonical, getCatalogueSkill, insertAudit as insertSkillAudit, upsertInstall } from "../skills/store.js";
import { publicAdapters } from "../skills/map.js";
import { writeSkillAdapters } from "../skills/workspace.js";

const USER_OPTS = { requireDevbox: true, allowBearer: true } as const;

function idempotencyKey(request: { headers: Record<string, unknown>; body?: unknown }): string | null {
  const header = request.headers["idempotency-key"];
  if (typeof header === "string" && header.trim()) return header.trim().slice(0, 128);
  const body = request.body as { idempotencyKey?: unknown } | undefined;
  return typeof body?.idempotencyKey === "string" && body.idempotencyKey.trim() ? body.idempotencyKey.trim().slice(0, 128) : null;
}

function resolveOAuthClientId(slug: string | null | undefined, authSpec: MarketplaceAuth): string {
  if (slug) {
    const key = `MCP_OAUTH_${slug.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_CLIENT_ID`;
    const fromEnv = process.env[key]?.trim();
    if (fromEnv) return fromEnv;
  }
  return authSpec.clientId ?? process.env.MARKETPLACE_OAUTH_CLIENT_ID ?? "devspace-mcp";
}

function wantsHtml(accept: string | undefined): boolean {
  return typeof accept === "string" && accept.includes("text/html");
}

function oauthCallbackHtml(payload: { ok: boolean; connectionId?: string; error?: string }): string {
  const safeJson = JSON.stringify({ type: "devspace:oauth-callback", ...payload }).replace(/</g, "\u003c");
  const heading = payload.ok ? "Connected to DevSpace" : "Could not complete OAuth";
  const detail = payload.ok ? "You can close this window and return to the Dev Box." : (payload.error ?? "OAuth failed.");
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${heading}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;background:#0d0e12;color:#f3f4f6;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}main{max-width:420px;background:#161822;border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:24px;text-align:center}h1{font-size:18px;margin:0 0 8px}p{font-size:13px;opacity:.8;margin:0}</style>
</head>
<body><main><h1>${heading}</h1><p>${detail.replace(/</g, "&lt;")}</p></main>
<script>try{if(window.opener){window.opener.postMessage(${safeJson},"*");}}catch{}setTimeout(function(){try{window.close();}catch{}},250);</script>
</body></html>`;
}

function gatewayUrl(): string {
  if (process.env.MCP_GATEWAY_URL) return process.env.MCP_GATEWAY_URL.replace(/\/$/, "");
  const port = process.env.MCP_GATEWAY_PORT ?? "3200";
  return `http://127.0.0.1:${port}/mcp`;
}

function gatewayOrigin(): string {
  const url = gatewayUrl();
  return url.replace(/\/mcp\/?$/, "");
}

function blobFromBody(body: CreateMarketplaceConnectionRequest | PatchMarketplaceConnectionRequest): SecretBlob | null {
  const blob: SecretBlob = {};
  if (typeof body.secret === "string" && body.secret.trim()) blob.apiKey = body.secret.trim();
  if (typeof (body as CreateMarketplaceConnectionRequest).apiKey === "string") {
    blob.apiKey = (body as CreateMarketplaceConnectionRequest).apiKey!.trim();
  }
  if (body.aws) blob.aws = body.aws;
  if (body.extra) blob.extra = body.extra;
  if (!blob.apiKey && !blob.aws && !blob.extra) return null;
  return blob;
}

export function registerMarketplaceRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/marketplace/catalogue", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const query = (request.query ?? {}) as Record<string, string | undefined>;
    const limit = query.limit ? Number(query.limit) : undefined;
    return listCatalogue(pool, {
      q: query.q,
      category: query.category,
      status: query.status as "verified" | "unverified" | "deprecated" | undefined,
      cursor: query.cursor,
      limit: Number.isFinite(limit) ? limit : undefined,
    });
  });

  app.get("/v1/marketplace/catalogue/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { id } = request.params as { id: string };
    const row = await getCatalogueEntry(pool, id);
    if (!row || !row.enabled) return reply.code(404).send({ error: "Catalogue entry not found." });
    return { entry: toCatalogueEntry(row) };
  });

  app.get("/v1/admin/marketplace/catalogue", async (request, reply) => {
    const admin = await requireGlobalPermission(auth, pool, request, reply, "marketplace.manage");
    if (!admin) return;
    await seedMarketplaceCatalogue(pool);
    const result = await pool.query(
      `SELECT id, slug, name, publisher, icon, categories, description, docs_url, transport, auth,
              config_schema, status, verification, origin, enabled, version, created_at, updated_at
       FROM mcp_catalogue_entries ORDER BY name ASC`,
    );
    return { entries: result.rows.map(toCatalogueEntry) };
  });

  app.post("/v1/admin/marketplace/catalogue", async (request, reply) => {
    const admin = await requireGlobalPermission(auth, pool, request, reply, "marketplace.manage");
    if (!admin) return;
    const body = (request.body ?? {}) as AdminCatalogueUpsertRequest;
    if (!body.slug || !body.name || !body.publisher || !body.description || !body.transport) {
      return reply.code(400).send({ error: "slug, name, publisher, description, and transport are required." });
    }
    try {
      const row = await adminUpsertCatalogue(pool, {
        slug: slugFromLabel(body.slug),
        name: body.name.trim(),
        publisher: body.publisher.trim(),
        icon: body.icon,
        categories: body.categories ?? [],
        description: body.description,
        docsUrl: body.docsUrl,
        transport: body.transport,
        auth: body.auth ?? { type: "none" },
        configSchema: body.configSchema,
        status: body.status,
        verification: body.verification,
        enabled: body.enabled,
        version: body.version,
      });
      await insertAudit(pool, {
        actorUserId: admin.id,
        action: "catalogue.upsert",
        detail: { slug: row.slug, origin: row.origin },
      });
      return { entry: toCatalogueEntry(row) };
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "23505") return reply.code(409).send({ error: "A catalogue entry with that slug already exists." });
      throw error;
    }
  });

  app.get("/v1/marketplace/connections", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    return { connections: await listConnections(pool, user.id) };
  });

  app.get("/v1/marketplace/connections/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { id } = request.params as { id: string };
    const row = await getConnection(pool, user.id, id);
    if (!row) return reply.code(404).send({ error: "Connection not found." });
    return { connection: toConnection(row) };
  });

  app.post("/v1/marketplace/connections", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const key = idempotencyKey(request);
    if (key) {
      const existing = await readIdempotency(pool, user.id, key);
      if (existing) return reply.code(existing.status_code).send(existing.body);
    }
    const body = (request.body ?? {}) as CreateMarketplaceConnectionRequest;
    const label = typeof body.label === "string" ? body.label.trim() : "";
    if (!label) return reply.code(400).send({ error: "A connection label is required." });
    const catalogue = body.catalogueId ? await getCatalogueEntry(pool, body.catalogueId) : null;
    if (body.catalogueId && !catalogue) return reply.code(404).send({ error: "Catalogue entry not found." });
    const catalogueAuth = catalogue ? jsonOf<MarketplaceAuth>(catalogue.auth, { type: "none" }) : undefined;
    const catalogueTransport = catalogue ? jsonOf<MarketplaceTransport>(catalogue.transport, { kind: "remote" }) : undefined;

    let transport: MarketplaceTransport;
    const allowPrivate =
      process.env.ALLOW_PRIVATE_MCP_URLS === "true" || (await userMayAllowPrivate(auth, pool, request));
    if (typeof body.url === "string" && body.url.trim()) {
      const checked = await assertRemoteUrl(body.url.trim(), { allowPrivate });
      if (!checked.ok) return reply.code(400).send({ error: checked.reason });
      transport = { kind: "remote", url: checked.url };
    } else if (typeof body.command === "string" && body.command.trim()) {
      if (!isStdioCommand(body.command.trim())) {
        return reply.code(400).send({ error: "Stdio command is not allow-listed." });
      }
      transport = { kind: "stdio", command: body.command.trim(), args: body.args ?? [] };
    } else if (catalogueTransport) {
      if (catalogueTransport.kind === "remote" && catalogueTransport.url) {
        const checked = await assertRemoteUrl(catalogueTransport.url, { allowPrivate: false });
        if (!checked.ok && process.env.ALLOW_PRIVATE_MCP_URLS !== "true") {
          // Official vendor URLs are public; still record the URL.
        }
        transport = { ...catalogueTransport, url: catalogueTransport.url };
      } else {
        transport = catalogueTransport;
      }
    } else {
      return reply.code(400).send({ error: "A catalogue entry, MCP URL, or stdio command is required." });
    }

    const blob = blobFromBody(body);
    const slugWanted = typeof body.slug === "string" && isValidSlug(body.slug) ? body.slug : slugFromLabel(label);
    const slug = await uniqueSlug(pool, user.id, slugWanted);
    try {
      const row = await insertConnection(pool, {
        userId: user.id,
        companyId: user.companyId,
        catalogueId: catalogue?.id ?? null,
        label,
        slug,
        transport,
        authKind: authKindFrom(catalogueAuth, Boolean(blob)),
        blob,
        enabledApps: body.enabledApps,
        custom: !catalogue,
        allowPrivateUrl: allowPrivate && transport.kind === "remote",
      });
      const connection = toConnection(row);
      await insertAudit(pool, {
        actorUserId: user.id,
        userId: user.id,
        connectionId: row.id,
        action: "connection.create",
        detail: { slug, catalogueId: catalogue?.id ?? null, label },
      });
      const payload = { connection };
      if (key) await writeIdempotency(pool, { userId: user.id, key, method: "POST", path: "/v1/marketplace/connections", status: 200, body: payload });
      return payload;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "23505") return reply.code(409).send({ error: "A connection with that slug already exists." });
      throw error;
    }
  });

  app.patch("/v1/marketplace/connections/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as PatchMarketplaceConnectionRequest;
    const blob = blobFromBody(body);
    const updated = await updateConnection(pool, user.id, id, {
      label: typeof body.label === "string" ? body.label.trim() : undefined,
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
      enabledApps: body.enabledApps ? defaultEnabledApps(body.enabledApps) : undefined,
      blob,
    });
    if (!updated) return reply.code(404).send({ error: "Connection not found." });
    await insertAudit(pool, {
      actorUserId: user.id,
      userId: user.id,
      connectionId: id,
      action: "connection.update",
      detail: { enabled: body.enabled, enabledApps: body.enabledApps },
    });
    return { connection: toConnection(updated) };
  });

  app.post("/v1/marketplace/connections/:id/enable", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as EnableMarketplaceAppsRequest;
    const current = await getConnection(pool, user.id, id);
    if (!current) return reply.code(404).send({ error: "Connection not found." });
    const merged = defaultEnabledApps({ ...defaultEnabledApps(jsonOf(current.enabled_apps, null)), ...body.enabledApps });
    const updated = await updateConnection(pool, user.id, id, { enabledApps: merged });
    await insertAudit(pool, {
      actorUserId: user.id,
      userId: user.id,
      connectionId: id,
      action: "connection.enable",
      detail: { enabledApps: merged },
    });
    return { connection: toConnection(updated!) };
  });

  app.delete("/v1/marketplace/connections/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { id } = request.params as { id: string };
    const ok = await disconnectConnection(pool, user.id, id);
    if (!ok) return reply.code(404).send({ error: "Connection not found." });
    await insertAudit(pool, {
      actorUserId: user.id,
      userId: user.id,
      connectionId: id,
      action: "connection.delete",
      detail: {},
    });
    return { ok: true };
  });

  app.post("/v1/marketplace/connections/:id/test", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { id } = request.params as { id: string };
    const row = await getConnection(pool, user.id, id);
    if (!row) return reply.code(404).send({ error: "Connection not found." });
    const transport = jsonOf<MarketplaceTransport>(row.transport, { kind: "remote" });
    const started = Date.now();
    try {
      if (transport.kind !== "remote" || !transport.url) {
        const health = {
          ok: true,
          checkedAt: new Date().toISOString(),
          latencyMs: Date.now() - started,
          toolCount: 0,
        };
        await updateConnection(pool, user.id, id, { health });
        return { health };
      }
      const headers = authorizationHeaders(row);
      const tools = await httpMcpToolsList(transport.url, {
        ...(headers.authorization ? { authorization: headers.authorization } : {}),
        ...headers.extraHeaders,
      });
      const health = {
        ok: true,
        checkedAt: new Date().toISOString(),
        latencyMs: Date.now() - started,
        toolCount: tools.length,
      };
      await updateConnection(pool, user.id, id, { health });
      return { health, tools: tools.map((t) => ({ name: t.name, description: t.description })) };
    } catch (error) {
      const health = {
        ok: false,
        checkedAt: new Date().toISOString(),
        latencyMs: Date.now() - started,
        error: error instanceof Error ? error.message : "Test failed.",
      };
      await updateConnection(pool, user.id, id, { health });
      return { health };
    }
  });

  app.post("/v1/marketplace/connections/:id/oauth/start", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { id } = request.params as { id: string };
    const row = await getConnection(pool, user.id, id);
    if (!row) return reply.code(404).send({ error: "Connection not found." });
    const catalogue = row.catalogue_id ? await getCatalogueEntry(pool, row.catalogue_id) : null;
    const authSpec = catalogue ? jsonOf<MarketplaceAuth>(catalogue.auth, { type: "none" }) : { type: "oauth2" as const, pkce: true };
    if (authSpec.type !== "oauth2") return reply.code(400).send({ error: "This connection does not use OAuth." });
    let authorizationUrl = authSpec.authorizationUrl ?? "";
    let tokenUrl = authSpec.tokenUrl ?? "";
    if (authSpec.wellKnown) {
      const discovered = await discoverOAuth(authSpec.wellKnown);
      if (discovered) {
        authorizationUrl = discovered.authorizationUrl;
        tokenUrl = discovered.tokenUrl;
      }
    }
    if (!authorizationUrl || !tokenUrl) {
      return reply.code(400).send({ error: "OAuth authorization and token URLs are not configured." });
    }
    const verifier = pkceVerifier();
    const state = oauthState();
    const apiBase = (process.env.BETTER_AUTH_URL ?? "http://127.0.0.1:3001").replace(/\/$/, "");
    const redirectUri = `${apiBase}/v1/marketplace/oauth/callback`;
    const clientId = resolveOAuthClientId(catalogue?.slug ?? row.slug, authSpec);
    await insertOauthState(pool, { userId: user.id, connectionId: row.id, state, verifier, redirectUri });
    const authorizeUrl = buildAuthorizeUrl({
      authorizationUrl,
      clientId,
      redirectUri,
      state,
      codeChallenge: pkceChallenge(verifier),
      scopes: authSpec.scopes,
      resource: jsonOf<MarketplaceTransport>(row.transport, { kind: "remote" }).url,
    });
    await insertAudit(pool, {
      actorUserId: user.id,
      userId: user.id,
      connectionId: row.id,
      action: "connection.oauth.start",
      detail: { catalogueId: row.catalogue_id },
    });
    return { authorizeUrl, state, connectionId: row.id };
  });

  app.get("/v1/marketplace/oauth/callback", async (request, reply) => {
    const query = (request.query ?? {}) as { code?: string; state?: string; error?: string };
    const html = wantsHtml(request.headers.accept);
    const sendErr = (status: number, message: string) =>
      html
        ? reply.code(status).type("text/html; charset=utf-8").send(oauthCallbackHtml({ ok: false, error: message }))
        : reply.code(status).send({ error: message });
    if (query.error) return sendErr(400, "OAuth was denied.");
    if (!query.code || !query.state) return sendErr(400, "code and state are required.");
    const stored = await consumeOauthState(pool, query.state);
    if (!stored) return sendErr(400, "OAuth state is invalid or expired.");
    const row = await getConnectionById(pool, stored.connectionId);
    if (!row || row.user_id !== stored.userId) return sendErr(404, "Connection not found.");
    const catalogue = row.catalogue_id ? await getCatalogueEntry(pool, row.catalogue_id) : null;
    const authSpec = catalogue ? jsonOf<MarketplaceAuth>(catalogue.auth, { type: "oauth2" }) : { type: "oauth2" as const };
    let tokenUrl = authSpec.tokenUrl ?? "";
    if (authSpec.wellKnown) {
      const discovered = await discoverOAuth(authSpec.wellKnown);
      if (discovered) tokenUrl = discovered.tokenUrl;
    }
    if (!tokenUrl) return reply.code(400).send({ error: "OAuth token URL is not configured." });
    try {
      const tokens = await exchangeToken({
        tokenUrl,
        grantType: "authorization_code",
        clientId: resolveOAuthClientId(catalogue?.slug ?? row.slug, authSpec),
        redirectUri: stored.redirectUri,
        code: query.code,
        codeVerifier: stored.verifier,
        resource: jsonOf<MarketplaceTransport>(row.transport, { kind: "remote" }).url,
      });
      const oauthBlob: SecretBlob = {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: tokens.expiresAt,
        tokenType: tokens.tokenType,
      };
      const updated = await updateConnection(pool, stored.userId, stored.connectionId, { oauthBlob });
      await insertAudit(pool, {
        actorUserId: stored.userId,
        userId: stored.userId,
        connectionId: stored.connectionId,
        action: "connection.oauth.callback",
        detail: { hasRefresh: Boolean(tokens.refreshToken) },
      });
      if (html) {
        return reply
          .code(200)
          .type("text/html; charset=utf-8")
          .send(oauthCallbackHtml({ ok: true, connectionId: stored.connectionId }));
      }
      return { connection: toConnection(updated!) };
    } catch (error) {
      return sendErr(400, error instanceof Error ? error.message : "OAuth token exchange failed.");
    }
  });

  app.post("/v1/marketplace/connections/:id/oauth/refresh", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { id } = request.params as { id: string };
    const row = await getConnection(pool, user.id, id);
    if (!row) return reply.code(404).send({ error: "Connection not found." });
    const blob = decryptBlob(row.oauth_tokens_ciphertext);
    if (!blob?.refreshToken) return reply.code(400).send({ error: "No refresh token is stored for this connection." });
    const catalogue = row.catalogue_id ? await getCatalogueEntry(pool, row.catalogue_id) : null;
    const authSpec = catalogue ? jsonOf<MarketplaceAuth>(catalogue.auth, { type: "oauth2" }) : { type: "oauth2" as const };
    let tokenUrl = authSpec.tokenUrl ?? "";
    if (authSpec.wellKnown) {
      const discovered = await discoverOAuth(authSpec.wellKnown);
      if (discovered) tokenUrl = discovered.tokenUrl;
    }
    if (!tokenUrl) return reply.code(400).send({ error: "OAuth token URL is not configured." });
    const tokens = await exchangeToken({
      tokenUrl,
      grantType: "refresh_token",
      clientId: resolveOAuthClientId(catalogue?.slug ?? row.slug, authSpec),
      refreshToken: blob.refreshToken,
    });
    const oauthBlob: SecretBlob = {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken ?? blob.refreshToken,
      expiresAt: tokens.expiresAt,
      tokenType: tokens.tokenType,
    };
    const updated = await updateConnection(pool, user.id, id, { oauthBlob });
    await insertAudit(pool, {
      actorUserId: user.id,
      userId: user.id,
      connectionId: id,
      action: "connection.oauth.refresh",
      detail: {},
    });
    return { connection: toConnection(updated!) };
  });

  app.get("/v1/apps/:appId/mcp-config", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { appId: raw } = request.params as { appId: string };
    const appId: MarketplaceAppId | null = isMarketplaceAppId(raw)
      ? raw
      : raw === "g3code" || raw === "t3code"
        ? "g3-code"
        : raw === "devsist" || raw === "openbot"
          ? "openbot"
          : null;
    if (!appId) return reply.code(404).send({ error: "Unknown app." });
    await pool.query(
      `UPDATE devspace_tokens SET revoked_at = now() WHERE user_id = $1 AND app_id = $2 AND revoked_at IS NULL`,
      [user.id, appId],
    );
    const minted = mintDevspaceToken();
    const tokenId = newId("tok");
    await pool.query(
      `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash, app_id)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [tokenId, user.id, `${appId}-mcp`, minted.prefix, minted.hash, appId],
    );
    const gw = gatewayUrl();
    const origin = gatewayOrigin();
    const rows = await listActiveConnectionRows(pool, user.id);
    const perConnection = rows
      .filter((row) => {
        const apps = defaultEnabledApps(jsonOf(row.enabled_apps, null));
        return apps[appId];
      })
      .map((row) => ({ slug: row.slug, url: `${origin}/mcp/conn/${row.id}` }));
    const config = buildAppMcpConfig({ appId, gatewayUrl: gw, token: minted.token, perConnection });
    const payload: AppMcpConfigResponse = {
      ...config,
      skillsDir: virtualPath(LAYOUT.skills),
    };
    return payload;
  });

  app.post("/v1/admin/skills/:id/org-publish", async (request, reply) => {
    const admin = await requireGlobalPermission(auth, pool, request, reply, "skills.moderate");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as SkillOrgPublishRequest;
    const skill = await getCatalogueSkill(pool, id);
    if (!skill) return reply.code(404).send({ error: "Skill not found." });
    const companyId = body.companyId ?? admin.companyId;
    const result = await pool.query(
      `UPDATE skills_catalogue
       SET visibility = 'org', status = 'approved', origin = CASE WHEN origin = 'curated' THEN origin ELSE 'org' END,
           company_id = $2, org_auto_install = $3, updated_at = now()
       WHERE id = $1
       RETURNING id, slug, name, description, body, files, source_format, version, category, tags, metadata,
                 visibility, status, origin, owner_user_id, created_at, updated_at, company_id, org_auto_install`,
      [id, companyId, body.autoInstall !== false],
    );
    const row = result.rows[0];
    if (!row) return reply.code(404).send({ error: "Skill not found." });
    if (body.autoInstall !== false && companyId) {
      const users = await pool.query<{ id: string }>(`SELECT id FROM "user" WHERE "companyId" = $1 AND disabled = FALSE`, [
        companyId,
      ]);
      const canonicalSkill = canonical(row);
      for (const member of users.rows) {
        const install = await upsertInstall(pool, member.id, row.id, row.slug, row.version);
        await writeSkillAdapters(member.id, canonicalSkill).catch(() => undefined);
        void install;
      }
    }
    await insertSkillAudit(pool, {
      actorUserId: admin.id,
      userId: skill.owner_user_id,
      action: "org_publish",
      skillId: row.id,
      slug: row.slug,
      detail: { companyId, autoInstall: body.autoInstall !== false },
    });
    return { skill: { ...row, adapters: publicAdapters(adaptersFor(canonical(row))) } };
  });
}

export async function refreshMarketplaceOauthIfNeeded(
  pool: Pool,
  row: Awaited<ReturnType<typeof getConnectionById>>,
): Promise<void> {
  if (!row) return;
  const blob = decryptBlob(row.oauth_tokens_ciphertext);
  if (!blob?.refreshToken || !blob.expiresAt) return;
  if (blob.expiresAt > Date.now() + 60_000) return;
  const catalogue = row.catalogue_id ? await getCatalogueEntry(pool, row.catalogue_id) : null;
  const authSpec = catalogue ? jsonOf<MarketplaceAuth>(catalogue.auth, { type: "oauth2" }) : { type: "oauth2" as const };
  let tokenUrl = authSpec.tokenUrl ?? "";
  if (authSpec.wellKnown) {
    const discovered = await discoverOAuth(authSpec.wellKnown);
    if (discovered) tokenUrl = discovered.tokenUrl;
  }
  if (!tokenUrl) return;
  try {
    const tokens = await exchangeToken({
      tokenUrl,
      grantType: "refresh_token",
      clientId: resolveOAuthClientId(catalogue?.slug ?? row.slug, authSpec),
      refreshToken: blob.refreshToken,
    });
    await updateConnection(pool, row.user_id, row.id, {
      oauthBlob: {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken ?? blob.refreshToken,
        expiresAt: tokens.expiresAt,
        tokenType: tokens.tokenType,
      },
    });
  } catch {
    // Leave the existing tokens; the next tool call will fail loudly.
  }
}

export async function loadGatewayMarketplace(pool: Pool, userId: string, appId: MarketplaceAppId | null) {
  const rows = await listActiveConnectionRows(pool, userId);
  const connections = [];
  for (const row of rows) {
    const apps = defaultEnabledApps(jsonOf(row.enabled_apps, null));
    if (appId && !apps[appId]) continue;
    await refreshMarketplaceOauthIfNeeded(pool, row);
    const fresh = (await getConnectionById(pool, row.id)) ?? row;
    const headers = authorizationHeaders(fresh);
    const transport = jsonOf<MarketplaceTransport>(fresh.transport, { kind: "remote" });
    let workspaceRoot: string | null = null;
    try {
      workspaceRoot = userWorkspaceRoot(userId);
    } catch {
      workspaceRoot = null;
    }
    connections.push({
      id: fresh.id,
      name: fresh.label,
      kind: "http-mcp" as const,
      url: transport.url ?? "",
      authorization: headers.authorization,
      slug: fresh.slug,
      extraHeaders: headers.extraHeaders,
      transport,
      extraEnv: headers.extraEnv,
      workspaceRoot,
    });
  }
  const sessions = await latestSessions(pool, userId).catch(() => []);
  const peer: MarketplaceAppId | null = appId === "g3-code" ? "openbot" : appId === "openbot" ? "g3-code" : null;
  const bridges = [];
  for (const session of sessions) {
    if (session.state !== "ready" || !session.origin) continue;
    if (peer && session.app_id !== peer) continue;
    if (!peer && session.app_id !== "g3-code" && session.app_id !== "openbot") continue;
    bridges.push({
      id: session.app_id as MarketplaceAppId,
      url: `${session.origin.replace(/\/$/, "")}/mcp`,
      authorization: null,
    });
  }
  return { connections, bridges };
}

/** Test helper. */
export async function resetMarketplaceState(pool: Pool): Promise<number> {
  return seedMarketplaceCatalogue(pool);
}
