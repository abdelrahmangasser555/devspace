import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSkill } from "./convert.js";
import type { CanonicalSkill } from "./types.js";

export type CatalogueEntry = CanonicalSkill & {
  origin: "curated";
  visibility: "public";
  status: "approved";
};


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

function catalogueRoot(): string {
  const beside = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "catalogue");
  if (existsSync(beside)) return beside;
  const found = bundledCatalogue("skills-kit", "");
  return found ? found.replace(/\/$/, "") : beside;
}

export async function loadCatalogueFromDisk(): Promise<CatalogueEntry[]> {
  const root = catalogueRoot();
  const names = (await readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const skills: CatalogueEntry[] = [];
  for (const name of names) {
    const skillMd = path.join(root, name, "SKILL.md");
    const content = await readFile(skillMd, "utf8");
    const files: Record<string, string> = {};
    const dirents = await readdir(path.join(root, name), { withFileTypes: true });
    for (const dirent of dirents) {
      if (dirent.name === "SKILL.md" || dirent.isDirectory()) continue;
      files[dirent.name] = await readFile(path.join(root, name, dirent.name), "utf8");
    }
    const parsed = parseSkill({
      filename: "SKILL.md",
      content,
      files,
      sourceFormat: Object.keys(files).length ? "skill_folder" : "skill_md",
    });
    skills.push({
      ...parsed,
      origin: "curated",
      visibility: "public",
      status: "approved",
    });
  }
  return skills;
}
