import type {
  CatalogueStatus,
  MarketplaceAuth,
  MarketplaceAuthType,
  MarketplaceConnection,
  MarketplaceEnabledApps,
  MarketplaceTransport,
  McpCatalogueEntry,
} from "@devspace/contracts";

export type CatalogueRow = {
  id: string;
  slug: string;
  name: string;
  publisher: string;
  icon: string | null;
  categories: string[] | null;
  description: string;
  docs_url: string | null;
  transport: MarketplaceTransport | string;
  auth: MarketplaceAuth | string;
  config_schema: Record<string, unknown> | string;
  status: string;
  verification: Record<string, unknown> | string;
  origin: string;
  enabled: boolean;
  version: string;
  created_at: Date | string;
  updated_at: Date | string;
};

export type ConnectionRow = {
  id: string;
  user_id: string;
  company_id: string | null;
  catalogue_id: string | null;
  label: string;
  slug: string;
  transport: MarketplaceTransport | string;
  auth_kind: string;
  secret_ciphertext: string | null;
  oauth_tokens_ciphertext: string | null;
  enabled: boolean;
  enabled_apps: MarketplaceEnabledApps | string;
  health: MarketplaceConnection["health"] | string | null;
  custom: boolean;
  allow_private_url: boolean;
  created_at: Date | string;
  updated_at: Date | string;
  disconnected_at: Date | string | null;
};

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function jsonOf<T>(value: T | string | null | undefined, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value;
}

export function toCatalogueEntry(row: CatalogueRow): McpCatalogueEntry {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    publisher: row.publisher,
    icon: row.icon,
    categories: row.categories ?? [],
    description: row.description,
    docsUrl: row.docs_url,
    transport: jsonOf(row.transport, { kind: "remote" as const }),
    auth: jsonOf(row.auth, { type: "none" as const }),
    configSchema: jsonOf(row.config_schema, {}),
    status: row.status as CatalogueStatus,
    verification: jsonOf(row.verification, {}),
    origin: row.origin === "admin" ? "admin" : "curated",
    enabled: row.enabled,
    version: row.version,
    updatedAt: iso(row.updated_at),
  };
}

export function defaultEnabledApps(partial?: Partial<MarketplaceEnabledApps> | null): MarketplaceEnabledApps {
  return {
    "g3-code": partial?.["g3-code"] !== false,
    openbot: partial?.openbot !== false,
  };
}

export function toConnection(row: ConnectionRow): MarketplaceConnection {
  return {
    id: row.id,
    catalogueId: row.catalogue_id,
    label: row.label,
    slug: row.slug,
    transport: jsonOf(row.transport, { kind: "remote" as const }),
    authKind: row.auth_kind as MarketplaceAuthType,
    enabled: row.enabled,
    enabledApps: defaultEnabledApps(jsonOf(row.enabled_apps, null)),
    custom: row.custom,
    health: jsonOf(row.health, null),
    oauthConnected: Boolean(row.oauth_tokens_ciphertext),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export function encodeCursor(updatedAt: string, id: string): string {
  return Buffer.from(JSON.stringify({ updatedAt, id }), "utf8").toString("base64url");
}

export function decodeCursor(cursor?: string): { updatedAt: string; id: string } | null {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { updatedAt?: string; id?: string };
    if (!parsed.updatedAt || !parsed.id) return null;
    return { updatedAt: parsed.updatedAt, id: parsed.id };
  } catch {
    return null;
  }
}
