import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { absInside, journalFile } from "./paths.js";
import { assertDay, utcWeekday } from "./slug.js";
import { emptyDaily } from "./templates.js";

function journalLinkLine(slug: string, day: string): string {
  return `- [${slug}](../${slug}/daily/${day}.md)\n`;
}

export async function ensureJournalLink(
  workspaceRoot: string,
  day: string,
  projectSlug: string | null | undefined,
): Promise<string> {
  const safeDay = assertDay(day);
  const relative = journalFile(safeDay);
  const abs = absInside(workspaceRoot, relative);
  let existing = "";
  try {
    existing = await readFile(abs, "utf8");
  } catch {
    existing = emptyDaily("Journal", safeDay, utcWeekday(safeDay));
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, existing, "utf8");
  }
  if (!projectSlug) return relative;
  const line = journalLinkLine(projectSlug, safeDay);
  if (existing.includes(`](../${projectSlug}/daily/${safeDay}.md)`)) return relative;
  const heading = "## Projects\n\n";
  let next: string;
  if (existing.includes("## Projects")) {
    next = existing.replace("## Projects\n\n", `## Projects\n\n${line}`);
  } else {
    const suffix = existing.endsWith("\n") ? existing : `${existing}\n`;
    next = `${suffix}\n## Projects\n\n${line}`;
  }
  await writeFile(abs, next, "utf8");
  return relative;
}
