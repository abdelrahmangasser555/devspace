import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { BRAIN_LIMITS } from "./limits.js";
import { ensureJournalLink } from "./journal.js";
import { absInside, digestFile, projectFile } from "./paths.js";
import { sanitiseText } from "./sanitise.js";
import { assertSlug } from "./slug.js";

const LIVING = new Set(["overview.md", "status.md", "timeline.md", "decisions.md", "README.md"]);

export function livingRelative(slug: string, file: "overview" | "status" | "timeline" | "decisions" | "readme"): string {
  const name = file === "readme" ? "README.md" : `${file}.md`;
  if (!LIVING.has(name)) throw new Error("not a living document");
  return projectFile(assertSlug(slug), name);
}

export async function writeLivingDocument(
  workspaceRoot: string,
  relative: string,
  contents: string,
): Promise<void> {
  const cleaned = sanitiseText(contents, BRAIN_LIMITS.maxDocumentBytes, "document");
  const abs = absInside(workspaceRoot, relative);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, cleaned.endsWith("\n") ? cleaned : `${cleaned}\n`, "utf8");
}

export async function writeDigestFile(workspaceRoot: string, day: string, markdown: string): Promise<string> {
  const relative = digestFile(day);
  const cleaned = sanitiseText(markdown, BRAIN_LIMITS.maxDocumentBytes * 4, "digest");
  const abs = absInside(workspaceRoot, relative);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, cleaned.endsWith("\n") ? cleaned : `${cleaned}\n`, "utf8");
  await ensureJournalLink(workspaceRoot, day, null);
  return relative;
}
