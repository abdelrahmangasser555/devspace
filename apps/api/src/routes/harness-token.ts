import { readBearerToken, verifyDevspaceToken } from "../token-check.js";
import type { AppContext } from "../context.js";

export function registerHarnessTokenRoutes({ app, pool }: AppContext) {
  app.post("/internal/harness/token", async (request, reply) => {
    const token = readBearerToken(request.headers.authorization);
    if (!token) return reply.code(401).send({ error: "A valid DevSpace token is required." });
    const identity = await verifyDevspaceToken(pool, token);
    if (!identity) return reply.code(401).send({ error: "This DevSpace token is invalid or revoked." });
    return identity;
  });
}
