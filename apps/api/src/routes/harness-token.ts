import { readBearerToken, verifyDevspaceToken } from "../token-check.js";
import type { AppContext } from "../context.js";

export function registerHarnessTokenRoutes({ app, pool }: AppContext) {
  app.post("/internal/harness/token", async (request, reply) => {
    const token = readBearerToken(request.headers.authorization);
    if (!token) return reply.code(401).send({ error: "A valid DevSpace token is required." });
    const body = request.body;
    let requireDevbox = true;
    if (body !== undefined && body !== null) {
      if (typeof body !== "object" || Array.isArray(body)) {
        return reply.code(400).send({ error: "The token check body must be a JSON object." });
      }
      const flag = (body as { requireDevbox?: unknown }).requireDevbox;
      if (flag !== undefined) {
        if (typeof flag !== "boolean") {
          return reply.code(400).send({ error: "requireDevbox must be a boolean." });
        }
        requireDevbox = flag;
      }
    }
    const identity = await verifyDevspaceToken(pool, token, { requireDevbox });
    if (!identity) return reply.code(401).send({ error: "This DevSpace token is invalid or revoked." });
    return identity;
  });
}
