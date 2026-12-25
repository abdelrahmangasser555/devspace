import { hashToken, newId } from "@devspace/db";
import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { can, regionsFor } from "./access.js";
import type { Permission } from "./permissions.js";
import type { AdminCaller } from "./servers-session.js";

export type ServerRow = {
  id: string;
  region_id: string;
  hostname: string;
  address: string;
  ssh_port: number;
  status: string;
  node_token_prefix: string;
  last_heartbeat_at: Date | null;
  last_heartbeat_ok: boolean | null;
  last_heartbeat_message: string | null;
  created_at: Date;
  removed_at: Date | null;
};

export function mintNodeToken(): { token: string; prefix: string; hash: string } {
  const token = `dsn_${randomBytes(24).toString("base64url")}`;
  return { token, prefix: token.slice(0, 12), hash: hashToken(token) };
}

export function publicServer(row: ServerRow) {
  return {
    id: row.id,
    regionId: row.region_id,
    hostname: row.hostname,
    address: row.address,
    sshPort: row.ssh_port,
    status: row.status,
    nodeTokenPrefix: row.node_token_prefix,
    lastHeartbeatAt: row.last_heartbeat_at,
    lastHeartbeatOk: row.last_heartbeat_ok,
    lastHeartbeatMessage: row.last_heartbeat_message,
    createdAt: row.created_at,
  };
}

export async function loadServer(pool: Pool, id: string): Promise<ServerRow | null> {
  const result = await pool.query(
    `SELECT id, region_id, hostname, address, ssh_port, status, node_token_prefix,
            last_heartbeat_at, last_heartbeat_ok, last_heartbeat_message, created_at, removed_at
     FROM servers WHERE id = $1`,
    [id],
  );
  return (result.rows[0] as ServerRow | undefined) ?? null;
}

export function serverVisible(admin: AdminCaller, permission: Permission, server: ServerRow | null): server is ServerRow {
  if (!server || server.removed_at) return false;
  return can(admin.access, permission, server.region_id);
}

export function regionScopeSql(
  admin: AdminCaller,
  permission: Permission,
  column: string,
  params: unknown[],
): string | null {
  const scope = regionsFor(admin.access, permission);
  if (scope === "all") return "TRUE";
  if (!scope.length) return null;
  params.push(scope);
  return `${column} = ANY($${params.length})`;
}

export async function authenticateNode(
  pool: Pool,
  serverId: string,
  token: string | null,
): Promise<ServerRow | null> {
  if (!token) return null;
  const result = await pool.query(
    `SELECT id, region_id, hostname, address, ssh_port, status, node_token_prefix,
            last_heartbeat_at, last_heartbeat_ok, last_heartbeat_message, created_at, removed_at
     FROM servers WHERE id = $1 AND node_token_hash = $2 AND removed_at IS NULL`,
    [serverId, hashToken(token)],
  );
  return (result.rows[0] as ServerRow | undefined) ?? null;
}

export function newServerId(): string {
  return newId("srv");
}
