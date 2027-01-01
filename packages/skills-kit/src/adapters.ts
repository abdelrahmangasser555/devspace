import { mkdir, rm, symlink, writeFile, lstat, readlink, readFile } from "node:fs/promises";
import path from "node:path";
import { LAYOUT } from "@devspace/workspace";
import { emitSkill, emitSkillFolder } from "./convert.js";
import { assertSlug } from "./slug.js";
import type { CanonicalSkill, SkillAdapter } from "./types.js";

/** Canonical folder relative to the virtual `/workspaces` root. */
export const CANONICAL_SKILLS_DIR = LAYOUT.skills;

export function canonicalSkillDir(slug: string): string {
  return path.posix.join(CANONICAL_SKILLS_DIR, assertSlug(slug));
}

export function canonicalSkillFile(slug: string): string {
  return path.posix.join(canonicalSkillDir(slug), "SKILL.md");
}

function symlinkAdapter(from: string, slug: string): SkillAdapter {
  const depth = from.split("/").length - 1;
  const up = Array.from({ length: depth }, () => "..").join("/");
  return {
    kind: "symlink",
    path: from,
    target: `${up}/${canonicalSkillDir(slug)}`,
  };
}

export function adaptersFor(skill: CanonicalSkill): SkillAdapter[] {
  const slug = skill.slug;
  return [
    symlinkAdapter(`.agents/skills/${slug}`, slug),
    symlinkAdapter(`.claude/skills/${slug}`, slug),
    symlinkAdapter(`.codex/skills/${slug}`, slug),
    symlinkAdapter(`.cursor/skills/${slug}`, slug),
    {
      kind: "file",
      path: `.cursor/rules/${slug}.mdc`,
      contents: emitSkill(skill, "cursor_mdc"),
    },
  ];
}

function abs(root: string, relative: string): string {
  const target = path.resolve(root, ...relative.split("/"));
  const rel = path.relative(root, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("Adapter path escapes the workspace root.");
  }
  return target;
}

export async function materialiseSkill(workspaceRoot: string, skill: CanonicalSkill): Promise<SkillAdapter[]> {
  const folderRel = canonicalSkillDir(skill.slug);
  const folder = abs(workspaceRoot, folderRel);
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  const files = emitSkillFolder(skill);
  for (const [relative, contents] of Object.entries(files)) {
    const filePath = abs(workspaceRoot, path.posix.join(folderRel, relative));
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, contents, "utf8");
  }
  const adapters = adaptersFor(skill);
  for (const adapter of adapters) {
    const dest = abs(workspaceRoot, adapter.path);
    await mkdir(path.dirname(dest), { recursive: true });
    await rm(dest, { recursive: true, force: true });
    if (adapter.kind === "symlink" && adapter.target) {
      await symlink(adapter.target, dest);
    } else if (adapter.kind === "file" && adapter.contents !== undefined) {
      await writeFile(dest, adapter.contents, "utf8");
    }
  }
  return adapters;
}

export async function removeMaterialisedSkill(workspaceRoot: string, slug: string): Promise<void> {
  const safe = assertSlug(slug);
  const paths = [
    canonicalSkillDir(safe),
    `.agents/skills/${safe}`,
    `.claude/skills/${safe}`,
    `.codex/skills/${safe}`,
    `.cursor/skills/${safe}`,
    `.cursor/rules/${safe}.mdc`,
  ];
  for (const relative of paths) {
    await rm(abs(workspaceRoot, relative), { recursive: true, force: true });
  }
}

export type ResolvedConsumerSkill = {
  consumer: "g3-code-claude" | "devist-agents" | "codex" | "cursor-mdc";
  path: string;
  bytes: string;
  symlinkTarget: string | null;
};

export async function resolveInstalledSkill(
  workspaceRoot: string,
  slug: string,
): Promise<{ canonical: string; consumers: ResolvedConsumerSkill[] }> {
  const safe = assertSlug(slug);
  const canonicalPath = abs(workspaceRoot, canonicalSkillFile(safe));
  const canonical = await readFile(canonicalPath, "utf8");
  const specs: Array<{ consumer: ResolvedConsumerSkill["consumer"]; relative: string }> = [
    { consumer: "g3-code-claude", relative: `.claude/skills/${safe}/SKILL.md` },
    { consumer: "devist-agents", relative: `.agents/skills/${safe}/SKILL.md` },
    { consumer: "codex", relative: `.codex/skills/${safe}/SKILL.md` },
    { consumer: "cursor-mdc", relative: `.cursor/rules/${safe}.mdc` },
  ];
  const consumers: ResolvedConsumerSkill[] = [];
  for (const spec of specs) {
    const filePath = abs(workspaceRoot, spec.relative);
    const bytes = await readFile(filePath, "utf8");
    const dir = path.dirname(filePath);
    let symlinkTarget: string | null = null;
    try {
      const st = await lstat(dir);
      if (st.isSymbolicLink()) symlinkTarget = await readlink(dir);
    } catch {
      symlinkTarget = null;
    }
    consumers.push({ consumer: spec.consumer, path: spec.relative, bytes, symlinkTarget });
  }
  return { canonical, consumers };
}
