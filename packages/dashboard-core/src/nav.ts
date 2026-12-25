import type { PermissionsResponse } from "@devspace/contracts";

export type NavItem = {
  id: string;
  label: string;
};

export function adminNav(permissions: PermissionsResponse): NavItem[] {
  const items: NavItem[] = [];
  const held = new Set(permissions.permissions.map((grant) => grant.permission));
  if (permissions.isOwner || held.has("users.view")) items.push({ id: "users", label: "Users" });
  if (permissions.isOwner || held.has("roles.view")) items.push({ id: "roles", label: "Roles" });
  if (permissions.isOwner || held.has("usage.view")) items.push({ id: "usage", label: "Usage" });
  if (permissions.isOwner || held.has("history.view")) items.push({ id: "history", label: "History" });
  if (permissions.isOwner || held.has("servers.view")) items.push({ id: "servers", label: "Servers" });
  return items;
}

export function devBoxNav(permissions: PermissionsResponse): NavItem[] {
  const items: NavItem[] = [];
  if (permissions.devboxEnabled) items.push({ id: "devbox", label: "Devbox" });
  if (permissions.admin) items.push({ id: "admin-note", label: "Admin access is on the admin app" });
  return items;
}
