import pg from "pg";

export type DbPool = pg.Pool;

export function createPool(connectionString = process.env.DATABASE_URL): DbPool {
  if (!connectionString) {
    throw new Error("DATABASE_URL is required");
  }
  return new pg.Pool({ connectionString, max: 10 });
}
