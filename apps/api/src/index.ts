import Fastify from "fastify";
import cors from "@fastify/cors";
import { fromNodeHeaders } from "better-auth/node";
import { createPool, hashToken, mintDevspaceToken, newId } from "@devspace/db";
import { createAuth } from "./auth.js";
import { env } from "./env.js";
import { requireAdmin, requireUser } from "./session.js";

const pool = createPool(env.databaseUrl);
const auth = createAuth(pool);
const authWithSignUp = createAuth(pool, { allowSignUp: true });

const app = Fastify({ logger: true });

await app.register(cors, {
  origin: [env.adminOrigin, env.developerOrigin, "http://localhost:3002", "http://localhost:3003"],
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
});

app.route({
  method: ["GET", "POST"],
  url: "/api/auth/*",
  async handler(request, reply) {
    const url = new URL(request.url, env.authUrl);
    const headers = fromNodeHeaders(request.headers);
    const req = new Request(url.toString(), {
      method: request.method,
      headers,
      ...(request.body ? { body: JSON.stringify(request.body) } : {}),
    });
    const response = await auth.handler(req);
    reply.status(response.status);
    response.headers.forEach((value, key) => reply.header(key, value));
    return reply.send(response.body ? await response.text() : null);
  },
});

app.get("/health", async () => ({ ok: true, service: "api" }));

app.get("/v1/me", async (request, reply) => {
  const user = await requireUser(auth, pool, request, reply);
  if (!user) return;
  return { user };
});

app.get("/v1/tokens", async (request, reply) => {
  const user = await requireUser(auth, pool, request, reply);
  if (!user) return;
  const result = await pool.query(
    `SELECT id, name, token_prefix, created_at, last_used_at, revoked_at
     FROM devspace_tokens WHERE user_id = $1 ORDER BY created_at DESC`,
    [user.id],
  );
  return { tokens: result.rows };
});

app.post("/v1/tokens", async (request, reply) => {
  const user = await requireUser(auth, pool, request, reply);
  if (!user) return;
  const body = (request.body ?? {}) as { name?: string };
  const name = (body.name ?? "default").trim() || "default";
  const minted = mintDevspaceToken();
  const id = newId("tok");
  await pool.query(
    `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, user.id, name, minted.prefix, minted.hash],
  );
  return {
    token: {
      id,
      name,
      token_prefix: minted.prefix,
      secret: minted.token,
    },
  };
});

app.post("/v1/tokens/:id/revoke", async (request, reply) => {
  const user = await requireUser(auth, pool, request, reply);
  if (!user) return;
  const { id } = request.params as { id: string };
  const result = await pool.query(
    `UPDATE devspace_tokens SET revoked_at = now()
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
     RETURNING id`,
    [id, user.id],
  );
  if (!result.rowCount) return reply.code(404).send({ error: "Token not found." });
  return { ok: true };
});

app.get("/v1/usage-summary", async (request, reply) => {
  const user = await requireUser(auth, pool, request, reply);
  if (!user) return;
  const meters = await pool.query(
    `SELECT provider, meter_id, kind, label, limit_units, used_units, reserved_units, resets_at
     FROM allowances WHERE user_id = $1 ORDER BY provider, meter_id`,
    [user.id],
  );
  return {
    meters: meters.rows.map((row) => {
      const limit = Number(row.limit_units);
      const used = Number(row.used_units);
      const usedPercent = limit <= 0 ? 100 : Math.min(100, Math.round((used / limit) * 1000) / 10);
      return {
        provider: row.provider,
        meterId: row.meter_id,
        kind: row.kind,
        label: row.label,
        usedPercent,
        remainingPercent: Math.max(0, Math.round((100 - usedPercent) * 10) / 10),
        resetsAt: row.resets_at,
      };
    }),
  };
});

app.get("/v1/admin/users", async (request, reply) => {
  const admin = await requireAdmin(auth, pool, request, reply);
  if (!admin) return;
  const users = await pool.query(
    `SELECT id, email, name, role, disabled, "companyId", "regionId", "createdAt"
     FROM "user" ORDER BY "createdAt" DESC`,
  );
  const allowances = await pool.query(
    `SELECT user_id, provider, meter_id, kind, label, limit_units, used_units, resets_at
     FROM allowances ORDER BY provider, meter_id`,
  );
  const usage = await pool.query(
    `SELECT user_id, provider, COALESCE(SUM(units),0) AS units
     FROM usage_records GROUP BY user_id, provider`,
  );
  return { users: users.rows, allowances: allowances.rows, usage: usage.rows };
});

app.post("/v1/admin/users", async (request, reply) => {
  const admin = await requireAdmin(auth, pool, request, reply);
  if (!admin) return;
  const body = (request.body ?? {}) as {
    email?: string;
    password?: string;
    name?: string;
    role?: "developer" | "admin";
    companyId?: string | null;
  };
  if (!body.email || !body.password) {
    return reply.code(400).send({ error: "email and password are required." });
  }
  const created = await authWithSignUp.api.signUpEmail({
    body: {
      email: body.email,
      password: body.password,
      name: body.name?.trim() || body.email,
    },
  });
  if (!created?.user?.id) {
    return reply.code(400).send({ error: "Could not create user." });
  }
  const userId = created.user.id;
  await pool.query(
    `UPDATE "user" SET role = $2, "companyId" = $3, "regionId" = COALESCE("regionId", 'local') WHERE id = $1`,
    [userId, body.role === "admin" ? "admin" : "developer", body.companyId ?? null],
  );
  await pool.query(
    `INSERT INTO identity_links (id, user_id, provider, subject)
     VALUES ($1, $2, 'credential', $3)
     ON CONFLICT (provider, subject) DO NOTHING`,
    [newId("idn"), userId, userId],
  );
  return { user: { id: userId, email: body.email, role: body.role === "admin" ? "admin" : "developer" } };
});

app.post("/v1/admin/users/:id/disable", async (request, reply) => {
  const admin = await requireAdmin(auth, pool, request, reply);
  if (!admin) return;
  const { id } = request.params as { id: string };
  const body = (request.body ?? {}) as { disabled?: boolean };
  const disabled = body.disabled !== false;
  const result = await pool.query(`UPDATE "user" SET disabled = $2, "updatedAt" = now() WHERE id = $1 RETURNING id, disabled`, [
    id,
    disabled,
  ]);
  if (!result.rowCount) return reply.code(404).send({ error: "User not found." });
  if (disabled) {
    await pool.query(`UPDATE devspace_tokens SET revoked_at = COALESCE(revoked_at, now()) WHERE user_id = $1`, [id]);
    await pool.query(`DELETE FROM session WHERE "userId" = $1`, [id]);
  }
  return { user: result.rows[0] };
});

app.put("/v1/admin/users/:id/allowances", async (request, reply) => {
  const admin = await requireAdmin(auth, pool, request, reply);
  if (!admin) return;
  const { id } = request.params as { id: string };
  const body = (request.body ?? {}) as {
    provider?: string;
    meterId?: string;
    kind?: string;
    label?: string;
    limitUnits?: number;
    windowDurationMins?: number | null;
    resetsAt?: string | null;
  };
  if (!body.provider || !body.meterId || body.limitUnits === undefined) {
    return reply.code(400).send({ error: "provider, meterId and limitUnits are required." });
  }
  const user = await pool.query(`SELECT id, "companyId" FROM "user" WHERE id = $1`, [id]);
  if (!user.rowCount) return reply.code(404).send({ error: "User not found." });
  const allowanceId = newId("alw");
  await pool.query(
    `INSERT INTO allowances (
        id, user_id, company_id, provider, meter_id, kind, label, limit_units, window_duration_mins, resets_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (user_id, provider, meter_id) DO UPDATE SET
        kind = EXCLUDED.kind,
        label = EXCLUDED.label,
        limit_units = EXCLUDED.limit_units,
        window_duration_mins = EXCLUDED.window_duration_mins,
        resets_at = EXCLUDED.resets_at,
        company_id = EXCLUDED.company_id,
        updated_at = now()`,
    [
      allowanceId,
      id,
      user.rows[0].companyId,
      body.provider,
      body.meterId,
      body.kind ?? "monthly",
      body.label ?? body.meterId,
      body.limitUnits,
      body.windowDurationMins ?? null,
      body.resetsAt ?? null,
    ],
  );
  return { ok: true };
});

app.get("/v1/admin/users/:id", async (request, reply) => {
  const admin = await requireAdmin(auth, pool, request, reply);
  if (!admin) return;
  const { id } = request.params as { id: string };
  const user = await pool.query(
    `SELECT id, email, name, role, disabled, "companyId", "regionId", "createdAt"
     FROM "user" WHERE id = $1`,
    [id],
  );
  if (!user.rowCount) return reply.code(404).send({ error: "User not found." });
  const allowances = await pool.query(
    `SELECT provider, meter_id, kind, label, limit_units, used_units, reserved_units, resets_at
     FROM allowances WHERE user_id = $1 ORDER BY provider, meter_id`,
    [id],
  );
  const usage = await pool.query(
    `SELECT provider, COALESCE(SUM(units),0) AS units, COALESCE(SUM(input_tokens),0) AS input_tokens,
            COALESCE(SUM(output_tokens),0) AS output_tokens
     FROM usage_records WHERE user_id = $1 GROUP BY provider`,
    [id],
  );
  const tokens = await pool.query(
    `SELECT id, name, token_prefix, created_at, last_used_at, revoked_at
     FROM devspace_tokens WHERE user_id = $1 ORDER BY created_at DESC`,
    [id],
  );
  return { user: user.rows[0], allowances: allowances.rows, usage: usage.rows, tokens: tokens.rows };
});

app.get("/v1/admin/usage", async (request, reply) => {
  const admin = await requireAdmin(auth, pool, request, reply);
  if (!admin) return;
  const result = await pool.query(
    `SELECT u.email, r.user_id, r.provider, r.units, r.input_tokens, r.output_tokens, r.status, r.created_at
     FROM usage_records r JOIN "user" u ON u.id = r.user_id
     ORDER BY r.created_at DESC LIMIT 200`,
  );
  return { records: result.rows };
});

// Internal helper used by tests: confirm hashes, never plaintext.
app.get("/internal/token-hash-check", async (request, reply) => {
  if (process.env.NODE_ENV === "production") return reply.code(404).send();
  const token = (request.query as { token?: string }).token;
  if (!token) return reply.code(400).send({ error: "token required" });
  const hash = hashToken(token);
  const found = await pool.query(`SELECT id FROM devspace_tokens WHERE token_hash = $1`, [hash]);
  const plaintext = await pool.query(`SELECT id FROM devspace_tokens WHERE token_hash = $1`, [token]);
  return { hashedMatch: Boolean(found.rowCount), plaintextStored: Boolean(plaintext.rowCount) };
});

const port = env.port;
await app.listen({ port, host: "0.0.0.0" });
