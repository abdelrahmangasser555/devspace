import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { CANONICAL_BRAIN_DIR } from "./limits.js";
import { absInside } from "./paths.js";

const LINK = /\]\(([^)]+)\)/g;

export type BrokenLink = {
  file: string;
  href: string;
  reason: string;
};

function isExternal(href: string): boolean {
  return /^(https?:|mailto:|#[^/])/.test(href);
}

export async function checkBrainLinks(workspaceRoot: string): Promise<BrokenLink[]> {
  const root = absInside(workspaceRoot, CANONICAL_BRAIN_DIR);
  const files = await listMarkdown(root, "");
  const broken: BrokenLink[] = [];
  for (const relative of files) {
    const abs = path.join(root, ...relative.split("/"));
    const text = await readFile(abs, "utf8");
    const dir = path.posix.dirname(relative);
    for (const match of text.matchAll(LINK)) {
      const raw = match[1].trim();
      const href = raw.split(/\s+/)[0]?.replace(/^<|>$/g, "") ?? "";
      if (!href || isExternal(href) || href.startsWith("#")) continue;
      const [filePart, hash] = href.split("#");
      void hash;
      if (!filePart) continue;
      if (filePart.includes("\0") || filePart.startsWith("/") || /^[a-zA-Z]:/.test(filePart)) {
        broken.push({ file: relative, href, reason: "absolute or unsafe" });
        continue;
      }
      const resolved = path.posix.normalize(dir === "." ? filePart : path.posix.join(dir, filePart));
      if (resolved.startsWith("..")) {
        broken.push({ file: relative, href, reason: "escapes the brain" });
        continue;
      }
      const target = path.join(root, ...resolved.split("/"));
      try {
        await stat(target);
      } catch {
        broken.push({ file: relative, href, reason: "missing" });
      }
    }
  }
  return broken;
}

async function listMarkdown(abs: string, relative: string): Promise<string[]> {
  let names: string[] = [];
  try {
    names = await readdir(abs);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const name of names) {
    if (name.startsWith(".")) continue;
    const childAbs = path.join(abs, name);
    const childRel = relative ? `${relative}/${name}` : name;
    const st = await stat(childAbs);
    if (st.isDirectory()) out.push(...(await listMarkdown(childAbs, childRel)));
    else if (name.endsWith(".md")) out.push(childRel);
  }
  return out;
}
