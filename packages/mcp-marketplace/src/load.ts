import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { CatalogueEntry, CatalogueRegistry } from "./types.js";
import { AUTH_TYPES, CATALOGUE_STATUSES, TRANSPORT_KINDS } from "./types.js";


function bundledCatalogue(pkg: string, leaf: string): string | null {
  const starts = [path.dirname(fileURLToPath(import.meta.url)), process.cwd()];
  for (const start of starts) {
    let dir = start;
    for (let i = 0; i < 8; i++) {
      const candidate = path.join(dir, "packages", pkg, "catalogue", leaf);
      if (existsSync(candidate)) return candidate;
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

export function catalogueFile(): string {
  const beside = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "catalogue", "registry.json");
  if (existsSync(beside)) return beside;
  return bundledCatalogue("mcp-marketplace", "registry.json") ?? beside;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function parseEntry(raw: unknown, index: number): CatalogueEntry {
  if (!raw || typeof raw !== "object") throw new Error(`Catalogue entry ${index} is not an object.`);
  const row = raw as Record<string, unknown>;
  const id = asString(row.id);
  const slug = asString(row.slug);
  const name = asString(row.name);
  const publisher = asString(row.publisher);
  const description = asString(row.description);
  const status = asString(row.status);
  if (!id || !slug || !name || !publisher || !description) {
    throw new Error(`Catalogue entry ${index} is missing id, slug, name, publisher, or description.`);
  }
  if (!(CATALOGUE_STATUSES as readonly string[]).includes(status)) {
    throw new Error(`Catalogue entry ${id} has invalid status.`);
  }
  const transportRaw = row.transport && typeof row.transport === "object" ? (row.transport as Record<string, unknown>) : {};
  const kind = asString(transportRaw.kind);
  if (!(TRANSPORT_KINDS as readonly string[]).includes(kind)) {
    throw new Error(`Catalogue entry ${id} has invalid transport.`);
  }
  const authRaw = row.auth && typeof row.auth === "object" ? (row.auth as Record<string, unknown>) : {};
  const authType = asString(authRaw.type);
  if (!(AUTH_TYPES as readonly string[]).includes(authType)) {
    throw new Error(`Catalogue entry ${id} has invalid auth type.`);
  }
  const verification =
    row.verification && typeof row.verification === "object" ? (row.verification as CatalogueEntry["verification"]) : {};
  if (status === "verified" && !verification.docsUrl) {
    throw new Error(`Catalogue entry ${id} is verified but has no verification.docsUrl.`);
  }
  return {
    id,
    slug,
    name,
    publisher,
    icon: typeof row.icon === "string" ? row.icon : null,
    categories: Array.isArray(row.categories) ? row.categories.filter((item): item is string => typeof item === "string") : [],
    description,
    docsUrl: typeof row.docsUrl === "string" ? row.docsUrl : null,
    transport: {
      kind: kind as CatalogueEntry["transport"]["kind"],
      url: typeof transportRaw.url === "string" ? transportRaw.url : undefined,
      command: typeof transportRaw.command === "string" ? transportRaw.command : undefined,
      args: Array.isArray(transportRaw.args) ? transportRaw.args.filter((item): item is string => typeof item === "string") : undefined,
      packageKind:
        transportRaw.packageKind === "npm" || transportRaw.packageKind === "pypi" || transportRaw.packageKind === "docker"
          ? transportRaw.packageKind
          : undefined,
      package: typeof transportRaw.package === "string" ? transportRaw.package : undefined,
    },
    auth: {
      type: authType as CatalogueEntry["auth"]["type"],
      pkce: authRaw.pkce === true,
      scopes: Array.isArray(authRaw.scopes) ? authRaw.scopes.filter((item): item is string => typeof item === "string") : undefined,
      authorizationUrl: typeof authRaw.authorizationUrl === "string" ? authRaw.authorizationUrl : undefined,
      tokenUrl: typeof authRaw.tokenUrl === "string" ? authRaw.tokenUrl : undefined,
      wellKnown: typeof authRaw.wellKnown === "string" ? authRaw.wellKnown : undefined,
      clientId: typeof authRaw.clientId === "string" ? authRaw.clientId : undefined,
      header: typeof authRaw.header === "string" ? authRaw.header : undefined,
      prefix: typeof authRaw.prefix === "string" ? authRaw.prefix : undefined,
      fields: Array.isArray(authRaw.fields) ? (authRaw.fields as CatalogueEntry["auth"]["fields"]) : undefined,
    },
    configSchema:
      row.configSchema && typeof row.configSchema === "object" && !Array.isArray(row.configSchema)
        ? (row.configSchema as Record<string, unknown>)
        : {},
    status: status as CatalogueEntry["status"],
    verification,
    origin: "curated",
    enabled: row.enabled !== false,
    version: asString(row.version, "1.0.0"),
  };
}

export async function loadCatalogueFromDisk(file = catalogueFile()): Promise<CatalogueRegistry> {
  const raw = JSON.parse(await readFile(file, "utf8")) as { version?: number; updated?: string; entries?: unknown[] };
  const entries = (raw.entries ?? []).map((entry, index) => parseEntry(entry, index));
  const ids = new Set<string>();
  for (const entry of entries) {
    if (ids.has(entry.id)) throw new Error(`Duplicate catalogue id ${entry.id}.`);
    ids.add(entry.id);
  }
  return {
    version: typeof raw.version === "number" ? raw.version : 1,
    updated: asString(raw.updated),
    entries,
  };
}

export function findCatalogueEntry(registry: CatalogueRegistry, idOrSlug: string): CatalogueEntry | undefined {
  return registry.entries.find((entry) => entry.id === idOrSlug || entry.slug === idOrSlug);
}
