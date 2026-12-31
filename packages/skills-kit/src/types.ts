export const SKILL_SOURCE_FORMATS = [
  "skill_md",
  "skill_folder",
  "zip",
  "cursor_mdc",
  "agents_md",
  "codex_prompt",
  "json",
  "yaml",
] as const;

export type SkillSourceFormat = (typeof SKILL_SOURCE_FORMATS)[number];

export const SKILL_TARGET_FORMATS = [
  "skill_md",
  "cursor_mdc",
  "agents_md",
  "codex_prompt",
  "json",
  "yaml",
] as const;

export type SkillTargetFormat = (typeof SKILL_TARGET_FORMATS)[number];

export type SkillMetadata = {
  globs: string[];
  alwaysApply: boolean;
  whenToUse: string;
  tags: string[];
  category: string;
};

export type CanonicalSkill = {
  slug: string;
  name: string;
  description: string;
  body: string;
  files: Record<string, string>;
  sourceFormat: SkillSourceFormat;
  version: string;
  metadata: SkillMetadata;
};

export type SkillUpload = {
  filename?: string;
  content?: string;
  contentBytes?: Buffer;
  files?: Record<string, string>;
  sourceFormat?: SkillSourceFormat;
};

export type AdapterKind = "symlink" | "file";

export type SkillAdapter = {
  kind: AdapterKind;
  /** Path relative to the workspace root (`/workspaces`). */
  path: string;
  /** Relative symlink target, when kind is symlink. */
  target?: string;
  /** File contents, when kind is file. */
  contents?: string;
};

export class SkillError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SkillError";
  }
}

export function emptyMetadata(): SkillMetadata {
  return { globs: [], alwaysApply: false, whenToUse: "", tags: [], category: "general" };
}

export function canonicalFingerprint(skill: CanonicalSkill): {
  slug: string;
  name: string;
  description: string;
  body: string;
  files: Record<string, string>;
  version: string;
  metadata: SkillMetadata;
} {
  const files: Record<string, string> = {};
  for (const key of Object.keys(skill.files).sort()) files[key] = skill.files[key];
  return {
    slug: skill.slug,
    name: skill.name,
    description: skill.description,
    body: skill.body,
    files,
    version: skill.version,
    metadata: {
      globs: [...skill.metadata.globs],
      alwaysApply: skill.metadata.alwaysApply,
      whenToUse: skill.metadata.whenToUse,
      tags: [...skill.metadata.tags],
      category: skill.metadata.category,
    },
  };
}
