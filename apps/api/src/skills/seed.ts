import type { Pool } from "pg";
import { loadCatalogueFromDisk } from "@devspace/skills-kit";
import { cacheInvalidatePrefix } from "./cache.js";
import { upsertCuratedSkill } from "./store.js";

export async function seedCuratedSkills(pool: Pool): Promise<number> {
  const catalogue = await loadCatalogueFromDisk();
  for (const entry of catalogue) {
    await upsertCuratedSkill(pool, entry, entry.metadata);
  }
  cacheInvalidatePrefix("skills:list:");
  return catalogue.length;
}
