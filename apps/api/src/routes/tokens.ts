import { mintDevspaceToken, newId } from "@devspace/db";
import { requireUser } from "../session.js";
import type { AppContext } from "../context.js";

export function registerTokenRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/tokens", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const result = await pool.query(
      `SELECT id, name, token_prefix, created_at, last_used_at, revoked_at
       FROM devspace_tokens WHERE user_id = $1 ORDER BY created_at DESC`,
      [user.id],
    );
    return { tokens: result.rows };
  });

  app.post("/v1/tokens", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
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
    return { token: { id, name, token_prefix: minted.prefix, secret: minted.token } };
  });

  app.post("/v1/tokens/:id/revoke", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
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
}
