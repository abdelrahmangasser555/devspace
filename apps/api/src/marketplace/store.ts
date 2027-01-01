import { newId } from "@devspace/db";
import type { Pool, PoolClient } from "pg";
import type {
  CatalogueStatus,
  McpCatalogueListQuery,
  MarketplaceConnection,
  MarketplaceEnabledApps,
  MarketplaceTransport,
  McpCatalogueEntry,
} from "@devspace/contracts";
import type { CatalogueEntry, SecretBlob } from "@devspace/mcp-marketplace";
import { envelopeDecrypt, envelopeEncrypt, slugFromLabel } from "@devspace/mcp-marketplace";
import { redactSecrets } from "../audit.js";
import {
  decodeCursor,
  encodeCursor,
  toCatalogueEntry,
  toConnection,
  defaultEnabledApps,
  type CatalogueRow,
  type ConnectionRow,
} from "./map.js";

type Db = Pool | PoolClient;

const CATALOGUE_COLS = `id, slug, name, publisher, icon, categories, description, docs_url, transport, auth,
  config_schema, status, verification, origin, enabled, version, created_at, updated_at`;
const CONN_COLS = `id, user_id, company_id, catalogue_id, label, slug, transport, auth_kind, secret_ciphertext,
  oauth_tokens_ciphertext, enabled, enabled_apps, health, custom, allow_private_url, created_at, updated_at, disconnected_at`;

export function encryptBlob(blob: SecretBlob): string {
  return envelopeEncrypt(JSON.stringify(blob));
}

export function decryptBlob(payload: string | null): SecretBlob | null {
  if (!payload) return null;
  try {
    const parsed = JSON.parse(envelopeDecrypt(payload)) as SecretBlob;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    const plain = envelopeDecrypt(payload);
    return { apiKey: plain, accessToken: plain };
  }
}

export async function upsertCuratedCatalogue(pool: Db, entry: CatalogueEntry): Promise<void> {
  const id = entry.id.startsWith("mcp_") ? entry.id : `mcp_${entry.id}`;
  await pool.query(
    `INSERT INTO mcp_catalogue_entries (
       id, slug, name, publisher, icon, categories, description, docs_url, transport, auth,
       config_schema, status, verification, origin, enabled, version
     ) VALUES (
       $1,$2,$3,$4,$5,$6::text[],$7,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12,$13::jsonb,'curated',$14,$15
     )
     ON CONFLICT (slug) DO UPDATE SET
       name = EXCLUDED.name,
       publisher = EXCLUDED.publisher,
       icon = EXCLUDED.icon,
       categories = EXCLUDED.categories,
       description = EXCLUDED.description,
       docs_url = EXCLUDED.docs_url,
       transport = EXCLUDED.transport,
       auth = EXCLUDED.auth,
       config_schema = EXCLUDED.config_schema,
       status = EXCLUDED.status,
       verification = EXCLUDED.verification,
       enabled = EXCLUDED.enabled,
       version = EXCLUDED.version,
       updated_at = now()
     WHERE mcp_catalogue_entries.origin = 'curated'`,
    [
      id,
      entry.slug,
      entry.name,
      entry.publisher,
      entry.icon ?? null,
      entry.categories,
      entry.description,
      entry.docsUrl ?? null,
      JSON.stringify(entry.transport),
      JSON.stringify(entry.auth),
      JSON.stringify(entry.configSchema ?? {}),
      entry.status,
      JSON.stringify(entry.verification ?? {}),
      entry.enabled !== false,
      entry.version,
    ],
  );
}

export async function getCatalogueEntry(pool: Db, idOrSlug: string): Promise<CatalogueRow | null> {
  const result = await pool.query<CatalogueRow>(
    `SELECT ${CATALOGUE_COLS} FROM mcp_catalogue_entries WHERE id = $1 OR slug = $1 LIMIT 1`,
    [idOrSlug],
  );
  return result.rows[0] ?? null;
}

export async function listCatalogue(
  pool: Db,
  query: McpCatalogueListQuery,
): Promise<{ entries: McpCatalogueEntry[]; nextCursor: string | null; total: number }> {
  const pageSize = Math.min(Math.max(query.limit ?? 50, 1), 100);
  const params: unknown[] = [];
  const where: string[] = ["enabled = true"];
  const add = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (query.status) where.push(`status = ${add(query.status)}`);
  if (query.category) where.push(`${add(query.category)} = ANY (categories)`);
  if (query.q?.trim()) where.push(`search_tsv @@ websearch_to_tsquery('english', ${add(query.q.trim())})`);
  const cursor = decodeCursor(query.cursor);
  if (cursor) {
    where.push(`(name, id) > (${add(cursor.updatedAt)}, ${add(cursor.id)})`);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const limit = add(pageSize + 1);
  const countParams = cursor ? params.slice(0, params.length - 3) : params.slice(0, params.length - 1);
  const countWhere = cursor ? where.slice(0, -1) : where;
  const countSql = countWhere.length ? `WHERE ${countWhere.join(" AND ")}` : "";
  const [page, count] = await Promise.all([
    pool.query<CatalogueRow>(
      `SELECT ${CATALOGUE_COLS} FROM mcp_catalogue_entries ${whereSql} ORDER BY name ASC, id ASC LIMIT ${limit}`,
      params,
    ),
    pool.query<{ total: number }>(`SELECT count(*)::int AS total FROM mcp_catalogue_entries ${countSql}`, countParams),
  ]);
  const rows = page.rows;
  const hasMore = rows.length > pageSize;
  const slice = hasMore ? rows.slice(0, pageSize) : rows;
  const last = slice[slice.length - 1];
  return {
    entries: slice.map(toCatalogueEntry),
    nextCursor: hasMore && last ? encodeCursor(last.name, last.id) : null,
    total: count.rows[0]?.total ?? slice.length,
  };
}

export async function adminUpsertCatalogue(
  pool: Db,
  entry: {
    slug: string;
    name: string;
    publisher: string;
    icon?: string | null;
    categories: string[];
    description: string;
    docsUrl?: string | null;
    transport: MarketplaceTransport;
    auth: unknown;
    configSchema?: Record<string, unknown>;
    status?: CatalogueStatus;
    verification?: unknown;
    enabled?: boolean;
    version?: string;
  },
): Promise<CatalogueRow> {
  const id = newId("mcp");
  const result = await pool.query<CatalogueRow>(
    `INSERT INTO mcp_catalogue_entries (
       id, slug, name, publisher, icon, categories, description, docs_url, transport, auth,
       config_schema, status, verification, origin, enabled, version
     ) VALUES (
       $1,$2,$3,$4,$5,$6::text[],$7,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12,$13::jsonb,'admin',$14,$15
     )
     ON CONFLICT (slug) DO UPDATE SET
       name = EXCLUDED.name,
       publisher = EXCLUDED.publisher,
       icon = EXCLUDED.icon,
       categories = EXCLUDED.categories,
       description = EXCLUDED.description,
       docs_url = EXCLUDED.docs_url,
       transport = EXCLUDED.transport,
       auth = EXCLUDED.auth,
       config_schema = EXCLUDED.config_schema,
       status = EXCLUDED.status,
       verification = EXCLUDED.verification,
       enabled = EXCLUDED.enabled,
       version = EXCLUDED.version,
       updated_at = now()
     WHERE mcp_catalogue_entries.origin = 'admin'
     RETURNING ${CATALOGUE_COLS}`,
    [
      id,
      entry.slug,
      entry.name,
      entry.publisher,
      entry.icon ?? null,
      entry.categories,
      entry.description,
      entry.docsUrl ?? null,
      JSON.stringify(entry.transport),
      JSON.stringify(entry.auth),
      JSON.stringify(entry.configSchema ?? {}),
      entry.status ?? "unverified",
      JSON.stringify(entry.verification ?? {}),
      entry.enabled !== false,
      entry.version ?? "1.0.0",
    ],
  );
  if (!result.rows[0]) throw new Error("Could not update a curated catalogue row through the admin API.");
  return result.rows[0];
}

export async function uniqueSlug(pool: Db, userId: string, wanted: string): Promise<string> {
  const base = slugFromLabel(wanted);
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? base : `${base}_${i + 1}`;
    const taken = await pool.query(
      `SELECT 1 FROM mcp_marketplace_connections WHERE user_id = $1 AND slug = $2 AND disconnected_at IS NULL`,
      [userId, candidate],
    );
    if (!taken.rowCount) return candidate;
  }
  return `${base}_${newId("s").slice(-6)}`;
}

export async function insertConnection(
  pool: Db,
  input: {
    userId: string;
    companyId: string | null;
    catalogueId: string | null;
    label: string;
    slug: string;
    transport: MarketplaceTransport;
    authKind: string;
    blob: SecretBlob | null;
    enabledApps?: Partial<MarketplaceEnabledApps>;
    custom: boolean;
    allowPrivateUrl?: boolean;
  },
): Promise<ConnectionRow> {
  const id = newId("mcc");
  const result = await pool.query<ConnectionRow>(
    `INSERT INTO mcp_marketplace_connections (
       id, user_id, company_id, catalogue_id, label, slug, transport, auth_kind, secret_ciphertext,
       enabled_apps, custom, allow_private_url
     ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10::jsonb,$11,$12)
     RETURNING ${CONN_COLS}`,
    [
      id,
      input.userId,
      input.companyId,
      input.catalogueId,
      input.label,
      input.slug,
      JSON.stringify(input.transport),
      input.authKind,
      input.blob ? encryptBlob(input.blob) : null,
      JSON.stringify(defaultEnabledApps(input.enabledApps)),
      input.custom,
      Boolean(input.allowPrivateUrl),
    ],
  );
  return result.rows[0]!;
}

export async function getConnection(pool: Db, userId: string, id: string): Promise<ConnectionRow | null> {
  const result = await pool.query<ConnectionRow>(
    `SELECT ${CONN_COLS} FROM mcp_marketplace_connections
     WHERE id = $1 AND user_id = $2 AND disconnected_at IS NULL`,
    [id, userId],
  );
  return result.rows[0] ?? null;
}

export async function getConnectionById(pool: Db, id: string): Promise<ConnectionRow | null> {
  const result = await pool.query<ConnectionRow>(
    `SELECT ${CONN_COLS} FROM mcp_marketplace_connections WHERE id = $1 AND disconnected_at IS NULL`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function listConnections(pool: Db, userId: string): Promise<MarketplaceConnection[]> {
  const result = await pool.query<ConnectionRow>(
    `SELECT ${CONN_COLS} FROM mcp_marketplace_connections
     WHERE user_id = $1 AND disconnected_at IS NULL
     ORDER BY created_at ASC`,
    [userId],
  );
  return result.rows.map(toConnection);
}

export async function listActiveConnectionRows(pool: Db, userId: string): Promise<ConnectionRow[]> {
  const result = await pool.query<ConnectionRow>(
    `SELECT ${CONN_COLS} FROM mcp_marketplace_connections
     WHERE user_id = $1 AND disconnected_at IS NULL AND enabled = true
     ORDER BY created_at ASC`,
    [userId],
  );
  return result.rows;
}

export async function updateConnection(
  pool: Db,
  userId: string,
  id: string,
  patch: {
    label?: string;
    enabled?: boolean;
    enabledApps?: MarketplaceEnabledApps;
    blob?: SecretBlob | null;
    oauthBlob?: SecretBlob | null;
    health?: MarketplaceConnection["health"];
  },
): Promise<ConnectionRow | null> {
  const current = await getConnection(pool, userId, id);
  if (!current) return null;
  const result = await pool.query<ConnectionRow>(
    `UPDATE mcp_marketplace_connections SET
       label = COALESCE($3, label),
       enabled = COALESCE($4, enabled),
       enabled_apps = COALESCE($5::jsonb, enabled_apps),
       secret_ciphertext = COALESCE($6, secret_ciphertext),
       oauth_tokens_ciphertext = COALESCE($7, oauth_tokens_ciphertext),
       health = COALESCE($8::jsonb, health),
       updated_at = now()
     WHERE id = $1 AND user_id = $2 AND disconnected_at IS NULL
     RETURNING ${CONN_COLS}`,
    [
      id,
      userId,
      patch.label ?? null,
      patch.enabled ?? null,
      patch.enabledApps ? JSON.stringify(patch.enabledApps) : null,
      patch.blob ? encryptBlob(patch.blob) : null,
      patch.oauthBlob ? encryptBlob(patch.oauthBlob) : null,
      patch.health ? JSON.stringify(patch.health) : null,
    ],
  );
  return result.rows[0] ?? null;
}

export async function disconnectConnection(pool: Db, userId: string, id: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE mcp_marketplace_connections
     SET disconnected_at = now(), updated_at = now(), secret_ciphertext = NULL, oauth_tokens_ciphertext = NULL
     WHERE id = $1 AND user_id = $2 AND disconnected_at IS NULL
     RETURNING id`,
    [id, userId],
  );
  return Boolean(result.rowCount);
}

export async function insertOauthState(
  pool: Db,
  input: {
    userId: string;
    connectionId: string;
    state: string;
    verifier: string;
    redirectUri: string;
    ttlMs?: number;
  },
): Promise<void> {
  const expires = new Date(Date.now() + (input.ttlMs ?? 10 * 60_000));
  await pool.query(
    `INSERT INTO mcp_oauth_states (id, user_id, connection_id, state, code_verifier_ciphertext, redirect_uri, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [newId("oas"), input.userId, input.connectionId, input.state, envelopeEncrypt(input.verifier), input.redirectUri, expires],
  );
}

export async function consumeOauthState(pool: Db, state: string) {
  const result = await pool.query<{
    id: string;
    user_id: string;
    connection_id: string;
    code_verifier_ciphertext: string;
    redirect_uri: string;
    expires_at: Date;
  }>(`SELECT * FROM mcp_oauth_states WHERE state = $1`, [state]);
  const row = result.rows[0];
  if (!row) return null;
  await pool.query(`DELETE FROM mcp_oauth_states WHERE id = $1`, [row.id]);
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  return {
    userId: row.user_id,
    connectionId: row.connection_id,
    verifier: envelopeDecrypt(row.code_verifier_ciphertext),
    redirectUri: row.redirect_uri,
  };
}

export async function insertAudit(
  pool: Db,
  input: {
    actorUserId: string | null;
    userId?: string | null;
    connectionId?: string | null;
    action: string;
    detail?: Record<string, unknown>;
  },
): Promise<void> {
  await pool.query(
    `INSERT INTO mcp_connection_audit (id, actor_user_id, user_id, connection_id, action, detail)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
    [
      newId("mca"),
      input.actorUserId,
      input.userId ?? null,
      input.connectionId ?? null,
      input.action,
      JSON.stringify(redactSecrets(input.detail ?? {})),
    ],
  );
}

export async function readIdempotency(pool: Db, userId: string, key: string) {
  const result = await pool.query<{ status_code: number; body: unknown }>(
    `SELECT status_code, body FROM mcp_marketplace_idempotency WHERE user_id = $1 AND idempotency_key = $2`,
    [userId, key],
  );
  return result.rows[0] ?? null;
}

export async function writeIdempotency(
  pool: Db,
  input: { userId: string; key: string; method: string; path: string; status: number; body: unknown },
): Promise<void> {
  await pool.query(
    `INSERT INTO mcp_marketplace_idempotency (user_id, idempotency_key, method, path, status_code, body)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb)
     ON CONFLICT (user_id, idempotency_key) DO NOTHING`,
    [input.userId, input.key, input.method, input.path, input.status, JSON.stringify(input.body)],
  );
}

export { toCatalogueEntry, toConnection, defaultEnabledApps, type CatalogueRow, type ConnectionRow };
