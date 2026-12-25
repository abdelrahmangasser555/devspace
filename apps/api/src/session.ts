import type { FastifyReply, FastifyRequest } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import type { Pool } from "pg";
import type { Auth } from "./auth.js";

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: "developer" | "admin";
  disabled: boolean;
  companyId: string | null;
};

export async function loadSessionUser(
  auth: Auth,
  pool: Pool,
  request: FastifyRequest,
): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
  if (!session?.user?.id) return null;
  const result = await pool.query(
    `SELECT id, email, name, role, disabled, "companyId" FROM "user" WHERE id = $1`,
    [session.user.id],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    disabled: row.disabled,
    companyId: row.companyId,
  };
}

export async function requireUser(
  auth: Auth,
  pool: Pool,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<SessionUser | null> {
  const user = await loadSessionUser(auth, pool, request);
  if (!user) {
    reply.code(401).send({ error: "Sign in required." });
    return null;
  }
  if (user.disabled) {
    reply.code(403).send({ error: "This account is disabled." });
    return null;
  }
  return user;
}

export async function requireAdmin(
  auth: Auth,
  pool: Pool,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<SessionUser | null> {
  const user = await requireUser(auth, pool, request, reply);
  if (!user) return null;
  if (user.role !== "admin") {
    reply.code(403).send({ error: "Admin access required." });
    return null;
  }
  return user;
}
