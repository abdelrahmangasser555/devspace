export const MARKETPLACE_APP_IDS = ["g3-code", "openbot"] as const;
export type MarketplaceAppId = (typeof MARKETPLACE_APP_IDS)[number];

export const CATALOGUE_STATUSES = ["verified", "unverified", "deprecated"] as const;
export type CatalogueStatus = (typeof CATALOGUE_STATUSES)[number];

export const AUTH_TYPES = ["none", "oauth2", "api_key", "aws", "bearer"] as const;
export type MarketplaceAuthType = (typeof AUTH_TYPES)[number];

export const TRANSPORT_KINDS = ["remote", "stdio"] as const;
export type TransportKind = (typeof TRANSPORT_KINDS)[number];

export type AuthField = {
  name: string;
  secret: boolean;
  optional?: boolean;
  env?: string;
};

export type MarketplaceAuth = {
  type: MarketplaceAuthType;
  pkce?: boolean;
  scopes?: string[];
  authorizationUrl?: string;
  tokenUrl?: string;
  wellKnown?: string;
  clientId?: string;
  header?: string;
  prefix?: string;
  fields?: AuthField[];
};

export type MarketplaceTransport = {
  kind: TransportKind;
  url?: string;
  command?: string;
  args?: string[];
  packageKind?: "npm" | "pypi" | "docker";
  package?: string;
};

export type CatalogueVerification = {
  docsUrl?: string;
  checked?: string;
  note?: string;
};

export type CatalogueEntry = {
  id: string;
  slug: string;
  name: string;
  publisher: string;
  icon?: string | null;
  categories: string[];
  description: string;
  docsUrl?: string | null;
  transport: MarketplaceTransport;
  auth: MarketplaceAuth;
  configSchema: Record<string, unknown>;
  status: CatalogueStatus;
  verification: CatalogueVerification;
  origin?: "curated" | "admin";
  enabled?: boolean;
  version: string;
};

export type CatalogueRegistry = {
  version: number;
  updated: string;
  entries: CatalogueEntry[];
};

export type EnabledApps = {
  "g3-code": boolean;
  openbot: boolean;
};

export type SecretBlob = {
  apiKey?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  tokenType?: string;
  authorization?: string;
  aws?: {
    accessKeyId?: string;
    secretAccessKey?: string;
    region?: string;
    sessionToken?: string;
  };
  extra?: Record<string, string>;
};

export const STDIO_COMMAND_ALLOWLIST = ["npx", "uvx", "node", "python", "python3", "docker"] as const;
export type StdioCommand = (typeof STDIO_COMMAND_ALLOWLIST)[number];

export function isMarketplaceAppId(value: string): value is MarketplaceAppId {
  return (MARKETPLACE_APP_IDS as readonly string[]).includes(value);
}

export function isStdioCommand(value: string): value is StdioCommand {
  return (STDIO_COMMAND_ALLOWLIST as readonly string[]).includes(value);
}
