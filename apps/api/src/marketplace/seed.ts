import type { Pool } from "pg";
import { loadCatalogueFromDisk } from "@devspace/mcp-marketplace";
import { upsertCuratedCatalogue } from "./store.js";

export async function seedMarketplaceCatalogue(pool: Pool): Promise<number> {
  const registry = await loadCatalogueFromDisk();
  for (const entry of registry.entries) {
    await upsertCuratedCatalogue(pool, entry);
  }
  return registry.entries.length;
}
