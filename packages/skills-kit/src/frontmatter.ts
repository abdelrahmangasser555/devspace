import { emptyMetadata, type SkillMetadata } from "./types.js";

export type Frontmatter = Record<string, string | boolean | string[]>;

export type ParsedMarkdown = {
  frontmatter: Frontmatter;
  body: string;
};

function parseScalar(raw: string): string | boolean {
  const value = raw.trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  const lower = value.toLowerCase();
  if (["true", "yes", "on", "1"].includes(lower)) return true;
  if (["false", "no", "off", "0"].includes(lower)) return false;
  return value;
}

function parseList(value: string): string[] | null {
  const trimmed = value.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(",").map((item) => {
      const parsed = parseScalar(item);
      return typeof parsed === "string" ? parsed : String(parsed);
    });
  }
  return null;
}

/** Small key/value frontmatter reader. Not a YAML library — no tags, anchors, or nested maps. */
export function parseFrontmatter(text: string): ParsedMarkdown {
  const normalised = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!normalised.startsWith("---\n") && normalised !== "---") return { frontmatter: {}, body: normalised };
  const end = normalised.indexOf("\n---", 4);
  if (end === -1) return { frontmatter: {}, body: normalised };
  const raw = normalised.slice(4, end);
  let body = normalised.slice(end + 4);
  if (body.startsWith("\n")) body = body.slice(1);
  const frontmatter: Frontmatter = {};
  let pendingKey: string | null = null;
  const pendingList: string[] = [];
  const flushList = () => {
    if (pendingKey) {
      frontmatter[pendingKey] = [...pendingList];
      pendingKey = null;
      pendingList.length = 0;
    }
  };
  for (const line of raw.split("\n")) {
    if (/^\s+-\s+/.test(line) && pendingKey) {
      pendingList.push(String(parseScalar(line.replace(/^\s+-\s+/, ""))));
      continue;
    }
    flushList();
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1];
    const rest = match[2];
    if (rest === "" || rest === "|" || rest === ">") {
      pendingKey = key;
      continue;
    }
    const list = parseList(rest);
    frontmatter[key] = list ?? parseScalar(rest);
  }
  flushList();
  return { frontmatter, body };
}

export function emitFrontmatter(fields: Frontmatter, body: string): string {
  const lines = ["---"];
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      lines.push(`${key}:`);
      for (const item of value) lines.push(`  - ${JSON.stringify(item)}`);
    } else if (typeof value === "boolean") {
      lines.push(`${key}: ${value ? "true" : "false"}`);
    } else if (/[:#\n]/.test(value) || value !== value.trim()) {
      lines.push(`${key}: ${JSON.stringify(value)}`);
    } else {
      lines.push(`${key}: ${value}`);
    }
  }
  lines.push("---", body.replace(/^\n+/, "").replace(/\n+$/, "") + "\n");
  return lines.join("\n");
}

export function metadataFromFrontmatter(frontmatter: Frontmatter): SkillMetadata {
  const meta = emptyMetadata();
  const globs = frontmatter.globs;
  if (Array.isArray(globs)) meta.globs = globs.map(String).filter(Boolean);
  else if (typeof globs === "string" && globs.trim()) {
    meta.globs = globs.split(",").map((item) => item.trim()).filter(Boolean);
  }
  if (typeof frontmatter.alwaysApply === "boolean") meta.alwaysApply = frontmatter.alwaysApply;
  if (typeof frontmatter["always-apply"] === "boolean") meta.alwaysApply = frontmatter["always-apply"];
  const when = frontmatter.when_to_use ?? frontmatter.whenToUse;
  if (typeof when === "string") meta.whenToUse = when;
  const tags = frontmatter.tags;
  if (Array.isArray(tags)) meta.tags = tags.map(String);
  else if (typeof tags === "string" && tags.trim()) meta.tags = tags.split(",").map((item) => item.trim()).filter(Boolean);
  if (typeof frontmatter.category === "string" && frontmatter.category.trim()) meta.category = frontmatter.category.trim();
  return meta;
}

export function stringField(frontmatter: Frontmatter, ...keys: string[]): string {
  for (const key of keys) {
    const value = frontmatter[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}
