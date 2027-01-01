/** Skills library and marketplace. */

export const SKILL_VISIBILITIES = ["private", "public", "org"] as const;
export type SkillVisibility = (typeof SKILL_VISIBILITIES)[number];

export const SKILL_STATUSES = ["draft", "pending", "approved", "rejected"] as const;
export type SkillStatus = (typeof SKILL_STATUSES)[number];

export const SKILL_ORIGINS = ["curated", "upload", "org"] as const;
export type SkillOrigin = (typeof SKILL_ORIGINS)[number];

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

export type SkillMetadata = {
  globs: string[];
  alwaysApply: boolean;
  whenToUse: string;
  tags: string[];
  category: string;
};

export type SkillSummary = {
  id: string;
  slug: string;
  name: string;
  description: string;
  version: string;
  category: string;
  tags: string[];
  visibility: SkillVisibility;
  status: SkillStatus;
  origin: SkillOrigin;
  sourceFormat: SkillSourceFormat;
  ownerUserId: string | null;
  updatedAt: string;
};

export type SkillDetail = SkillSummary & {
  body: string;
  files: Record<string, string>;
  metadata: SkillMetadata;
  createdAt: string;
};

export type SkillInstall = {
  id: string;
  skillId: string;
  slug: string;
  version: string;
  installedAt: string;
  updatedAt: string;
};

export type SkillAdapter = {
  kind: "symlink" | "file";
  path: string;
  target?: string;
};

export type SkillListQuery = {
  q?: string;
  category?: string;
  cursor?: string;
  limit?: number;
  status?: SkillStatus;
  origin?: SkillOrigin;
  visibility?: SkillVisibility;
  ownerUserId?: string;
  /** Set by the API from the session. Not a client query parameter. */
  viewerCompanyId?: string | null;
};

export type SkillListResponse = {
  skills: SkillSummary[];
  nextCursor: string | null;
  total: number;
};

export type SkillDetailResponse = {
  skill: SkillDetail;
};

export type SkillInstallResponse = {
  install: SkillInstall;
  skill: SkillDetail;
  adapters: SkillAdapter[];
};

export type SkillInstalledListResponse = {
  skills: Array<SkillSummary & { install: SkillInstall }>;
};

export type SkillUploadRequest = {
  filename?: string;
  content?: string;
  zipBase64?: string;
  files?: Record<string, string>;
  sourceFormat?: SkillSourceFormat;
};

export type SkillRejectRequest = {
  reason?: string;
};

export type SkillOkResponse = {
  ok: true;
};

export type SkillPreviewFormats = {
  skill_md: string;
  cursor_mdc: string;
  agents_md: string;
  codex_prompt: string;
  json: string;
  yaml: string;
};

export type SkillPreviewResponse = {
  skill: {
    slug: string;
    name: string;
    description: string;
    version: string;
    body: string;
    files: Record<string, string>;
    metadata: SkillMetadata;
    sourceFormat: SkillSourceFormat;
  };
  formats: SkillPreviewFormats;
  adapters: SkillAdapter[];
};
