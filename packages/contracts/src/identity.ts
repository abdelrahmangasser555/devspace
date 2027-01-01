export const PLATFORM_VERSION = "0.1.0";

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

export type PermissionGrant = {
  permission: Permission;
  regionId: string | null;
};

export type MeUser = {
  id: string;
  email: string;
  name: string;
  disabled: boolean;
  companyId: string | null;
  regionId: string | null;
  isOwner: boolean;
  twoFactorEnforced: boolean;
  twoFactorEnabled: boolean;
  twoFactorSetupRequired: boolean;
  devboxEnabled: boolean;
};

export type MeResponse = { user: MeUser };

export type PermissionsResponse = {
  isOwner: boolean;
  admin: boolean;
  devboxEnabled: boolean;
  regionId: string | null;
  permissions: PermissionGrant[];
};

export type SignInSuccess = {
  ok: true;
  twoFactorSetupRequired?: boolean;
  user: { id: string };
};

export type SignInTwoFactor = {
  twoFactorRequired: true;
  challengeToken: string;
  methods: string[];
};

export type SignInResponse = SignInSuccess | SignInTwoFactor;

export type ApiErrorBody = {
  error: string;
  code?: string;
};

export function isTwoFactorChallenge(value: SignInResponse): value is SignInTwoFactor {
  return "twoFactorRequired" in value && value.twoFactorRequired === true;
}

export function permissionLabel(permission: string): string {
  return permission.replace(".", " · ");
}
