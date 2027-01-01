import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { adaptersForBrain, materialiseBrainAdapters } from "./adapters.js";
import { CANONICAL_BRAIN_DIR } from "./limits.js";
import { absInside, projectDir } from "./paths.js";
import { assertSlug } from "./slug.js";
import {
  digestIndex,
  financeDoc,
  journalIndex,
  linkingDoc,
  projectDailyIndex,
  projectDecisions,
  projectFinanceCosts,
  projectFinanceIncome,
  projectFinanceIndex,
  projectFinanceProjections,
  projectOverview,
  projectReadme,
  projectStatus,
  projectTimeline,
  rootAgents,
  rootReadme,
} from "./templates.js";
import type { BrainAdapter, BrainOwner, BrainProjectInput, BrainTreeNode } from "./types.js";

export const USER_BRAIN_FILES = [
  "README.md",
  "AGENTS.md",
  "LINKING.md",
  "finance.md",
  "journal/README.md",
  "digests/README.md",
] as const;

export const PROJECT_BRAIN_FILES = [
  "README.md",
  "overview.md",
  "status.md",
  "timeline.md",
  "decisions.md",
  "finance/README.md",
  "finance/income.md",
  "finance/costs.md",
  "finance/projections.md",
  "daily/README.md",
] as const;

async function writeNew(abs: string, contents: string): Promise<void> {
  await mkdir(path.dirname(abs), { recursive: true });
  try {
    await stat(abs);
  } catch {
    await writeFile(abs, contents, "utf8");
  }
}

export async function scaffoldUserBrain(
  workspaceRoot: string,
  owner: BrainOwner,
  projects: BrainProjectInput[] = [],
): Promise<{ adapters: BrainAdapter[] }> {
  const root = absInside(workspaceRoot, CANONICAL_BRAIN_DIR);
  await mkdir(root, { recursive: true });
  await mkdir(path.join(root, "journal"), { recursive: true });
  await mkdir(path.join(root, "digests"), { recursive: true });

  const files: Record<string, string> = {
    "README.md": rootReadme(owner, projects),
    "AGENTS.md": rootAgents(owner),
    "LINKING.md": linkingDoc(),
    "finance.md": financeDoc(owner),
    "journal/README.md": journalIndex(),
    "digests/README.md": digestIndex(),
  };
  for (const [relative, contents] of Object.entries(files)) {
    await writeNew(path.join(root, ...relative.split("/")), contents);
  }
  for (const project of projects) {
    await scaffoldProjectBrain(workspaceRoot, project);
  }
  await refreshRootReadme(workspaceRoot, owner);
  let adapters = adaptersForBrain();
  try {
    adapters = await materialiseBrainAdapters(workspaceRoot);
  } catch {
    // Volume may be unmounted.
  }
  return { adapters };
}

export async function scaffoldProjectBrain(workspaceRoot: string, project: BrainProjectInput): Promise<void> {
  const slug = assertSlug(project.slug);
  const safe: BrainProjectInput = { ...project, slug };
  const folder = absInside(workspaceRoot, projectDir(slug));
  await mkdir(folder, { recursive: true });
  const files: Record<string, string> = {
    "README.md": projectReadme(safe),
    "overview.md": projectOverview(safe),
    "status.md": projectStatus(safe),
    "timeline.md": projectTimeline(safe),
    "decisions.md": projectDecisions(safe),
    "finance/README.md": projectFinanceIndex(safe),
    "finance/income.md": projectFinanceIncome(safe),
    "finance/costs.md": projectFinanceCosts(safe),
    "finance/projections.md": projectFinanceProjections(safe),
    "daily/README.md": projectDailyIndex(safe),
  };
  for (const [relative, contents] of Object.entries(files)) {
    await writeNew(path.join(folder, ...relative.split("/")), contents);
  }
}

export async function listProjectSlugs(workspaceRoot: string): Promise<string[]> {
  const root = absInside(workspaceRoot, CANONICAL_BRAIN_DIR);
  let entries: string[] = [];
  try {
    entries = await readdir(root);
  } catch {
    return [];
  }
  const slugs: string[] = [];
  for (const name of entries) {
    if (name.startsWith(".") || ["journal", "digests"].includes(name) || name.endsWith(".md")) continue;
    try {
      const st = await stat(path.join(root, name));
      if (st.isDirectory()) slugs.push(name);
    } catch {
      // skip
    }
  }
  return slugs.sort();
}

export async function refreshRootReadme(workspaceRoot: string, owner: BrainOwner): Promise<void> {
  const slugs = await listProjectSlugs(workspaceRoot);
  const projects: BrainProjectInput[] = [];
  for (const slug of slugs) {
    let name = slug;
    try {
      const readme = await readFile(absInside(workspaceRoot, `${projectDir(slug)}/README.md`), "utf8");
      const heading = readme.match(/^#\s+(.+)$/m);
      if (heading) name = heading[1].trim();
    } catch {
      // keep slug
    }
    projects.push({ slug, name, origin: "manual" });
  }
  await writeFile(absInside(workspaceRoot, `${CANONICAL_BRAIN_DIR}/README.md`), rootReadme(owner, projects), "utf8");
}

export async function listBrainTree(workspaceRoot: string): Promise<BrainTreeNode[]> {
  const root = absInside(workspaceRoot, CANONICAL_BRAIN_DIR);
  return walkTree(root, "");
}

async function walkTree(abs: string, relative: string): Promise<BrainTreeNode[]> {
  let names: string[] = [];
  try {
    names = (await readdir(abs)).sort();
  } catch {
    return [];
  }
  const nodes: BrainTreeNode[] = [];
  for (const name of names) {
    if (name.startsWith(".")) continue;
    const childAbs = path.join(abs, name);
    const childRel = relative ? `${relative}/${name}` : name;
    const st = await stat(childAbs);
    if (st.isDirectory()) {
      nodes.push({
        name,
        path: childRel,
        kind: "dir",
        children: await walkTree(childAbs, childRel),
      });
    } else {
      nodes.push({ name, path: childRel, kind: "file" });
    }
  }
  return nodes;
}

export function flattenTree(nodes: BrainTreeNode[], acc: string[] = []): string[] {
  for (const node of nodes) {
    acc.push(node.path);
    if (node.children) flattenTree(node.children, acc);
  }
  return acc;
}

export function expectedUserTree(): string[] {
  return [
    "README.md",
    "AGENTS.md",
    "LINKING.md",
    "finance.md",
    "journal",
    "journal/README.md",
    "digests",
    "digests/README.md",
  ];
}

export function expectedProjectTree(slug: string): string[] {
  return [
    slug,
    `${slug}/README.md`,
    `${slug}/overview.md`,
    `${slug}/status.md`,
    `${slug}/timeline.md`,
    `${slug}/decisions.md`,
    `${slug}/finance`,
    `${slug}/finance/README.md`,
    `${slug}/finance/income.md`,
    `${slug}/finance/costs.md`,
    `${slug}/finance/projections.md`,
    `${slug}/daily`,
    `${slug}/daily/README.md`,
  ];
}
