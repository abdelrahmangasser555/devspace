import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { hashToken } from "@devspace/db";
import { LAUNCHER_LIMITS, type LauncherAppId, type LauncherHandoff } from "@devspace/contracts";
import { frameAncestors } from "./apps.js";
import { insertHandoff } from "./store.js";

export function mintHandoffTicket(): { ticket: string; hash: string } {
  const ticket = `dsh_${randomBytes(24).toString("base64url")}`;
  return { ticket, hash: hashToken(ticket) };
}

export async function issueHandoff(
  pool: Pool,
  input: { sessionId: string; userId: string; appId: LauncherAppId; origin: string; embedUrl?: string },
): Promise<LauncherHandoff> {
  const { ticket, hash } = mintHandoffTicket();
  const expiresAt = new Date(Date.now() + LAUNCHER_LIMITS.handoffTtlMs);
  await insertHandoff(pool, {
    sessionId: input.sessionId,
    userId: input.userId,
    appId: input.appId,
    tokenHash: hash,
    origin: input.origin,
    expiresAt,
  });
  const embedUrl = input.embedUrl ?? input.origin + "/";
  return {
    ticket,
    expiresAt: expiresAt.toISOString(),
    origin: input.origin,
    embedUrl,
    frameAncestors: frameAncestors(),
    header: { name: "Authorization", value: `Bearer ${ticket}` },
  };
}
