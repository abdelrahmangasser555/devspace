import { newId } from "@devspace/db";
import type { ConnectionAuthKind, ConnectionKind, McpConnection } from "@devspace/contracts";
import { encryptSecret } from "../connections-crypto.js";
import { checkConnectionUrl } from "../connection-url.js";
import { requireUser } from "../session.js";
import type { AppContext } from "../context.js";

const KINDS = new Set<ConnectionKind>(["http-mcp", "google-drive"]);

function publicConnection(row: {
  id: string;
  name: string;
  kind: ConnectionKind;
  url: string;
  auth_kind: ConnectionAuthKind;
  created_at: Date | string;
}): McpConnection {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    url: row.url,
    authKind: row.auth_kind,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function registerConnectionsCrudRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/connections", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const result = await pool.query(
      `SELECT id, name, kind, url, auth_kind, created_at
       FROM mcp_connections
       WHERE user_id = $1 AND disconnected_at IS NULL
       ORDER BY created_at ASC`,
      [user.id],
    );
    return { connections: result.rows.map(publicConnection) };
  });

  app.post("/v1/connections", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const body = (request.body ?? {}) as {
      name?: string;
      kind?: string;
      url?: string;
      secret?: string;
    };
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const kind = body.kind as ConnectionKind;
    const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
    const checked = rawUrl ? await checkConnectionUrl(rawUrl) : null;
    const url = checked?.ok ? checked.url : null;
    const secret = typeof body.secret === "string" ? body.secret.trim() : "";
    if (!name) return reply.code(400).send({ error: "A connection name is required." });
    if (!KINDS.has(kind)) return reply.code(400).send({ error: "Connection kind must be http-mcp or google-drive." });
    if (!url) {
      return reply.code(400).send({ error: checked && !checked.ok ? checked.reason : "A valid http or https MCP URL is required." });
    }

    const authKind: ConnectionAuthKind = secret ? "bearer" : "none";
    const id = newId("mcp");
    try {
      await pool.query(
        `INSERT INTO mcp_connections
           (id, user_id, company_id, name, kind, url, auth_kind, secret_ciphertext, config_json)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, '{}'::jsonb)`,
        [id, user.id, user.companyId, name, kind, url, authKind, secret ? encryptSecret(secret) : null],
      );
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "23505") return reply.code(409).send({ error: "A connection with that name already exists." });
      throw error;
    }
    const created = await pool.query(
      `SELECT id, name, kind, url, auth_kind, created_at FROM mcp_connections WHERE id = $1`,
      [id],
    );
    return { connection: publicConnection(created.rows[0]) };
  });

  app.delete("/v1/connections/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const { id } = request.params as { id: string };
    const result = await pool.query(
      `UPDATE mcp_connections
       SET disconnected_at = now(), updated_at = now(), secret_ciphertext = NULL
       WHERE id = $1 AND user_id = $2 AND disconnected_at IS NULL
       RETURNING id`,
      [id, user.id],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "Connection not found." });
    return { ok: true };
  });
}
