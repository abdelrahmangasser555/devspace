import { SKILL_LIMITS } from "./limits.js";
import { emitFrontmatter, metadataFromFrontmatter, parseFrontmatter, stringField } from "./frontmatter.js";
import { assertHelperPath, sanitiseDescription, sanitiseName, sanitiseText } from "./sanitise.js";
import { emitSkillYaml, parseSkillYaml } from "./skill-yaml.js";
import { assertSlug, slugify } from "./slug.js";
import {
  canonicalFingerprint,
  emptyMetadata,
  SKILL_SOURCE_FORMATS,
  SkillError,
  type CanonicalSkill,
  type SkillSourceFormat,
  type SkillTargetFormat,
  type SkillUpload,
} from "./types.js";
import { unzipSkillArchive } from "./zip.js";

const SKILL_MD_NAMES = new Set(["skill.md", "SKILL.md"]);

function firstHeading(markdown: string): { title: string; rest: string } {
  const lines = markdown.replace(/^\uFEFF/, "").split("\n");
  let i = 0;
  while (i < lines.length && lines[i].trim() === "") i++;
  const heading = /^#\s+(.+)$/.exec(lines[i] ?? "");
  if (!heading) return { title: "", rest: markdown.trim() };
  i++;
  while (i < lines.length && lines[i].trim() === "") i++;
  return { title: heading[1].trim(), rest: lines.slice(i).join("\n").trim() };
}

function firstParagraph(markdown: string): { paragraph: string; rest: string } {
  const trimmed = markdown.trim();
  const match = trimmed.match(/^(.+?)(?:\n\n+|$)/s);
  const paragraph = (match?.[1] ?? trimmed).replace(/\n/g, " ").trim();
  const rest = trimmed.slice(paragraph.length).replace(/^\n+/, "").trim();
  return { paragraph, rest };
}

function helperFiles(files: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [raw, contents] of Object.entries(files)) {
    const name = raw.replace(/\\/g, "/");
    if (SKILL_MD_NAMES.has(name.split("/").pop() ?? "")) continue;
    const safe = assertHelperPath(name);
    let text = sanitiseText(contents, SKILL_LIMITS.maxFileBytes, safe);
    if (text.length > 0 && !text.endsWith("\n")) text += "\n";
    out[safe] = text;
  }
  if (Object.keys(out).length > SKILL_LIMITS.maxFiles - 1) {
    throw new SkillError("too_many_files", `A skill may contain at most ${SKILL_LIMITS.maxFiles} files.`);
  }
  return out;
}

function findSkillMd(files: Record<string, string>): { path: string; content: string } {
  const entries = Object.entries(files);
  const exact = entries.find(([name]) => name === "SKILL.md" || name.toLowerCase() === "skill.md");
  if (exact) return { path: exact[0], content: exact[1] };
  const nested = entries.find(([name]) => name.toLowerCase().endsWith("/skill.md"));
  if (nested) return { path: nested[0], content: nested[1] };
  throw new SkillError("missing_skill_md", "A skill folder must contain SKILL.md.");
}

function buildCanonical(partial: {
  slug?: string;
  name: string;
  description: string;
  body: string;
  files?: Record<string, string>;
  sourceFormat: SkillSourceFormat;
  version?: string;
  metadata?: CanonicalSkill["metadata"];
}): CanonicalSkill {
  const name = sanitiseName(partial.name);
  const description = sanitiseDescription(partial.description);
  const body = sanitiseText(partial.body, SKILL_LIMITS.maxBodyBytes, "body").replace(/\n+$/, "") + "\n";
  const slug = partial.slug ? assertSlug(partial.slug) : slugify(name);
  const metadata = { ...emptyMetadata(), ...(partial.metadata ?? {}) };
  return {
    slug,
    name,
    description,
    body,
    files: partial.files ?? {},
    sourceFormat: partial.sourceFormat,
    version: partial.version?.trim() || "1.0.0",
    metadata,
  };
}

function fromSkillMarkdown(content: string, files: Record<string, string>, sourceFormat: SkillSourceFormat): CanonicalSkill {
  const parsed = parseFrontmatter(content);
  const name = stringField(parsed.frontmatter, "name") || firstHeading(parsed.body).title;
  const description =
    stringField(parsed.frontmatter, "description") || firstParagraph(firstHeading(parsed.body).rest).paragraph;
  const version = stringField(parsed.frontmatter, "version");
  let body = parsed.body;
  if (!stringField(parsed.frontmatter, "name") && firstHeading(parsed.body).title) {
    body = firstHeading(parsed.body).rest;
  }
  return buildCanonical({
    slug: stringField(parsed.frontmatter, "name") ? slugify(stringField(parsed.frontmatter, "name")) : undefined,
    name: name || "untitled-skill",
    description: description || name || "Untitled skill",
    body,
    files: helperFiles(files),
    sourceFormat,
    version: version || undefined,
    metadata: metadataFromFrontmatter(parsed.frontmatter),
  });
}

function fromPlainMarkdown(content: string, sourceFormat: SkillSourceFormat, filename?: string): CanonicalSkill {
  const parsed = parseFrontmatter(content);
  const heading = firstHeading(parsed.body);
  const para = firstParagraph(heading.rest);
  const fallback = (filename ?? "untitled-skill").replace(/\.[^.]+$/, "");
  const name = stringField(parsed.frontmatter, "name") || heading.title || fallback;
  const description =
    stringField(parsed.frontmatter, "description") || para.paragraph || `Instructions from ${name}`;
  const body = heading.title ? para.rest : parsed.body;
  return buildCanonical({
    name,
    description,
    body: body || parsed.body,
    sourceFormat,
    version: stringField(parsed.frontmatter, "version") || undefined,
    metadata: metadataFromFrontmatter(parsed.frontmatter),
  });
}

function fromStructured(doc: {
  name?: string;
  slug?: string;
  description?: string;
  body?: string;
  version?: string;
  sourceFormat?: string;
  category?: string;
  whenToUse?: string;
  alwaysApply?: boolean;
  globs?: string[];
  tags?: string[];
  files?: Record<string, string>;
}, sourceFormat: SkillSourceFormat): CanonicalSkill {
  const metadata = emptyMetadata();
  if (doc.category) metadata.category = doc.category;
  if (doc.whenToUse) metadata.whenToUse = doc.whenToUse;
  if (typeof doc.alwaysApply === "boolean") metadata.alwaysApply = doc.alwaysApply;
  if (Array.isArray(doc.globs)) metadata.globs = doc.globs.map(String);
  if (Array.isArray(doc.tags)) metadata.tags = doc.tags.map(String);
  return buildCanonical({
    slug: doc.slug ? slugify(doc.slug) : undefined,
    name: doc.name || "untitled-skill",
    description: doc.description || doc.name || "Untitled skill",
    body: doc.body || "",
    files: helperFiles(doc.files ?? {}),
    sourceFormat,
    version: doc.version,
    metadata,
  });
}

export function detectFormat(upload: SkillUpload): SkillSourceFormat {
  if (upload.sourceFormat && (SKILL_SOURCE_FORMATS as readonly string[]).includes(upload.sourceFormat)) {
    return upload.sourceFormat;
  }
  const name = (upload.filename ?? "").toLowerCase();
  const bytes = upload.contentBytes;
  if (bytes && bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)) {
    return "zip";
  }
  if (name.endsWith(".zip")) return "zip";
  if (upload.files && Object.keys(upload.files).length > 0) return "skill_folder";
  if (name.endsWith(".mdc")) return "cursor_mdc";
  if (name.endsWith(".json")) return "json";
  if (name.endsWith(".yaml") || name.endsWith(".yml")) return "yaml";
  if (name === "agents.md" || name.endsWith("/agents.md")) return "agents_md";
  const content = upload.content ?? "";
  if (content.startsWith("{") || content.trim().startsWith("{")) return "json";
  if (/^name:\s/m.test(content) && /^body:\s/m.test(content) && !content.startsWith("---\n")) return "yaml";
  if (content.startsWith("---") && /^(name|description|alwaysApply|globs|always-apply):/m.test(content)) {
    if (/alwaysApply|globs:/.test(content) && name.endsWith(".mdc")) return "cursor_mdc";
    if (/alwaysApply|globs:/.test(content) && !/name:/.test(content.split("---")[1] ?? "")) return "cursor_mdc";
    return "skill_md";
  }
  if (name.includes("prompt") || name.startsWith("codex")) return "codex_prompt";
  return "agents_md";
}

export function parseSkill(upload: SkillUpload): CanonicalSkill {
  const format = detectFormat(upload);
  if (format === "zip") {
    const bytes = upload.contentBytes ?? (upload.content ? Buffer.from(upload.content, "base64") : null);
    if (!bytes) throw new SkillError("invalid_zip", "A zip upload needs file bytes.");
    const files = unzipSkillArchive(bytes);
    return parseSkill({ files, sourceFormat: "skill_folder", filename: upload.filename });
  }
  if (format === "skill_folder") {
    const files = { ...(upload.files ?? {}) };
    if (upload.content && !Object.keys(files).some((name) => name.toLowerCase().endsWith("skill.md"))) {
      files["SKILL.md"] = upload.content;
    }
    const skillMd = findSkillMd(files);
    const rest: Record<string, string> = { ...files };
    delete rest[skillMd.path];
    const prefix = skillMd.path.toLowerCase().endsWith("skill.md")
      ? skillMd.path.slice(0, Math.max(0, skillMd.path.lastIndexOf("/")))
      : "";
    const rel: Record<string, string> = {};
    for (const [key, value] of Object.entries(rest)) {
      let name = key;
      if (prefix && name.startsWith(`${prefix}/`)) name = name.slice(prefix.length + 1);
      rel[name] = value;
    }
    return fromSkillMarkdown(skillMd.content, rel, "skill_folder");
  }
  const content = upload.content ?? "";
  if (!content) throw new SkillError("empty_skill", "The upload was empty.");
  if (format === "skill_md") return fromSkillMarkdown(content, {}, "skill_md");
  if (format === "cursor_mdc") {
    const parsed = parseFrontmatter(content);
    const heading = firstHeading(parsed.body);
    const name = stringField(parsed.frontmatter, "name") || heading.title || (upload.filename ?? "cursor-rule").replace(/\.mdc$/, "");
    const description = stringField(parsed.frontmatter, "description") || firstParagraph(heading.rest).paragraph || name;
    const body = heading.title && !stringField(parsed.frontmatter, "name") ? heading.rest : parsed.body;
    return buildCanonical({
      name,
      description,
      body,
      sourceFormat: "cursor_mdc",
      metadata: metadataFromFrontmatter(parsed.frontmatter),
    });
  }
  if (format === "json") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new SkillError("invalid_json", "The JSON skill could not be parsed.");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new SkillError("invalid_json", "The JSON skill must be an object.");
    }
    return fromStructured(parsed as SkillYamlDocLike, "json");
  }
  if (format === "yaml") return fromStructured(parseSkillYaml(content), "yaml");
  if (format === "codex_prompt") return fromPlainMarkdown(content, "codex_prompt", upload.filename);
  return fromPlainMarkdown(content, "agents_md", upload.filename ?? "AGENTS.md");
}

type SkillYamlDocLike = Parameters<typeof fromStructured>[0];

export function emitSkill(skill: CanonicalSkill, format: SkillTargetFormat): string {
  const fields: Record<string, string | boolean | string[]> = {
    name: skill.slug,
    description: skill.description,
  };
  if (skill.version && skill.version !== "1.0.0") fields.version = skill.version;
  if (skill.metadata.whenToUse) fields.when_to_use = skill.metadata.whenToUse;
  if (skill.metadata.category && skill.metadata.category !== "general") fields.category = skill.metadata.category;
  if (skill.metadata.tags.length) fields.tags = skill.metadata.tags;
  if (skill.metadata.globs.length) fields.globs = skill.metadata.globs;
  if (skill.metadata.alwaysApply) fields.alwaysApply = true;
  if (format === "skill_md") {
    return emitFrontmatter(fields, skill.body);
  }
  if (format === "cursor_mdc") {
    const mdc: Record<string, string | boolean | string[]> = {
      name: skill.slug,
      description: skill.description,
      alwaysApply: skill.metadata.alwaysApply,
    };
    if (skill.metadata.globs.length) mdc.globs = skill.metadata.globs;
    return emitFrontmatter(mdc, skill.body);
  }
  if (format === "agents_md") {
    return `# ${skill.name}\n\n${skill.description}\n\n${skill.body.replace(/^\n+/, "")}`;
  }
  if (format === "codex_prompt") {
    return `# ${skill.name}\n\n${skill.description}\n\n${skill.body.replace(/^\n+/, "")}`;
  }
  if (format === "json") {
    return `${JSON.stringify(
      {
        name: skill.name,
        slug: skill.slug,
        description: skill.description,
        body: skill.body.replace(/\n+$/, ""),
        version: skill.version,
        sourceFormat: skill.sourceFormat,
        category: skill.metadata.category,
        whenToUse: skill.metadata.whenToUse,
        alwaysApply: skill.metadata.alwaysApply,
        globs: skill.metadata.globs,
        tags: skill.metadata.tags,
        files: skill.files,
      },
      null,
      2,
    )}\n`;
  }
  return emitSkillYaml({
    name: skill.name,
    slug: skill.slug,
    description: skill.description,
    body: skill.body.replace(/\n+$/, ""),
    version: skill.version,
    sourceFormat: skill.sourceFormat,
    category: skill.metadata.category,
    whenToUse: skill.metadata.whenToUse,
    alwaysApply: skill.metadata.alwaysApply,
    globs: skill.metadata.globs,
    tags: skill.metadata.tags,
    files: skill.files,
  });
}

export function emitSkillFolder(skill: CanonicalSkill): Record<string, string> {
  return { "SKILL.md": emitSkill(skill, "skill_md"), ...skill.files };
}

export function roundTrip(skill: CanonicalSkill, format: SkillTargetFormat): CanonicalSkill {
  const emitted = emitSkill(skill, format);
  const filename =
    format === "cursor_mdc" ? `${skill.slug}.mdc` : format === "json" ? `${skill.slug}.json` : format === "yaml" ? `${skill.slug}.yaml` : format === "agents_md" ? "AGENTS.md" : format === "codex_prompt" ? `${skill.slug}.md` : "SKILL.md";
  const parsed = parseSkill({ content: emitted, filename, sourceFormat: format === "cursor_mdc" ? "cursor_mdc" : format === "json" ? "json" : format === "yaml" ? "yaml" : format === "agents_md" ? "agents_md" : format === "codex_prompt" ? "codex_prompt" : "skill_md" });
  if (Object.keys(skill.files).length && (format === "json" || format === "yaml")) return parsed;
  return { ...parsed, files: skill.files, metadata: { ...parsed.metadata, globs: skill.metadata.globs.length ? parsed.metadata.globs : skill.metadata.globs, alwaysApply: format === "cursor_mdc" ? parsed.metadata.alwaysApply : skill.metadata.alwaysApply } };
}

export { canonicalFingerprint };
