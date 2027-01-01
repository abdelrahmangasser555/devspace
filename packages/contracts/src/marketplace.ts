/** Shared MCP and skills marketplace. */

import type { GatewayBridge } from "./connections.js";

export const MARKETPLACE_APP_IDS = ["g3-code", "openbot"] as const;
export type MarketplaceAppId = (typeof MARKETPLACE_APP_IDS)[number];

export const CATALOGUE_STATUSES = ["verified", "unverified", "deprecated"] as const;
export type CatalogueStatus = (typeof CATALOGUE_STATUSES)[number];

export const MARKETPLACE_AUTH_TYPES = ["none", "oauth2", "api_key", "aws", "bearer"] as const;
export type MarketplaceAuthType = (typeof MARKETPLACE_AUTH_TYPES)[number];

export const MARKETPLACE_TRANSPORT_KINDS = ["remote", "stdio"] as const;
export type MarketplaceTransportKind = (typeof MARKETPLACE_TRANSPORT_KINDS)[number];

export type MarketplaceTransport = {
  kind: MarketplaceTransportKind;
  url?: string;
  command?: string;
  args?: string[];
  packageKind?: "npm" | "pypi" | "docker";
  package?: string;
};

export type MarketplaceAuthField = {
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
  fields?: MarketplaceAuthField[];
};

export type CatalogueVerification = {
  docsUrl?: string;
  checked?: string;
  note?: string;
};

export type McpCatalogueEntry = {
  id: string;
  slug: string;
  name: string;
  publisher: string;
  icon: string | null;
  categories: string[];
  description: string;
  docsUrl: string | null;
  transport: MarketplaceTransport;
  auth: MarketplaceAuth;
  configSchema: Record<string, unknown>;
  status: CatalogueStatus;
  verification: CatalogueVerification;
  origin: "curated" | "admin";
  enabled: boolean;
  version: string;
  updatedAt: string;
};

export type McpCatalogueListQuery = {
  q?: string;
  category?: string;
  status?: CatalogueStatus;
  cursor?: string;
  limit?: number;
};

export type McpCatalogueListResponse = {
  entries: McpCatalogueEntry[];
  nextCursor: string | null;
  total: number;
};

export type McpCatalogueDetailResponse = {
  entry: McpCatalogueEntry;
};

export type MarketplaceEnabledApps = {
  "g3-code": boolean;
  openbot: boolean;
};

export type MarketplaceConnectionHealth = {
  ok: boolean;
  checkedAt: string;
  latencyMs?: number;
  error?: string;
  toolCount?: number;
};

export type MarketplaceConnection = {
  id: string;
  catalogueId: string | null;
  label: string;
  slug: string;
  transport: MarketplaceTransport;
  authKind: MarketplaceAuthType;
  enabled: boolean;
  enabledApps: MarketplaceEnabledApps;
  custom: boolean;
  health: MarketplaceConnectionHealth | null;
  oauthConnected: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ListMarketplaceConnectionsResponse = {
  connections: MarketplaceConnection[];
};

export type CreateMarketplaceConnectionRequest = {
  catalogueId?: string;
  label: string;
  slug?: string;
  url?: string;
  command?: string;
  args?: string[];
  secret?: string;
  apiKey?: string;
  aws?: {
    accessKeyId?: string;
    secretAccessKey?: string;
    region?: string;
    sessionToken?: string;
  };
  extra?: Record<string, string>;
  enabledApps?: Partial<MarketplaceEnabledApps>;
  idempotencyKey?: string;
};

export type CreateMarketplaceConnectionResponse = {
  connection: MarketplaceConnection;
};

export type PatchMarketplaceConnectionRequest = {
  label?: string;
  enabled?: boolean;
  enabledApps?: Partial<MarketplaceEnabledApps>;
  secret?: string;
  apiKey?: string;
  aws?: CreateMarketplaceConnectionRequest["aws"];
  extra?: Record<string, string>;
  idempotencyKey?: string;
};

export type EnableMarketplaceAppsRequest = {
  enabledApps: Partial<MarketplaceEnabledApps>;
  idempotencyKey?: string;
};

export type TestMarketplaceConnectionResponse = {
  health: MarketplaceConnectionHealth;
};

export type MarketplaceOAuthStartResponse = {
  authorizeUrl: string;
  state: string;
  connectionId: string;
};

export type MarketplaceOAuthCallbackResponse = {
  connection: MarketplaceConnection;
};

export type AdminCatalogueUpsertRequest = {
  slug: string;
  name: string;
  publisher: string;
  icon?: string;
  categories?: string[];
  description: string;
  docsUrl?: string;
  transport: MarketplaceTransport;
  auth: MarketplaceAuth;
  configSchema?: Record<string, unknown>;
  status?: CatalogueStatus;
  verification?: CatalogueVerification;
  enabled?: boolean;
  version?: string;
};

export type ClaudeMcpConfig = {
  mcpServers: Record<string, { type: "http"; url: string; headers: { Authorization: string } }>;
};

export type CodexMcpConfig = {
  toml: string;
  url: string;
  bearerTokenEnvVar: string;
};

export type OpenBotMcpConfig = {
  servers: Array<{
    name: string;
    transport: "streamable-http";
    url: string;
    headers: { Authorization: string };
  }>;
};

export type AppMcpConfigResponse = {
  appId: MarketplaceAppId;
  gatewayUrl: string;
  token: string;
  tokenEnv: string;
  claudeCode?: ClaudeMcpConfig;
  cursor?: { mcpServers: Record<string, { url: string; headers: { Authorization: string } }> };
  codex?: CodexMcpConfig;
  openbot?: OpenBotMcpConfig;
  skillsDir: string;
};

export type SkillOrgPublishRequest = {
  companyId?: string;
  autoInstall?: boolean;
};

export type GatewayMarketplaceConnection = {
  id: string;
  name: string;
  slug: string;
  kind: "http-mcp" | "google-drive" | "marketplace";
  url: string;
  authorization: string | null;
  extraHeaders?: Record<string, string>;
  transport: MarketplaceTransport;
  aws?: {
    accessKeyId?: string;
    secretAccessKey?: string;
    region?: string;
    sessionToken?: string;
  };
  extraEnv?: Record<string, string>;
  workspaceRoot?: string | null;
};

export type GatewaySessionResponseV2 = {
  userId: string;
  tokenId: string;
  appId: MarketplaceAppId | null;
  connections: GatewayMarketplaceConnection[];
  bridges: GatewayBridge[];
};
