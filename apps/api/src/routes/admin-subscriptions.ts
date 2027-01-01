import { performance } from "node:perf_hooks";
import { mintDevspaceToken, newId } from "@devspace/db";
import { recordAction } from "../audit.js";
import { gatewaySecret } from "../connections-crypto.js";
import { refuseUnmanagedUser } from "../manage.js";
import { decryptProxyCredential, encryptProxyCredential } from "../proxy-crypto.js";
import { requireAdmin, requirePermission } from "../session.js";
import { loadAdminUser } from "../users.js";
import type { AppContext } from "../context.js";

export const PROXY_PROVIDERS = ["claude", "codex", "grok"] as const;
export type ProxyProvider = (typeof PROXY_PROVIDERS)[number];
const PROXY_PROVIDER_SET = new Set<string>(PROXY_PROVIDERS);

const AUTH_TYPES = new Set(["api_key", "oauth_token", "subscription_token"]);

type PooledAccountRow = {
  id: string;
  provider: string;
  region_id: string | null;
  label: string;
  status: string;
  auth_type: string;
  credential_last4: string;
  upstream_url: string | null;
  weight: number;
  max_concurrency: number;
  enabled: boolean;
  cooldown_until: string | null;
  last_error: string | null;
  last_status_code: number | null;
  last_used_at: string | null;
  last_tested_at: string | null;
  last_test_ok: boolean | null;
  requests_total: string | number;
  errors_total: string | number;
  rate_limits_total: string | number;
  units_total: string | number;
  created_at: string;
  updated_at: string;
};

function mapSubscription(row: PooledAccountRow) {
  const cooldownUntil = row.cooldown_until ?? null;
  const coolingDown = cooldownUntil ? new Date(cooldownUntil).getTime() > Date.now() : false;
  const health = !row.enabled
    ? "disabled"
    : coolingDown
      ? "cooldown"
      : row.last_test_ok === false
        ? "degraded"
        : "healthy";
  return {
    id: row.id,
    provider: row.provider,
    regionId: row.region_id,
    label: row.label,
    status: row.status,
    authType: row.auth_type,
    credentialLast4: row.credential_last4,
    upstreamUrl: row.upstream_url,
    weight: Number(row.weight),
    maxConcurrency: Number(row.max_concurrency),
    enabled: Boolean(row.enabled),
    health,
    cooldownUntil,
    lastError: row.last_error,
    lastStatusCode: row.last_status_code,
    lastUsedAt: row.last_used_at,
    lastTestedAt: row.last_tested_at,
    lastTestOk: row.last_test_ok,
    requestsTotal: Number(row.requests_total ?? 0),
    errorsTotal: Number(row.errors_total ?? 0),
    rateLimitsTotal: Number(row.rate_limits_total ?? 0),
    unitsTotal: Number(row.units_total ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateUpstreamUrl(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string") throw new Error("upstreamUrl must be a string.");
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("upstreamUrl must be a valid http(s) URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("upstreamUrl must use http or https.");
  }
  return trimmed.replace(/\/+$/, "");
}

function aiProxyBaseUrl(): string {
  const configured = process.env.DEVSPACE_AI_PROXY_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const port = process.env.AI_PROXY_PORT?.trim() || "8080";
  return `http://127.0.0.1:${port}`;
}

function providerTestTarget(provider: string, upstreamUrl: string | null): { url: string; method: string; body?: string } {
  const base =
    upstreamUrl ||
    process.env.CLIPROXY_URL?.trim()?.replace(/\/+$/, "") ||
    (provider === "claude"
      ? "https://api.anthropic.com"
      : provider === "codex"
        ? "https://api.openai.com"
        : "https://api.x.ai");
  if (provider === "claude") {
    return {
      url: `${base}/v1/messages`,
      method: "POST",
      body: JSON.stringify({ model: "claude-3-5-haiku-latest", max_tokens: 1, messages: [{ role: "user", content: "ping" }] }),
    };
  }
  return {
    url: `${base}/v1/models`,
    method: "GET",
  };
}

function providerAuthHeaders(provider: string, authType: string, credential: string): Record<string, string> {
  if (provider === "claude" && authType === "api_key") {
    return {
      "x-api-key": credential,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    };
  }
  return {
    authorization: `Bearer ${credential}`,
    "content-type": "application/json",
  };
}

const SELECT_COLUMNS = `
  id, provider, region_id, label, status, auth_type, credential_last4, upstream_url,
  weight, max_concurrency, enabled, cooldown_until, last_error, last_status_code,
  last_used_at, last_tested_at, last_test_ok, requests_total, errors_total,
  rate_limits_total, units_total, created_at, updated_at
`;

export function registerAdminSubscriptionRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/admin/proxy/subscriptions", async (request, reply) => {
    const admin = await requireAdmin(auth, pool, request, reply);
    if (!admin) return;

    const result = await pool.query<PooledAccountRow>(
      `SELECT ${SELECT_COLUMNS} FROM pooled_accounts ORDER BY provider ASC, created_at DESC`,
    );
    const subscriptions = result.rows.map(mapSubscription);
    const summary = PROXY_PROVIDERS.map((provider) => {
      const items = subscriptions.filter((s) => s.provider === provider);
      return {
        provider,
        total: items.length,
        enabled: items.filter((s) => s.enabled).length,
        healthy: items.filter((s) => s.health === "healthy").length,
        coolingDown: items.filter((s) => s.health === "cooldown").length,
        requestsTotal: items.reduce((sum, s) => sum + s.requestsTotal, 0),
        rateLimitsTotal: items.reduce((sum, s) => sum + s.rateLimitsTotal, 0),
        unitsTotal: items.reduce((sum, s) => sum + s.unitsTotal, 0),
      };
    });

    return { subscriptions, summary };
  });

  app.post("/v1/admin/proxy/subscriptions", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "quotas.manage");
    if (!admin) return;

    const body = (request.body ?? {}) as {
      provider?: string;
      label?: string;
      authType?: string;
      credential?: string;
      upstreamUrl?: string | null;
      weight?: number;
      maxConcurrency?: number;
      enabled?: boolean;
      regionId?: string | null;
    };

    const provider = String(body.provider ?? "").trim().toLowerCase();
    if (!PROXY_PROVIDER_SET.has(provider)) {
      return reply.code(400).send({ error: "provider must be one of: claude, codex, grok." });
    }
    const label = String(body.label ?? "").trim();
    if (!label || label.length > 120) {
      return reply.code(400).send({ error: "label is required (max 120 characters)." });
    }
    const authType = String(body.authType ?? "api_key").trim();
    if (!AUTH_TYPES.has(authType)) {
      return reply.code(400).send({ error: "authType must be api_key, oauth_token, or subscription_token." });
    }
    const credential = String(body.credential ?? "").trim();
    if (credential.length < 4) {
      return reply.code(400).send({ error: "credential is required (at least 4 characters)." });
    }
    const weight = body.weight === undefined ? 1 : Number(body.weight);
    if (!Number.isInteger(weight) || weight < 1 || weight > 100) {
      return reply.code(400).send({ error: "weight must be an integer between 1 and 100." });
    }
    const maxConcurrency = body.maxConcurrency === undefined ? 4 : Number(body.maxConcurrency);
    if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1 || maxConcurrency > 128) {
      return reply.code(400).send({ error: "maxConcurrency must be an integer between 1 and 128." });
    }

    let upstreamUrl: string | null = null;
    try {
      upstreamUrl = validateUpstreamUrl(body.upstreamUrl) ?? null;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : "Invalid upstreamUrl." });
    }

    const enabled = body.enabled !== false;
    const encrypted = encryptProxyCredential(credential);
    const id = newId("sub");

    const inserted = await pool.query<PooledAccountRow>(
      `INSERT INTO pooled_accounts (
         id, provider, region_id, label, status, auth_type,
         credential_ciphertext, credential_iv, credential_tag, credential_last4,
         upstream_url, weight, max_concurrency, enabled
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING ${SELECT_COLUMNS}`,
      [
        id,
        provider,
        body.regionId ?? null,
        label,
        enabled ? "active" : "disabled",
        authType,
        encrypted.ciphertext,
        encrypted.iv,
        encrypted.tag,
        encrypted.last4,
        upstreamUrl,
        weight,
        maxConcurrency,
        enabled,
      ],
    );

    await recordAction(pool, {
      actorUserId: admin.id,
      action: "proxy.subscription.create",
      after: { id, provider, label, authType, weight, maxConcurrency, enabled, last4: encrypted.last4 },
    });

    return reply.code(201).send({ subscription: mapSubscription(inserted.rows[0]!) });
  });

  app.patch("/v1/admin/proxy/subscriptions/:id", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "quotas.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };

    const existing = await pool.query<PooledAccountRow>(
      `SELECT ${SELECT_COLUMNS} FROM pooled_accounts WHERE id = $1`,
      [id],
    );
    if (!existing.rowCount) return reply.code(404).send({ error: "Subscription account not found." });
    const current = existing.rows[0]!;

    const body = (request.body ?? {}) as {
      label?: string;
      authType?: string;
      credential?: string;
      upstreamUrl?: string | null;
      weight?: number;
      maxConcurrency?: number;
      enabled?: boolean;
      clearCooldown?: boolean;
    };

    const sets: string[] = [];
    const params: unknown[] = [id];
    const push = (col: string, val: unknown) => {
      params.push(val);
      sets.push(`${col} = $${params.length}`);
    };

    if (body.label !== undefined) {
      const label = body.label.trim();
      if (!label || label.length > 120) return reply.code(400).send({ error: "Invalid label." });
      push("label", label);
    }
    if (body.authType !== undefined) {
      if (!AUTH_TYPES.has(body.authType)) return reply.code(400).send({ error: "Invalid authType." });
      push("auth_type", body.authType);
    }
    if (body.credential !== undefined && body.credential.trim().length > 0) {
      const cred = body.credential.trim();
      if (cred.length < 4) return reply.code(400).send({ error: "credential must be at least 4 characters." });
      const enc = encryptProxyCredential(cred);
      push("credential_ciphertext", enc.ciphertext);
      push("credential_iv", enc.iv);
      push("credential_tag", enc.tag);
      push("credential_last4", enc.last4);
    }
    if (body.upstreamUrl !== undefined) {
      try {
        push("upstream_url", validateUpstreamUrl(body.upstreamUrl) ?? null);
      } catch (err) {
        return reply.code(400).send({ error: err instanceof Error ? err.message : "Invalid upstreamUrl." });
      }
    }
    if (body.weight !== undefined) {
      const w = Number(body.weight);
      if (!Number.isInteger(w) || w < 1 || w > 100) return reply.code(400).send({ error: "Invalid weight (1-100)." });
      push("weight", w);
    }
    if (body.maxConcurrency !== undefined) {
      const mc = Number(body.maxConcurrency);
      if (!Number.isInteger(mc) || mc < 1 || mc > 128) return reply.code(400).send({ error: "Invalid maxConcurrency (1-128)." });
      push("max_concurrency", mc);
    }
    if (body.enabled !== undefined) {
      push("enabled", Boolean(body.enabled));
      push("status", body.enabled ? "active" : "disabled");
    }
    if (body.clearCooldown) {
      sets.push("cooldown_until = NULL");
      sets.push("last_error = NULL");
    }
    if (!sets.length) return reply.code(400).send({ error: "Nothing to update." });

    sets.push("updated_at = now()");
    const updated = await pool.query<PooledAccountRow>(
      `UPDATE pooled_accounts SET ${sets.join(", ")} WHERE id = $1 RETURNING ${SELECT_COLUMNS}`,
      params,
    );

    await recordAction(pool, {
      actorUserId: admin.id,
      action: "proxy.subscription.update",
      before: { id, label: current.label, enabled: current.enabled, weight: current.weight },
      after: { id, label: updated.rows[0]!.label, enabled: updated.rows[0]!.enabled, weight: updated.rows[0]!.weight },
    });

    return { subscription: mapSubscription(updated.rows[0]!) };
  });

  app.delete("/v1/admin/proxy/subscriptions/:id", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "quotas.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };

    const deleted = await pool.query<{ id: string; provider: string; label: string }>(
      `DELETE FROM pooled_accounts WHERE id = $1 RETURNING id, provider, label`,
      [id],
    );
    if (!deleted.rowCount) return reply.code(404).send({ error: "Subscription account not found." });

    await recordAction(pool, {
      actorUserId: admin.id,
      action: "proxy.subscription.delete",
      before: deleted.rows[0],
    });
    return { ok: true, id };
  });

  app.post("/v1/admin/proxy/subscriptions/:id/test", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "quotas.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };

    const found = await pool.query<
      PooledAccountRow & { credential_ciphertext: string | null; credential_iv: string | null; credential_tag: string | null }
    >(
      `SELECT ${SELECT_COLUMNS}, credential_ciphertext, credential_iv, credential_tag FROM pooled_accounts WHERE id = $1`,
      [id],
    );
    if (!found.rowCount) return reply.code(404).send({ error: "Subscription account not found." });
    const row = found.rows[0]!;
    if (!row.credential_ciphertext || !row.credential_iv || !row.credential_tag) {
      return reply.code(400).send({ error: "Account has no stored credential." });
    }

    const started = performance.now();
    let ok = false;
    let statusCode: number | null = null;
    let errorMessage: string | null = null;
    let via: "ai-proxy" | "direct" = "ai-proxy";

    // Prefer testing through ai-proxy so Go's decryption + upstream headers are exercised end to end.
    try {
      const proxyRes = await fetch(`${aiProxyBaseUrl()}/internal/test-account`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-internal-secret": gatewaySecret(),
        },
        body: JSON.stringify({ accountId: id }),
        signal: AbortSignal.timeout(6000),
      });
      const payload = (await proxyRes.json().catch(() => ({}))) as {
        ok?: boolean;
        statusCode?: number;
        error?: string;
      };
      ok = Boolean(payload.ok);
      statusCode = typeof payload.statusCode === "number" ? payload.statusCode : proxyRes.status;
      errorMessage = payload.error ?? (ok ? null : `Upstream returned HTTP ${statusCode}`);
    } catch {
      // Fallback when ai-proxy is not running in this environment: test directly with decrypted credential.
      via = "direct";
      try {
        const plain = decryptProxyCredential({
          ciphertext: row.credential_ciphertext,
          iv: row.credential_iv,
          tag: row.credential_tag,
        });
        const target = providerTestTarget(row.provider, row.upstream_url);
        const res = await fetch(target.url, {
          method: target.method,
          headers: providerAuthHeaders(row.provider, row.auth_type, plain),
          body: target.body,
          signal: AbortSignal.timeout(6000),
        });
        statusCode = res.status;
        ok = res.status >= 200 && res.status < 300;
        if (!ok) {
          const text = (await res.text().catch(() => "")).slice(0, 200);
          errorMessage = text ? `HTTP ${res.status}: ${text}` : `HTTP ${res.status}`;
        }
      } catch (err) {
        ok = false;
        errorMessage = err instanceof Error ? err.message : "Connection failed.";
      }
    }

    const latencyMs = Math.round((performance.now() - started) * 10) / 10;
    const updated = await pool.query<PooledAccountRow>(
      `UPDATE pooled_accounts
       SET last_tested_at = now(),
           last_test_ok = $2,
           last_status_code = $3,
           last_error = $4,
           updated_at = now()
       WHERE id = $1
       RETURNING ${SELECT_COLUMNS}`,
      [id, ok, statusCode, errorMessage],
    );

    await recordAction(pool, {
      actorUserId: admin.id,
      action: "proxy.subscription.test",
      after: { id, provider: row.provider, ok, statusCode, via, latencyMs },
    });

    return {
      ok,
      statusCode,
      latencyMs,
      via,
      error: errorMessage,
      subscription: mapSubscription(updated.rows[0]!),
    };
  });

  // ---------- Admin-managed per-user DevSpace API keys (dsp_...) ----------
  app.get("/v1/admin/users/:id/tokens", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.view");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "users.view", reply)) || !existing) return;

    const result = await pool.query(
      `SELECT id, name, token_prefix, created_at, last_used_at, revoked_at
       FROM devspace_tokens WHERE user_id = $1 ORDER BY created_at DESC`,
      [id],
    );
    return { tokens: result.rows };
  });

  app.post("/v1/admin/users/:id/tokens", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.edit");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "users.edit", reply)) || !existing) return;

    const body = (request.body ?? {}) as { name?: string };
    const name = String(body.name ?? "admin-issued").trim() || "admin-issued";
    if (name.length > 80) return reply.code(400).send({ error: "Token name must be at most 80 characters." });

    const minted = mintDevspaceToken();
    const tokenId = newId("tok");
    await pool.query(
      `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash)
       VALUES ($1, $2, $3, $4, $5)`,
      [tokenId, id, name, minted.prefix, minted.hash],
    );

    await recordAction(pool, {
      actorUserId: admin.id,
      action: "tokens.admin_create",
      targetUserId: id,
      targetRegionId: existing.regionId,
      after: { tokenId, name, prefix: minted.prefix },
    });

    return reply.code(201).send({
      token: {
        id: tokenId,
        name,
        token_prefix: minted.prefix,
        secret: minted.token,
        created_at: new Date().toISOString(),
        last_used_at: null,
        revoked_at: null,
      },
    });
  });

  app.post("/v1/admin/users/:id/tokens/:tokenId/revoke", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.edit");
    if (!admin) return;
    const { id, tokenId } = request.params as { id: string; tokenId: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "users.edit", reply)) || !existing) return;

    const result = await pool.query(
      `UPDATE devspace_tokens SET revoked_at = now()
       WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
       RETURNING id, name, token_prefix`,
      [tokenId, id],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "Token not found or already revoked." });

    await recordAction(pool, {
      actorUserId: admin.id,
      action: "tokens.admin_revoke",
      targetUserId: id,
      targetRegionId: existing.regionId,
      before: result.rows[0],
    });

    return { ok: true, id: tokenId };
  });
}
