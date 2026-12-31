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

function catalogueRoot(): string {
  return path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "catalogue");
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
