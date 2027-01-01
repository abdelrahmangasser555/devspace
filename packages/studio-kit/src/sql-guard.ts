import { StudioError } from "./errors.js";
import { STUDIO_LIMITS } from "./limits.js";

const BLOCKED =
  /\b(ATTACH|DETACH|INSTALL|LOAD|COPY|EXPORT|IMPORT|PRAGMA|CALL|CHECKPOINT|VACUUM|CREATE|DROP|ALTER|INSERT|UPDATE|DELETE|MERGE|TRUNCATE|REPLACE|GRANT|REVOKE|SECRET|httpfs|postgres_scanner|sqlite_scanner|read_csv|read_parquet|read_json|read_blob|read_text|which|cmdshell|COPY_DATABASE)\b/i;

const ALLOWED_START = /^(WITH|SELECT|DESCRIBE|DESC|SUMMARIZE|SUMMARISE|SHOW|EXPLAIN)\b/i;

const URI = /https?:|file:|s3:|azure:|gcs:|hf:|httpfs/i;

/** User SQL may only read from views we registered (typically `input`). */
export function assertSafeDuckSql(sql: unknown): string {
  if (typeof sql !== "string" || sql.includes("\0")) {
    throw new StudioError("invalid_sql", "A SQL query is required.");
  }
  const trimmed = sql.trim();
  if (!trimmed) throw new StudioError("invalid_sql", "A SQL query is required.");
  if (trimmed.length > STUDIO_LIMITS.maxSqlBytes) {
    throw new StudioError("invalid_sql", `SQL must be at most ${STUDIO_LIMITS.maxSqlBytes} characters.`, 413);
  }
  const stripped = trimmed.replace(/--[^\n]*/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ").trim();
  const statements = stripped.split(";").map((s) => s.trim()).filter(Boolean);
  if (statements.length !== 1) {
    throw new StudioError("invalid_sql", "Only a single SQL statement is allowed.");
  }
  const body = statements[0]!;
  if (!ALLOWED_START.test(body)) {
    throw new StudioError("invalid_sql", "Only SELECT / DESCRIBE / SUMMARIZE / SHOW queries are allowed.");
  }
  if (BLOCKED.test(body) || URI.test(body)) {
    throw new StudioError("invalid_sql", "That SQL is not allowed in the data sandbox.");
  }
  const quotedPath =
    /['"]/.test(body) && (body.includes("..") || body.includes("/") || body.includes("\\"));
  if (quotedPath) {
    throw new StudioError("invalid_sql", "SQL may not name filesystem paths.");
  }
  return body;
}

export function clampRowLimit(limit: unknown): number {
  const n = typeof limit === "number" ? limit : Number(limit ?? STUDIO_LIMITS.defaultQueryRows);
  if (!Number.isFinite(n) || n < 1) return STUDIO_LIMITS.defaultQueryRows;
  return Math.min(Math.floor(n), STUDIO_LIMITS.maxQueryRows);
}
