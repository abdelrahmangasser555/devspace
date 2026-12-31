/// <reference path="./duckdb-node-blocking.d.ts" />
import { promises as fs } from "node:fs";
import path from "node:path";
import { StudioError } from "./errors.js";
import { STUDIO_LIMITS } from "./limits.js";
import { assertSafeDuckSql, clampRowLimit } from "./sql-guard.js";
import { parseXlsx, writeXlsx, parseCsv } from "./xlsx.js";
import { writeAtomic } from "./paths.js";
import { inspectOfficeZip } from "./zip-guard.js";

export type ColumnInfo = { name: string; type: string };
export type QueryResult = {
  columns: ColumnInfo[];
  rows: unknown[][];
  rowCount: number;
  truncated: boolean;
};
export type VegaLiteSpec = {
  $schema: string;
  data: { values: Array<Record<string, unknown>> };
  mark: string;
  encoding: Record<string, unknown>;
};

type DuckConn = {
  run: (sql: string) => Promise<void>;
  all: (sql: string) => Promise<Array<Record<string, unknown>>>;
  registerBuffer: (name: string, bytes: Uint8Array) => Promise<void>;
  close: () => Promise<void>;
};

async function openDuck(workDir: string): Promise<DuckConn> {
  const duckdb = await import("@duckdb/duckdb-wasm/dist/duckdb-node-blocking");
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const logger = new duckdb.VoidLogger();
  const bundles = {
    mvp: {
      mainModule: require.resolve("@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm"),
      mainWorker: require.resolve("@duckdb/duckdb-wasm/dist/duckdb-node-mvp.worker.cjs"),
    },
    eh: {
      mainModule: require.resolve("@duckdb/duckdb-wasm/dist/duckdb-eh.wasm"),
      mainWorker: require.resolve("@duckdb/duckdb-wasm/dist/duckdb-node-eh.worker.cjs"),
    },
  };
  const db = await duckdb.createDuckDB(bundles, logger, duckdb.NODE_RUNTIME);
  await db.instantiate();
  const conn = db.connect();
  const run = async (sql: string) => {
    conn.query(sql);
  };
  const all = async (sql: string) => {
    const table = conn.query(sql);
    return table.toArray().map((row: unknown) => {
      const rec =
        row && typeof row === "object" && typeof (row as { toJSON?: () => unknown }).toJSON === "function"
          ? (row as { toJSON: () => Record<string, unknown> }).toJSON()
          : (row as Record<string, unknown>);
      return rec;
    });
  };
  const registerBuffer = async (name: string, bytes: Uint8Array) => {
    db.registerFileBuffer(name, bytes);
  };
  const close = async () => {
    try {
      conn.close();
    } catch {
      // already closed
    }
    try {
      db.reset();
    } catch {
      // ignore
    }
  };
  const temp = path.join(workDir, "duck-temp");
  await fs.mkdir(temp, { recursive: true });
  try {
    await run("SET autoinstall_known_extensions=false");
    await run("SET autoload_known_extensions=false");
    await run(`SET memory_limit='${STUDIO_LIMITS.dataMemory}'`);
  } catch {
    // wasm builds may not expose every SET
  }
  return { run, all, registerBuffer, close };
}

async function lockdown(conn: DuckConn): Promise<void> {
  await conn.run("SET enable_external_access=false");
  await conn.run("SET lock_configuration=true");
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function sqlLiteral(value: unknown): string {
  if (value == null) return "NULL";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return `'${String(value).replace(/'/g, "''").slice(0, 4000)}'`;
}

async function createTableFromRows(conn: DuckConn, columns: string[], rows: unknown[][]): Promise<void> {
  if (!columns.length) throw new StudioError("invalid_data", "The file has no columns.");
  if (rows.length > STUDIO_LIMITS.maxQueryRows * 2) {
    throw new StudioError("too_large", "Too many rows.", 413);
  }
  const cols = columns.map((c, i) => quoteIdent(c || `col_${i}`)).join(", ");
  await conn.run(`CREATE TABLE input (${columns.map((c, i) => `${quoteIdent(c || `col_${i}`)} VARCHAR`).join(", ")})`);
  const batch = 200;
  for (let i = 0; i < rows.length; i += batch) {
    const chunk = rows.slice(i, i + batch);
    const values = chunk.map((row) => `(${columns.map((_, ci) => sqlLiteral(row[ci] ?? null)).join(", ")})`).join(", ");
    if (values) await conn.run(`INSERT INTO input (${cols}) VALUES ${values}`);
  }
}

async function registerFile(conn: DuckConn, absPath: string, workDir: string): Promise<void> {
  const ext = path.extname(absPath).toLowerCase();
  if (ext === ".parquet") {
    const bytes = new Uint8Array(await fs.readFile(absPath));
    await conn.registerBuffer("input.parquet", bytes);
    await conn.run("CREATE TABLE input AS SELECT * FROM read_parquet('input.parquet')");
    return;
  }
  if (ext === ".csv" || ext === ".tsv") {
    const raw = await fs.readFile(absPath, "utf8");
    if (Buffer.byteLength(raw) > STUDIO_LIMITS.maxCsvBytes) throw new StudioError("too_large", "CSV is too large.", 413);
    const parsed = parseCsv(raw);
    const columns = parsed.headers.length ? parsed.headers : parsed.rows[0]?.map((_, i) => `col_${i}`) ?? ["col_0"];
    await createTableFromRows(conn, columns, parsed.rows);
    return;
  }
  if (ext === ".json") {
    const raw = await fs.readFile(absPath, "utf8");
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new StudioError("invalid_data", "JSON is malformed.");
    }
    const records = Array.isArray(data) ? data : [data];
    const keys = new Set<string>();
    for (const rec of records.slice(0, STUDIO_LIMITS.maxQueryRows)) {
      if (rec && typeof rec === "object") Object.keys(rec as object).forEach((k) => keys.add(k));
    }
    const columns = [...keys];
    const rows = records.map((rec) => columns.map((k) => (rec && typeof rec === "object" ? (rec as Record<string, unknown>)[k] : null)));
    await createTableFromRows(conn, columns, rows);
    return;
  }
  if (ext === ".xlsx") {
    const buf = await fs.readFile(absPath);
    inspectOfficeZip(buf, { kind: "xlsx" });
    const sheets = await parseXlsx(buf);
    const sheet = sheets[0];
    if (!sheet?.rows.length) throw new StudioError("invalid_data", "The workbook has no sheets.");
    const columns = sheet.rows[0]!.map((c, i) => String(c ?? `col_${i}`));
    const rows = sheet.rows.slice(1);
    await createTableFromRows(conn, columns, rows);
    return;
  }
  void workDir;
  throw new StudioError("unsupported_format", "Use CSV, TSV, JSON, Parquet, or XLSX.");
}

export async function inspectDataFile(absPath: string, workDir: string): Promise<{ columns: ColumnInfo[]; sample: unknown[][] }> {
  const conn = await openDuck(workDir);
  try {
    await registerFile(conn, absPath, workDir);
    await lockdown(conn);
    const desc = await conn.all("DESCRIBE input");
    const columns: ColumnInfo[] = desc.map((row) => ({
      name: String(row.column_name ?? row.Column ?? Object.values(row)[0] ?? "col"),
      type: String(row.column_type ?? row.Type ?? "UNKNOWN"),
    }));
    const sampleRows = await conn.all(`SELECT * FROM input LIMIT ${STUDIO_LIMITS.defaultQueryRows}`);
    return { columns, sample: sampleRows.map((r) => columns.map((c) => r[c.name])) };
  } catch (err) {
    if (err instanceof StudioError) throw err;
    throw new StudioError("query_failed", err instanceof Error ? err.message.slice(0, 300) : "DuckDB failed.", 400);
  } finally {
    await conn.close();
  }
}

export async function queryDataFile(absPath: string, workDir: string, sql: string, limit?: number): Promise<QueryResult> {
  const safe = assertSafeDuckSql(sql);
  const cap = clampRowLimit(limit);
  const conn = await openDuck(workDir);
  try {
    await registerFile(conn, absPath, workDir);
    await lockdown(conn);
    const wrapped = `SELECT * FROM (${safe}) AS q LIMIT ${cap + 1}`;
    const fetched = await conn.all(wrapped);
    const truncated = fetched.length > cap;
    const rows = truncated ? fetched.slice(0, cap) : fetched;
    const columns: ColumnInfo[] = rows[0]
      ? Object.keys(rows[0]).map((name) => ({ name, type: typeof rows[0]![name] }))
      : (await conn.all("DESCRIBE input")).map((row) => ({
          name: String(row.column_name ?? "col"),
          type: String(row.column_type ?? "UNKNOWN"),
        }));
    return {
      columns,
      rows: rows.map((r) => columns.map((c) => r[c.name] ?? null)),
      rowCount: rows.length,
      truncated,
    };
  } catch (err) {
    if (err instanceof StudioError) throw err;
    throw new StudioError("query_failed", err instanceof Error ? err.message.slice(0, 300) : "DuckDB failed.", 400);
  } finally {
    await conn.close();
  }
}

export async function summariseDataFile(absPath: string, workDir: string): Promise<{ columns: ColumnInfo[]; stats: unknown[][] }> {
  const result = await queryDataFile(absPath, workDir, "SUMMARIZE SELECT * FROM input", 200);
  return { columns: result.columns, stats: result.rows };
}

export function toVegaLite(result: QueryResult, options: { x?: string; y?: string; mark?: string } = {}): VegaLiteSpec {
  const x = options.x ?? result.columns[0]?.name ?? "x";
  const y = options.y ?? result.columns[1]?.name ?? result.columns[0]?.name ?? "y";
  const values = result.rows.slice(0, 5_000).map((row) => {
    const rec: Record<string, unknown> = {};
    result.columns.forEach((c, i) => {
      rec[c.name] = row[i];
    });
    return rec;
  });
  return {
    $schema: "https://vega.github.io/schema/vega-lite/v5.json",
    data: { values },
    mark: options.mark ?? "bar",
    encoding: {
      x: { field: x, type: "nominal" },
      y: { field: y, type: "quantitative" },
    },
  };
}

export async function exportQuery(
  absPath: string,
  workDir: string,
  sql: string,
  format: "csv" | "xlsx",
  outputPath: string,
): Promise<{ rows: number; format: string }> {
  const result = await queryDataFile(absPath, workDir, sql);
  if (format === "csv") {
    const header = result.columns.map((c) => c.name).join(",");
    const body = result.rows.map((row) => row.map((c) => csvCell(c)).join(",")).join("\n");
    await writeAtomic(outputPath, `${header}\n${body}\n`);
  } else {
    const grid = {
      name: "results",
      rows: [result.columns.map((c) => c.name), ...result.rows.map((row) => row.map((c) => (c == null ? "" : String(c))))],
      formulas: [] as Array<{ r: number; c: number; formula: string }>,
    };
    await writeAtomic(outputPath, await writeXlsx([grid]));
  }
  return { rows: result.rowCount, format };
}

function csvCell(value: unknown): string {
  if (value == null) return "";
  const s = String(value);
  if (/[",\n]/.test(s) || /^[=+\-@]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
