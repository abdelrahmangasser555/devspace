import type { MeUser, PermissionsResponse } from "@devspace/contracts";

export type { MeUser, PermissionsResponse };

export type SessionStatus = "loading" | "signed-out" | "two-factor" | "setup-2fa" | "signed-in";

export type TokenRecord = {
  id: string;
  name: string;
  token_prefix: string;
  created_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
};

export type IssuedToken = {
  id: string;
  name: string;
  token_prefix: string;
  secret: string;
};

export type MeterView = {
  meterId: string;
  kind: string;
  label: string;
  usedPercent: number;
  remainingPercent: number;
  resetsAt: string | null;
};

export type ProviderSubscription = {
  provider: string;
  label: string;
  locked: boolean;
  defaultSubscription: boolean;
  remainingPercent: number;
  meters: MeterView[];
};

export type CoreSnapshot = {
  status: SessionStatus;
  apiBaseUrl: string;
  proxyBaseUrl: string;
  user: MeUser | null;
  permissions: PermissionsResponse | null;
  setupSecret: string | null;
  setupOtpauthUrl: string | null;
  recoveryCodes: string[] | null;
  tokens: TokenRecord[];
  subscriptions: ProviderSubscription[];
  issuedToken: IssuedToken | null;
  error: string | null;
};
