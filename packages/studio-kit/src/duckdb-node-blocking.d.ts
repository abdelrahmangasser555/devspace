declare module "@duckdb/duckdb-wasm/dist/duckdb-node-blocking" {
  export class VoidLogger {
    constructor();
  }
  export const NODE_RUNTIME: unknown;
  export type DuckTable = {
    toArray: () => unknown[];
  };
  export type DuckConnection = {
    query: (sql: string) => DuckTable;
    close: () => void;
  };
  export type DuckBindings = {
    instantiate: () => Promise<unknown>;
    connect: () => DuckConnection;
    registerFileBuffer: (name: string, buffer: Uint8Array) => void;
    reset: () => void;
  };
  export function createDuckDB(
    bundles: Record<string, { mainModule: string; mainWorker: string }>,
    logger: VoidLogger,
    runtime: unknown,
  ): Promise<DuckBindings>;
}
