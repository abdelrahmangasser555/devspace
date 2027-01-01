import type {
  SkillAdapter,
  SkillDetail,
  SkillInstall,
  SkillMetadata,
  SkillOrigin,
  SkillSourceFormat,
  SkillStatus,
  SkillSummary,
  SkillVisibility,
} from "@devspace/contracts";
import { emptyMetadata, type CanonicalSkill } from "@devspace/skills-kit";

export type CatalogueRow = {
  id: string;
  slug: string;
  name: string;
  description: string;
  body: string;
  files: Record<string, string> | string;
  source_format: string;
  version: string;
  category: string;
  tags: string[] | null;
  metadata: SkillMetadata | string | null;
  visibility: string;
  status: string;
  origin: string;
  owner_user_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  company_id?: string | null;
  org_auto_install?: boolean;
};

export type InstallRow = {
  id: string;
  skill_id: string;
  slug: string;
  version: string;
  installed_at: Date | string;
  updated_at: Date | string;
};

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function filesOf(row: CatalogueRow): Record<string, string> {
  if (!row.files) return {};
  if (typeof row.files === "string") {
    try {
      return JSON.parse(row.files) as Record<string, string>;
    } catch {
      return {};
    }
  }
  return row.files;
}

function metadataOf(row: CatalogueRow): SkillMetadata {
  const raw = row.metadata;
  if (!raw) return { ...emptyMetadata(), category: row.category, tags: row.tags ?? [] };
  const parsed = typeof raw === "string" ? (JSON.parse(raw) as SkillMetadata) : raw;
  return {
    globs: parsed.globs ?? [],
    alwaysApply: Boolean(parsed.alwaysApply),
    whenToUse: parsed.whenToUse ?? "",
    tags: parsed.tags ?? row.tags ?? [],
    category: parsed.category || row.category || "general",
  };
}

export function toSummary(row: CatalogueRow): SkillSummary {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    version: row.version,
    category: row.category,
    tags: row.tags ?? [],
    visibility: row.visibility as SkillVisibility,
    status: row.status as SkillStatus,
    origin: row.origin as SkillOrigin,
    sourceFormat: row.source_format as SkillSourceFormat,
    ownerUserId: row.owner_user_id,
    updatedAt: iso(row.updated_at),
  };
}

export function toDetail(row: CatalogueRow): SkillDetail {
  return {
    ...toSummary(row),
    body: row.body,
    files: filesOf(row),
    metadata: metadataOf(row),
    createdAt: iso(row.created_at),
  };
}

export function toInstall(row: InstallRow): SkillInstall {
  return {
    id: row.id,
    skillId: row.skill_id,
    slug: row.slug,
    version: row.version,
    installedAt: iso(row.installed_at),
    updatedAt: iso(row.updated_at),
  };
}

export function canonicalFromRow(row: CatalogueRow): CanonicalSkill {
  const metadata = metadataOf(row);
  return {
    slug: row.slug,
    name: row.name,
    description: row.description,
    body: row.body,
    files: filesOf(row),
    sourceFormat: row.source_format as CanonicalSkill["sourceFormat"],
    version: row.version,
    metadata,
  };
}

export function encodeCursor(updatedAt: string, id: string): string {
  return Buffer.from(`${updatedAt}|${id}`, "utf8").toString("base64url");
}

export function decodeCursor(cursor: string | undefined): { updatedAt: string; id: string } | null {
  if (!cursor) return null;
  try {
    const raw = Buffer.from(cursor, "base64url").toString("utf8");
    const split = raw.indexOf("|");
    if (split <= 0) return null;
    return { updatedAt: raw.slice(0, split), id: raw.slice(split + 1) };
  } catch {
    return null;
  }
}

export function publicAdapters(adapters: Array<{ kind: string; path: string; target?: string; contents?: string }>): SkillAdapter[] {
  return adapters.map((adapter) => ({
    kind: adapter.kind as SkillAdapter["kind"],
    path: adapter.path,
    ...(adapter.target ? { target: adapter.target } : {}),
  }));
}
