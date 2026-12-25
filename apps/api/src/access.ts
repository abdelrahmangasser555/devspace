import type { Pool } from "pg";
import { PERMISSIONS, type Permission, type PermissionGrant } from "./permissions.js";

export type EffectiveAccess = {
  isOwner: boolean;
  grants: PermissionGrant[];
};

export async function loadEffectiveAccess(pool: Pool, userId: string): Promise<EffectiveAccess> {
  const owner = await pool.query(`SELECT "isOwner" FROM "user" WHERE id = $1`, [userId]);
  const isOwner = Boolean(owner.rows[0]?.isOwner);
  if (isOwner) {
    return {
      isOwner: true,
      grants: PERMISSIONS.map((permission) => ({ permission, regionId: null })),
    };
  }
  const rows = await pool.query(
    `SELECT rp.permission, rp.region_id
     FROM user_roles ur
     JOIN role_permissions rp ON rp.role_id = ur.role_id
     WHERE ur.user_id = $1`,
    [userId],
  );
  const grants: PermissionGrant[] = [];
  const seen = new Set<string>();
  for (const row of rows.rows) {
    const key = `${row.permission}:${row.region_id ?? "*"}`;
    if (seen.has(key)) continue;
    seen.add(key);
    grants.push({ permission: row.permission, regionId: row.region_id });
  }
  return { isOwner: false, grants };
}

export function hasAnyAdminAccess(access: EffectiveAccess): boolean {
  return access.isOwner || access.grants.length > 0;
}

export function regionsFor(access: EffectiveAccess, permission: Permission): "all" | string[] {
  if (access.isOwner) return "all";
  const matched = access.grants.filter((grant) => grant.permission === permission);
  if (matched.some((grant) => grant.regionId === null)) return "all";
  return [...new Set(matched.map((grant) => grant.regionId).filter((id): id is string => Boolean(id)))];
}

export function can(access: EffectiveAccess, permission: Permission, regionId?: string | null): boolean {
  const scope = regionsFor(access, permission);
  if (scope === "all") return true;
  if (scope.length === 0) return false;
  if (regionId === undefined) return true;
  if (regionId === null) return false;
  return scope.includes(regionId);
}

export function holdsGrant(access: EffectiveAccess, permission: Permission, regionId: string | null): boolean {
  if (access.isOwner) return true;
  if (regionId === null) return regionsFor(access, permission) === "all";
  return can(access, permission, regionId);
}

export function hasAllRegionGrant(access: EffectiveAccess, permission: Permission): boolean {
  return regionsFor(access, permission) === "all";
}

export function canSeeUserRegion(access: EffectiveAccess, permission: Permission, userRegionId: string | null): boolean {
  const scope = regionsFor(access, permission);
  if (scope === "all") return true;
  if (!userRegionId) return false;
  return scope.includes(userRegionId);
}

export function visibleRegionFilter(
  access: EffectiveAccess,
  permission: Permission,
  column: string,
): { sql: string; params: unknown[] } {
  const scope = regionsFor(access, permission);
  if (scope === "all") return { sql: "TRUE", params: [] };
  if (scope.length === 0) return { sql: "FALSE", params: [] };
  return { sql: `${column} = ANY($SCOPE)`, params: [scope] };
}

export function grantsWithinScope(
  access: EffectiveAccess,
  grants: { permission: string; regionId: string | null }[],
): boolean {
  return grants.every((grant) => isGrantHeld(access, grant.permission, grant.regionId));
}

function isGrantHeld(access: EffectiveAccess, permission: string, regionId: string | null): boolean {
  return (PERMISSIONS as readonly string[]).includes(permission) && holdsGrant(access, permission as Permission, regionId);
}

export async function loadRoleGrants(
  pool: Pool,
  roleId: string,
): Promise<{ permission: string; regionId: string | null }[]> {
  const rows = await pool.query(`SELECT permission, region_id FROM role_permissions WHERE role_id = $1`, [roleId]);
  return rows.rows.map((row) => ({ permission: row.permission as string, regionId: (row.region_id as string | null) ?? null }));
}

export async function roleInScope(pool: Pool, access: EffectiveAccess, roleId: string): Promise<boolean> {
  if (access.isOwner) return true;
  const grants = await loadRoleGrants(pool, roleId);
  if (grants.length === 0) return false;
  return grantsWithinScope(access, grants);
}

export async function canManageUser(pool: Pool, access: EffectiveAccess, targetUserId: string): Promise<boolean> {
  if (access.isOwner) return true;
  const target = await pool.query(`SELECT "isOwner" FROM "user" WHERE id = $1`, [targetUserId]);
  if (!target.rowCount || target.rows[0].isOwner) return false;
  const targetAccess = await loadEffectiveAccess(pool, targetUserId);
  return grantsWithinScope(access, targetAccess.grants);
}
