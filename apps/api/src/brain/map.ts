import type {
  BrainDigest,
  BrainDigestSummary,
  BrainEventKind,
  BrainLogEntry,
  BrainMoneyRecord,
  BrainProject,
  BrainProjectDetail,
  BrainSource,
} from "@devspace/contracts";
import { journalFile, projectDailyFile, digestFile } from "@devspace/brain-kit";

export type ProjectRow = {
  id: string;
  slug: string;
  name: string;
  origin: string;
  workspace_project: string | null;
  status: string;
  overview: string;
  created_at: Date | string;
  updated_at: Date | string;
};

export type LogRow = {
  id: string;
  slug: string | null;
  day: Date | string;
  kind: string;
  source: string;
  body: string;
  metadata: Record<string, unknown> | string | null;
  created_at: Date | string;
};

export type MoneyRow = {
  id: string;
  slug: string | null;
  day: Date | string;
  direction: string;
  amount_minor: string | number;
  currency: string;
  category: string;
  note: string;
  created_at: Date | string;
};

export type DigestRow = {
  id: string;
  day: Date | string;
  markdown: string;
  summary: BrainDigestSummary | string;
  created_at: Date | string;
};

export function isoDay(value: Date | string): string {
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

export function isoTime(value: Date | string): string {
  return typeof value === "string" ? value : value.toISOString();
}

export function encodeCursor(updatedAt: string, id: string): string {
  return Buffer.from(JSON.stringify({ updatedAt, id }), "utf8").toString("base64url");
}

export function decodeCursor(cursor?: string): { updatedAt: string; id: string } | null {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { updatedAt?: string; id?: string };
    if (!parsed.updatedAt || !parsed.id) return null;
    return { updatedAt: parsed.updatedAt, id: parsed.id };
  } catch {
    return null;
  }
}

function metadataOf(value: LogRow["metadata"]): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return value;
}

export function toProject(row: ProjectRow): BrainProject {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    origin: row.origin === "auto" ? "auto" : "manual",
    workspaceProject: row.workspace_project,
    status: row.status,
    updatedAt: isoTime(row.updated_at),
  };
}

export function toProjectDetail(row: ProjectRow, extra?: { timeline?: string; decisions?: string }): BrainProjectDetail {
  return {
    ...toProject(row),
    overview: row.overview ?? "",
    timeline: extra?.timeline ?? "",
    decisions: extra?.decisions ?? "",
    createdAt: isoTime(row.created_at),
  };
}

export function toLog(row: LogRow): BrainLogEntry {
  const day = isoDay(row.day);
  return {
    id: row.id,
    projectSlug: row.slug,
    day,
    kind: row.kind as BrainEventKind,
    source: row.source as BrainSource,
    body: row.body,
    metadata: metadataOf(row.metadata),
    createdAt: isoTime(row.created_at),
    path: `/workspaces/${row.slug ? projectDailyFile(row.slug, day) : journalFile(day)}`,
  };
}

export function toMoney(row: MoneyRow): BrainMoneyRecord {
  return {
    id: row.id,
    projectSlug: row.slug,
    day: isoDay(row.day),
    direction: row.direction === "in" ? "in" : "out",
    amountMinor: Number(row.amount_minor),
    currency: row.currency,
    category: row.category,
    note: row.note,
    createdAt: isoTime(row.created_at),
  };
}

export function toDigest(row: DigestRow): BrainDigest {
  const day = isoDay(row.day);
  const summary =
    typeof row.summary === "string" ? (JSON.parse(row.summary) as BrainDigestSummary) : row.summary;
  return {
    id: row.id,
    day,
    markdown: row.markdown,
    summary,
    path: `/workspaces/${digestFile(day)}`,
    createdAt: isoTime(row.created_at),
  };
}
