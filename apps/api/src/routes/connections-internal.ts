import type { ConnectionKind, GatewayConnectionSecret } from "@devspace/contracts";
import { decryptSecret, gatewaySecret, readGatewaySecret, secretsEqual } from "../connections-crypto.js";
import { loadGatewayMarketplace } from "./marketplace.js";
import { readBearerToken, verifyDevspaceToken } from "../token-check.js";
import type { AppContext } from "../context.js";

function requireGatewaySecret(header: string | string[] | undefined): boolean {
  const provided = readGatewaySecret(header);
  if (!provided) return false;
  return secretsEqual(provided, gatewaySecret());
}

export function registerConnectionsInternalRoutes({ app, pool }: AppContext) {
  app.post("/internal/gateway/session", async (request, reply) => {
    if (!requireGatewaySecret(request.headers["x-devspace-gateway-secret"])) {
      return reply.code(401).send({ error: "Gateway authentication is required." });
    }
    const token = readBearerToken(request.headers.authorization);
    if (!token) return reply.code(401).send({ error: "A valid DevSpace token is required." });
    const identity = await verifyDevspaceToken(pool, token);
    if (!identity) return reply.code(401).send({ error: "This DevSpace token is invalid or revoked." });

    const result = await pool.query(
      `SELECT id, name, kind, url, auth_kind, secret_ciphertext
       FROM mcp_connections
       WHERE user_id = $1 AND disconnected_at IS NULL
       ORDER BY created_at ASC`,
      [identity.userId],
    );
    const connections: GatewayConnectionSecret[] = result.rows.map((row) => {
      let authorization: string | null = null;
      if (row.auth_kind === "bearer" && row.secret_ciphertext) {
        authorization = `Bearer ${decryptSecret(row.secret_ciphertext)}`;
      }
      return {
        id: row.id,
        name: row.name,
        kind: row.kind as ConnectionKind,
        url: row.url,
        authorization,
      };
    });
    const marketplace = await loadGatewayMarketplace(pool, identity.userId, identity.appId);
    for (const connection of marketplace.connections) {
      connections.push(connection);
    }
    return {
      userId: identity.userId,
      tokenId: identity.tokenId,
      appId: identity.appId,
      connections,
      bridges: marketplace.bridges,
    };
  });
}
