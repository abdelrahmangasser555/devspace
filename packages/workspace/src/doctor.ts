import { promises as fs } from "node:fs";
import path from "node:path";
import { HIDDEN_DIRS, HIDDEN_DIR, LAYOUT } from "./layout.js";
import { userWorkspaceRoot } from "./host.js";
import { isInside } from "./resolve.js";

export type DoctorIssue = {
  code: "missing_root" | "missing_dir" | "not_dir" | "extra_hidden";
  path: string;
  detail: string;
};

export type DoctorReport = {
  userId: string;
  root: string;
  ok: boolean;
  issues: DoctorIssue[];
  repaired: string[];
  projects: string[];
};

async function exists(target: string): Promise<boolean> {
  try {
    await fs.lstat(target);
    return true;
  } catch {
    return false;
  }
}

/**
 * Check a user's workspace layout. Repair creates missing `.devspace/*` dirs.
 * Never deletes project folders or files.
 */
export async function doctor(
  userId: string,
  options: { repair?: boolean; root?: string } = {},
): Promise<DoctorReport> {
  const root = options.root ?? userWorkspaceRoot(userId);
  const issues: DoctorIssue[] = [];
  const repaired: string[] = [];
  const projects: string[] = [];

  if (!(await exists(root))) {
    if (options.repair) {
      await fs.mkdir(root, { recursive: true });
      repaired.push(root);
    } else {
      issues.push({ code: "missing_root", path: root, detail: "Workspace root is missing." });
    }
  }

  const hiddenRoot = path.join(root, HIDDEN_DIR);
  if (await exists(hiddenRoot)) {
    const st = await fs.lstat(hiddenRoot);
    if (!st.isDirectory()) {
      issues.push({ code: "not_dir", path: hiddenRoot, detail: ".devspace exists but is not a directory." });
    }
  } else if (options.repair) {
    await fs.mkdir(hiddenRoot, { recursive: true });
    repaired.push(LAYOUT.hidden);
  } else {
    issues.push({ code: "missing_dir", path: `${LAYOUT.hidden}`, detail: "Hidden DevSpace directory is missing." });
  }

  for (const rel of HIDDEN_DIRS) {
    const abs = path.join(root, ...rel.split("/"));
    if (!isInside(root, abs)) continue;
    if (!(await exists(abs))) {
      if (options.repair) {
        await fs.mkdir(abs, { recursive: true });
        repaired.push(rel);
      } else {
        issues.push({ code: "missing_dir", path: rel, detail: `Missing ${rel}.` });
      }
    } else {
      const st = await fs.lstat(abs);
      if (!st.isDirectory() && !st.isSymbolicLink()) {
        issues.push({ code: "not_dir", path: rel, detail: `${rel} is not a directory.` });
      }
    }
  }

  try {
    const dirents = await fs.readdir(root, { withFileTypes: true });
    for (const entry of dirents) {
      if (entry.name === HIDDEN_DIR) continue;
      if (entry.name.startsWith(".")) continue;
      if (entry.isDirectory()) projects.push(entry.name);
    }
    if (await exists(hiddenRoot)) {
      const hidden = await fs.readdir(hiddenRoot);
      const allowed = new Set(HIDDEN_DIRS.map((d) => d.slice(HIDDEN_DIR.length + 1)));
      for (const name of hidden) {
        if (!allowed.has(name) && name !== "cache") {
          issues.push({
            code: "extra_hidden",
            path: `${HIDDEN_DIR}/${name}`,
            detail: "Unexpected entry under .devspace (left in place).",
          });
        }
      }
    }
  } catch {
    // unmounted or unreadable
  }

  const blocking = issues.filter((issue) => issue.code !== "extra_hidden");
  return {
    userId,
    root,
    ok: blocking.length === 0,
    issues,
    repaired,
    projects,
  };
}
