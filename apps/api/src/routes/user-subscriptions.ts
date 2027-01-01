import { performance } from "node:perf_hooks";
import type { Pool } from "pg";
import { newId } from "@devspace/db";
import { decryptProxyCredential, encryptProxyCredential } from "../proxy-crypto.js";
import { requireUser } from "../session.js";
import type { AppContext } from "../context.js";

export const USER_SUBSCRIPTION_PROVIDERS = ["claude", "codex", "grok", "openrouter"] as const;
export type UserSubscriptionProvider = (typeof USER_SUBSCRIPTION_PROVIDERS)[number];
const PROVIDER_SET = new Set<string>(USER_SUBSCRIPTION_PROVIDERS);
const AUTH_TYPES = new Set(["api_key", "oauth_token", "subscription_token"]);
const MODES = new Set(["pooled", "own"]);

type UserCredRow = {
  id: string;
  user_id: string;
  provider: string;
  mode: "pooled" | "own";
  auth_type: string;
  credential_ciphertext: string | null;
  credential_iv: string | null;
  credential_tag: string | null;
  credential_last4: string;
  base_url: string | null;
  last_tested_at: string | null;
  last_test_ok: boolean | null;
  last_status_code: number | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

function sanitizeUserSub(provider: string, row?: UserCredRow) {
  if (!row) {
    return {
      provider,
      mode: "pooled" as const,
      authType: "api_key",
      hasCredential: false,
      credentialLast4: "",
      baseUrl: null as string | null,
      lastTestedAt: null as string | null,
      lastTestOk: null as boolean | null,
      lastStatusCode: null as number | null,
      lastError: null as string | null,
      updatedAt: null as string | null,
    };
  }
  return {
    provider: row.provider,
    mode: row.mode,
    authType: row.auth_type,
    hasCredential: Boolean(row.credential_ciphertext),
    credentialLast4: row.credential_last4 || "",
    baseUrl: row.base_url,
    lastTestedAt: row.last_tested_at,
    lastTestOk: row.last_test_ok,
    lastStatusCode: row.last_status_code,
    lastError: row.last_error,
    updatedAt: row.updated_at,
  };
}

function validateBaseUrl(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string") throw new Error("baseUrl must be a string.");
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("baseUrl must be a valid http(s) URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("baseUrl must use http or https.");
  }
  return trimmed.replace(/\/+$/, "");
}

function defaultOfficialBaseUrl(provider: string): string {
  switch (provider) {
    case "claude":
      return "https://api.anthropic.com";
    case "codex":
      return "https://api.openai.com/v1";
    case "grok":
      return "https://api.x.ai/v1";
    case "openrouter":
      return "https://openrouter.ai/api/v1";
    default:
      return "https://api.openai.com/v1";
  }
}

function buildTestRequest(provider: string, baseUrl: string | null): { url: string; method: string; body?: string } {
  const base = (baseUrl || defaultOfficialBaseUrl(provider)).replace(/\/+$/, "");
  if (provider === "claude") {
    const path = base.endsWith("/v1") ? "/messages" : "/v1/messages";
    return {
      url: `${base}${path}`,
      method: "POST",
      body: JSON.stringify({ model: "claude-3-5-haiku-latest", max_tokens: 1, messages: [{ role: "user", content: "ping" }] }),
    };
  }
  const path = base.endsWith("/v1") ? "/models" : "/v1/models";
  return { url: `${base}${path}`, method: "GET" };
}

function buildAuthHeaders(provider: string, authType: string, credential: string | null): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (!credential) return headers;
  if (provider === "claude" && authType === "api_key") {
    headers["x-api-key"] = credential;
    headers["anthropic-version"] = "2023-06-01";
    return headers;
  }
  headers.authorization = `Bearer ${credential}`;
  return headers;
}

/**
 * Resolves per-provider env vars for launched apps (G3 Code / Devsist).
 * Providers in 'own' mode point directly to the user's own base URL & key
 * so usage bypasses DevSpace's proxy and does not count toward DevSpace quotas.
 */
export async function resolveUserProviderEnv(
  pool: Pool,
  userId: string,
  aiProxyUrl: string,
  devspaceToken?: string,
): Promise<Record<string, string>> {
  const proxyBase = aiProxyUrl.replace(/\/+$/, "");
  const rows = await pool
    .query<UserCredRow>(
      `SELECT id, user_id, provider, mode, auth_type, credential_ciphertext, credential_iv, credential_tag,
              credential_last4, base_url, last_tested_at, last_test_ok, last_status_code, last_error, created_at, updated_at
       FROM user_provider_credentials WHERE user_id = $1`,
      [userId],
    )
    .catch(() => ({ rows: [] as UserCredRow[] }));

  const byProvider = new Map<string, UserCredRow>(rows.rows.map((r) => [r.provider, r]));
  const env: Record<string, string> = {};

  const decryptRow = (row: UserCredRow | undefined): string => {
    if (!row?.credential_ciphertext || !row.credential_iv || !row.credential_tag) return "";
    try {
      return decryptProxyCredential({
        ciphertext: row.credential_ciphertext,
        iv: row.credential_iv,
        tag: row.credential_tag,
      });
    } catch {
      return "";
    }
  };

  // Claude
  const claude = byProvider.get("claude");
  if (claude?.mode === "own") {
    env.DEVSPACE_CLAUDE_MODE = "own";
    env.ANTHROPIC_BASE_URL = claude.base_url || "https://api.anthropic.com";
    const key = decryptRow(claude);
    if (key) env.ANTHROPIC_API_KEY = key;
  } else {
    env.DEVSPACE_CLAUDE_MODE = "pooled";
    env.ANTHROPIC_BASE_URL = `${proxyBase}/anthropic`;
    if (devspaceToken) env.ANTHROPIC_API_KEY = devspaceToken;
  }

  // Codex / OpenAI
  const codex = byProvider.get("codex");
  if (codex?.mode === "own") {
    env.DEVSPACE_CODEX_MODE = "own";
    env.OPENAI_BASE_URL = codex.base_url || "https://api.openai.com/v1";
    const key = decryptRow(codex);
    if (key) env.OPENAI_API_KEY = key;
  } else {
    env.DEVSPACE_CODEX_MODE = "pooled";
    env.OPENAI_BASE_URL = `${proxyBase}/codex/v1`;
    if (devspaceToken) env.OPENAI_API_KEY = devspaceToken;
  }

  // Grok / xAI
  const grok = byProvider.get("grok");
  if (grok?.mode === "own") {
    env.DEVSPACE_GROK_MODE = "own";
    env.XAI_BASE_URL = grok.base_url || "https://api.x.ai/v1";
    const key = decryptRow(grok);
    if (key) env.XAI_API_KEY = key;
  } else {
    env.DEVSPACE_GROK_MODE = "pooled";
    env.XAI_BASE_URL = `${proxyBase}/grok/v1`;
    if (devspaceToken) env.XAI_API_KEY = devspaceToken;
  }

  // OpenRouter (BYOK only while DevSpace OpenRouter proxy is flagged off)
  const openrouter = byProvider.get("openrouter");
  if (openrouter?.mode === "own") {
    env.DEVSPACE_OPENROUTER_MODE = "own";
    env.OPENROUTER_BASE_URL = openrouter.base_url || "https://openrouter.ai/api/v1";
    const key = decryptRow(openrouter);
    if (key) env.OPENROUTER_API_KEY = key;
  } else {
    env.DEVSPACE_OPENROUTER_MODE = "pooled";
  }

  return env;
}

export function registerUserSubscriptionRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/user/subscriptions", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const result = await pool.query<UserCredRow>(
      `SELECT id, user_id, provider, mode, auth_type, credential_ciphertext, credential_iv, credential_tag,
              credential_last4, base_url, last_tested_at, last_test_ok, last_status_code, last_error, created_at, updated_at
       FROM user_provider_credentials WHERE user_id = $1`,
      [user.id],
    );
    const byProvider = new Map(result.rows.map((r) => [r.provider, r]));
    return {
      subscriptions: USER_SUBSCRIPTION_PROVIDERS.map((p) => sanitizeUserSub(p, byProvider.get(p))),
    };
  });

  app.put("/v1/user/subscriptions/:provider", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const provider = String((request.params as { provider?: string }).provider ?? "").trim().toLowerCase();
    if (!PROVIDER_SET.has(provider)) {
      return reply.code(400).send({ error: "provider must be one of: claude, codex, grok, openrouter." });
    }
    const body = (request.body ?? {}) as {
      mode?: string;
      authType?: string;
      credential?: string;
      baseUrl?: string | null;
    };
    const mode = String(body.mode ?? "pooled").trim().toLowerCase();
    if (!MODES.has(mode)) return reply.code(400).send({ error: "mode must be pooled or own." });
    const authType = String(body.authType ?? "api_key").trim();
    if (!AUTH_TYPES.has(authType)) {
      return reply.code(400).send({ error: "authType must be api_key, oauth_token, or subscription_token." });
    }
    let baseUrl: string | null | undefined;
    try {
      baseUrl = validateBaseUrl(body.baseUrl);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : "Invalid baseUrl." });
    }

    const existing = await pool.query<UserCredRow>(
      `SELECT id, user_id, provider, mode, auth_type, credential_ciphertext, credential_iv, credential_tag,
              credential_last4, base_url, last_tested_at, last_test_ok, last_status_code, last_error, created_at, updated_at
       FROM user_provider_credentials WHERE user_id = $1 AND provider = $2`,
      [user.id, provider],
    );
    const cur = existing.rows[0];
    const incomingCred = typeof body.credential === "string" ? body.credential.trim() : "";
    if (incomingCred.length > 0 && incomingCred.length < 4) {
      return reply.code(400).send({ error: "credential must be at least 4 characters." });
    }

    let ct = cur?.credential_ciphertext ?? null;
    let iv = cur?.credential_iv ?? null;
    let tag = cur?.credential_tag ?? null;
    let last4 = cur?.credential_last4 ?? "";
    if (incomingCred.length >= 4) {
      const enc = encryptProxyCredential(incomingCred);
      ct = enc.ciphertext;
      iv = enc.iv;
      tag = enc.tag;
      last4 = enc.last4;
    }

    const nextBaseUrl = baseUrl === undefined ? (cur?.base_url ?? null) : baseUrl;
    if (mode === "own" && !ct && !nextBaseUrl) {
      return reply.code(400).send({ error: "Add a credential or custom base URL to use your own subscription." });
    }

    const saved = await pool.query<UserCredRow>(
      `INSERT INTO user_provider_credentials (
         id, user_id, provider, mode, auth_type,
         credential_ciphertext, credential_iv, credential_tag, credential_last4, base_url
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (user_id, provider) DO UPDATE SET
         mode = EXCLUDED.mode,
         auth_type = EXCLUDED.auth_type,
         credential_ciphertext = EXCLUDED.credential_ciphertext,
         credential_iv = EXCLUDED.credential_iv,
         credential_tag = EXCLUDED.credential_tag,
         credential_last4 = EXCLUDED.credential_last4,
         base_url = EXCLUDED.base_url,
         updated_at = now()
       RETURNING id, user_id, provider, mode, auth_type, credential_ciphertext, credential_iv, credential_tag,
                 credential_last4, base_url, last_tested_at, last_test_ok, last_status_code, last_error, created_at, updated_at`,
      [cur?.id ?? newId("upc"), user.id, provider, mode, authType, ct, iv, tag, last4, nextBaseUrl],
    );

    return { subscription: sanitizeUserSub(provider, saved.rows[0]) };
  });

  app.delete("/v1/user/subscriptions/:provider", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const provider = String((request.params as { provider?: string }).provider ?? "").trim().toLowerCase();
    if (!PROVIDER_SET.has(provider)) {
      return reply.code(400).send({ error: "provider must be one of: claude, codex, grok, openrouter." });
    }
    await pool.query(`DELETE FROM user_provider_credentials WHERE user_id = $1 AND provider = $2`, [user.id, provider]);
    return { ok: true, subscription: sanitizeUserSub(provider, undefined) };
  });

  app.post("/v1/user/subscriptions/:provider/test", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const provider = String((request.params as { provider?: string }).provider ?? "").trim().toLowerCase();
    if (!PROVIDER_SET.has(provider)) {
      return reply.code(400).send({ error: "provider must be one of: claude, codex, grok, openrouter." });
    }

    const found = await pool.query<UserCredRow>(
      `SELECT id, user_id, provider, mode, auth_type, credential_ciphertext, credential_iv, credential_tag,
              credential_last4, base_url, last_tested_at, last_test_ok, last_status_code, last_error, created_at, updated_at
       FROM user_provider_credentials WHERE user_id = $1 AND provider = $2`,
      [user.id, provider],
    );
    const row = found.rows[0];
    if (!row || (!row.credential_ciphertext && !row.base_url)) {
      return reply.code(400).send({ error: "Save a credential or custom base URL before testing." });
    }

    let plain: string | null = null;
    if (row.credential_ciphertext && row.credential_iv && row.credential_tag) {
      plain = decryptProxyCredential({
        ciphertext: row.credential_ciphertext,
        iv: row.credential_iv,
        tag: row.credential_tag,
      });
    }

    const target = buildTestRequest(provider, row.base_url);
    const started = performance.now();
    let ok = false;
    let statusCode: number | null = null;
    let errorMessage: string | null = null;

    try {
      const res = await fetch(target.url, {
        method: target.method,
        headers: buildAuthHeaders(provider, row.auth_type, plain),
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

    const latencyMs = Math.round((performance.now() - started) * 10) / 10;
    const updated = await pool.query<UserCredRow>(
      `UPDATE user_provider_credentials
       SET last_tested_at = now(), last_test_ok = $3, last_status_code = $4, last_error = $5, updated_at = now()
       WHERE user_id = $1 AND provider = $2
       RETURNING id, user_id, provider, mode, auth_type, credential_ciphertext, credential_iv, credential_tag,
                 credential_last4, base_url, last_tested_at, last_test_ok, last_status_code, last_error, created_at, updated_at`,
      [user.id, provider, ok, statusCode, errorMessage],
    );

    return {
      ok,
      statusCode,
      latencyMs,
      error: errorMessage,
      subscription: sanitizeUserSub(provider, updated.rows[0]),
    };
  });
}
