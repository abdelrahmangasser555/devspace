export const PERMISSIONS = [
  "users.view",
  "users.create",
  "users.edit",
  "users.disable",
  "users.2fa",
  "users.setup_links",
  "roles.view",
  "roles.manage",
  "roles.assign",
  "devbox.view",
  "devbox.manage",
  "allowances.view",
  "allowances.manage",
  "usage.view",
  "history.view",
  "servers.view",
  "servers.add",
  "servers.remove",
  "servers.health",
  "features.view",
  "features.manage",
  "releases.view",
  "releases.manage",
  "defaults.view",
  "defaults.manage",
  "quotas.view",
  "quotas.manage",
  "skills.moderate",
  "marketplace.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_SET = new Set<string>(PERMISSIONS);

export type PermissionGrant = {
  permission: Permission;
  regionId: string | null;
};

export function isPermission(value: string): value is Permission {
  return PERMISSION_SET.has(value);
}

export const ADMINISTRATOR_ROLE_ID = "role_administrator";
