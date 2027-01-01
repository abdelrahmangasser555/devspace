import type { Pool, PoolClient } from "pg";
import { newId } from "@devspace/db";

const SECRET_KEYS = new Set([
  "password",
  "secret",
  "token",
  "setupUrl",
  "setupToken",
  "recoveryCodes",
  "totpSecret",
  "accessToken",
  "refreshToken",
  "idToken",
  "authorization",
  "credential",
  "apiKey",
  "accessKeyId",
  "secretAccessKey",
  "sessionToken",
]);

export type AuditEntry = {
  actorUserId: string | null;
  action: string;
  targetUserId?: string | null;
  targetRoleId?: string | null;
  targetRegionId?: string | null;
  before?: unknown;
  after?: unknown;
};

export function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEYS.has(key) || /secret|password|token|recovery|credential/i.test(key)) {
        out[key] = "[redacted]";
      } else {
        out[key] = redactSecrets(nested);
      }
    }
    return out;
  }
  return value;
}

export async function recordAction(db: Pool | PoolClient, entry: AuditEntry): Promise<void> {
  await db.query(
    `INSERT INTO admin_actions (
        id, actor_user_id, action, target_user_id, target_role_id, target_region_id, before_json, after_json
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      newId("act"),
      entry.actorUserId,
      entry.action,
      entry.targetUserId ?? null,
      entry.targetRoleId ?? null,
      entry.targetRegionId ?? null,
      entry.before === undefined ? null : JSON.stringify(redactSecrets(entry.before)),
      entry.after === undefined ? null : JSON.stringify(redactSecrets(entry.after)),
    ],
  );
}
