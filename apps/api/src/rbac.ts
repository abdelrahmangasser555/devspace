import type { FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import type { Auth } from "./auth.js";
import { can } from "./access.js";
import type { Permission } from "./permissions.js";
import { requireAdmin, requireUser, type SessionUser } from "./session.js";
import type { EffectiveAccess } from "./access.js";

/**
 * Desktop RBAC vocabulary. The admin desktop speaks in capability names such as
 * `users:read`; each capability maps onto the stored dotted permissions that
 * the existing role tables already enforce, so there is one source of truth.
 */
export const CAPABILITIES = {
  "users:read": ["users.view"],
  "users:write": ["users.edit", "users.create", "users.disable", "devbox.manage", "quotas.manage"],
  "roles:write": ["roles.assign"],
  "servers:read": ["servers.view", "servers.health"],
  "servers:write": ["servers.add", "servers.remove"],
  "logs:read": ["servers.health"],
  "releases:write": ["releases.manage"],
  "policies:write": ["defaults.manage"],
  "analytics:read": ["usage.view"],
} as const satisfies Record<string, readonly Permission[]>;

export type Capability = keyof typeof CAPABILITIES;

export const ROLE_PRESETS = {
  owner: { id: "owner", name: "Owner", description: "Creator. Every permission in every region." },
  region_admin: { id: "role_region_admin", name: "Region Admin", description: "Full control inside assigned regions." },
  operator: { id: "role_operator", name: "Operator", description: "Server health, logs, and releases." },
  developer: { id: "role_developer", name: "Developer", description: "Dev-box user with no admin routes." },
} as const;

export type RolePreset = keyof typeof ROLE_PRESETS;

/** Permissions a region admin holds inside each assigned region. */
export const REGION_ADMIN_PERMISSIONS: Permission[] = [
  "users.view",
  "users.create",
  "users.edit",
  "users.disable",
  "users.2fa",
  "roles.view",
  "roles.assign",
  "devbox.view",
  "devbox.manage",
  "allowances.view",
  "allowances.manage",
  "usage.view",
  "servers.view",
  "servers.health",
  "quotas.view",
  "quotas.manage",
  "defaults.view",
];

export function holdsCapability(access: EffectiveAccess, capability: Capability, regionId?: string | null): boolean {
  if (access.isOwner) return true;
  return CAPABILITIES[capability].some((permission) => can(access, permission, regionId));
}

export type AdminActor = SessionUser & { access: EffectiveAccess };

/**
 * Require a desktop capability, optionally scoped to a region resolved from the
 * request. Unauthenticated → 401. Signed in without the capability (or outside
 * the region) → 403 with a structured error body.
 */
export async function requireCapability(
  auth: Auth,
  pool: Pool,
  request: FastifyRequest,
  reply: FastifyReply,
  capability: Capability,
  regionResolver?: (request: FastifyRequest) => Promise<string | null | undefined> | string | null | undefined,
): Promise<AdminActor | null> {
  const admin = await requireAdmin(auth, pool, request, reply);
  if (!admin) return null;
  const regionId = regionResolver ? await regionResolver(request) : undefined;
  if (!holdsCapability(admin.access, capability, regionId)) {
    reply.code(403).send({
      error: "You do not have permission to do that.",
      code: "forbidden",
      capability,
      regionId: regionId ?? null,
    });
    return null;
  }
  return admin;
}

export function forbidden(reply: FastifyReply, capability: Capability, regionId?: string | null) {
  return reply.code(403).send({
    error: "You do not have permission to do that.",
    code: "forbidden",
    capability,
    regionId: regionId ?? null,
  });
}

export { requireUser };
