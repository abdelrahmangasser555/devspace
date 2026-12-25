import type { Permission, PermissionsResponse } from "@devspace/contracts";

export type AdminSection = {
  id: string;
  label: string;
};

export function holdsPermission(
  permissions: PermissionsResponse,
  permission: Permission | string,
  regionId?: string | null,
): boolean {
  if (permissions.isOwner) return true;
  return permissions.permissions.some((grant) => {
    if (grant.permission !== permission) return false;
    if (grant.regionId === null) return true;
    if (regionId === undefined) return true;
    if (regionId === null) return false;
    return grant.regionId === regionId;
  });
}

export function holdsAllRegions(permissions: PermissionsResponse, permission: Permission | string): boolean {
  if (permissions.isOwner) return true;
  return permissions.permissions.some((grant) => grant.permission === permission && grant.regionId === null);
}

export function visibleAdminSections(permissions: PermissionsResponse): AdminSection[] {
  const items: AdminSection[] = [];
  if (holdsPermission(permissions, "users.view")) items.push({ id: "users", label: "Users" });
  if (holdsPermission(permissions, "devbox.view")) items.push({ id: "devbox", label: "Devbox access" });
  if (holdsPermission(permissions, "features.view")) items.push({ id: "features", label: "Features" });
  if (holdsPermission(permissions, "releases.view")) items.push({ id: "releases", label: "Releases" });
  if (holdsPermission(permissions, "defaults.view")) items.push({ id: "defaults", label: "Defaults" });
  if (holdsPermission(permissions, "roles.view")) items.push({ id: "roles", label: "Roles" });
  return items;
}
