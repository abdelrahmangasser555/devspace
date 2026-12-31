import { mkdir, rm, symlink, writeFile, lstat, readlink, readFile } from "node:fs/promises";
import path from "node:path";
import { CANONICAL_BRAIN_DIR } from "./limits.js";
import { absInside } from "./paths.js";
import { cursorBrainRule } from "./templates.js";
import type { BrainAdapter } from "./types.js";

function symlinkAdapter(from: string): BrainAdapter {
  const depth = from.split("/").length - 1;
  const up = Array.from({ length: depth }, () => "..").join("/");
  return {
    kind: "symlink",
    path: from,
    target: `${up}/${CANONICAL_BRAIN_DIR}`,
  };
}

export function adaptersForBrain(): BrainAdapter[] {
  return [
    symlinkAdapter(".agents/brain"),
    symlinkAdapter(".claude/brain"),
    {
      kind: "file",
      path: ".cursor/rules/devspace-brain.mdc",
      contents: cursorBrainRule(),
    },
  ];
}

export async function materialiseBrainAdapters(workspaceRoot: string): Promise<BrainAdapter[]> {
  const adapters = adaptersForBrain();
  for (const adapter of adapters) {
    const dest = absInside(workspaceRoot, adapter.path);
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

export type ResolvedBrainAdapter = {
  consumer: "g3-code-claude" | "devist-agents" | "cursor-mdc";
  path: string;
  symlinkTarget: string | null;
};

export async function resolveBrainAdapters(workspaceRoot: string): Promise<{
  canonical: string;
  agents: string;
  consumers: ResolvedBrainAdapter[];
}> {
  const canonical = await readFile(absInside(workspaceRoot, `${CANONICAL_BRAIN_DIR}/AGENTS.md`), "utf8");
  const specs: Array<{ consumer: ResolvedBrainAdapter["consumer"]; relative: string; file: string }> = [
    { consumer: "g3-code-claude", relative: ".claude/brain", file: ".claude/brain/AGENTS.md" },
    { consumer: "devist-agents", relative: ".agents/brain", file: ".agents/brain/AGENTS.md" },
    { consumer: "cursor-mdc", relative: ".cursor/rules/devspace-brain.mdc", file: ".cursor/rules/devspace-brain.mdc" },
  ];
  const consumers: ResolvedBrainAdapter[] = [];
  let agents = "";
  for (const spec of specs) {
    const filePath = absInside(workspaceRoot, spec.file);
    const bytes = await readFile(filePath, "utf8");
    if (spec.consumer === "devist-agents") agents = bytes;
    let symlinkTarget: string | null = null;
    try {
      const st = await lstat(absInside(workspaceRoot, spec.relative));
      if (st.isSymbolicLink()) symlinkTarget = await readlink(absInside(workspaceRoot, spec.relative));
    } catch {
      symlinkTarget = null;
    }
    consumers.push({ consumer: spec.consumer, path: spec.relative, symlinkTarget });
  }
  void agents;
  return { canonical, agents, consumers };
}
