/** Personal brain: markdown knowledge base, daily logs, money, and digests. */

export const BRAIN_EVENT_KINDS = [
  "project_created",
  "g3_session",
  "pr_opened",
  "pr_merged",
  "commit",
  "task",
  "harness",
  "money",
  "note",
] as const;
export type BrainEventKind = (typeof BRAIN_EVENT_KINDS)[number];

export const BRAIN_SOURCES = ["system", "agent", "user"] as const;
export type BrainSource = (typeof BRAIN_SOURCES)[number];

export const BRAIN_PROJECT_ORIGINS = ["auto", "manual"] as const;
export type BrainProjectOrigin = (typeof BRAIN_PROJECT_ORIGINS)[number];

export const BRAIN_MONEY_DIRECTIONS = ["in", "out"] as const;
export type BrainMoneyDirection = (typeof BRAIN_MONEY_DIRECTIONS)[number];

export type BrainAdapter = {
  kind: "symlink" | "file";
  path: string;
  target?: string;
};

export type BrainOverview = {
  userId: string;
  name: string;
  path: string;
  projectCount: number;
  latestDigestDay: string | null;
  adapters: BrainAdapter[];
};

export type BrainOverviewResponse = {
  brain: BrainOverview;
  adapters?: BrainAdapter[];
};

export type BrainTreeNode = {
  name: string;
  path: string;
  kind: "file" | "dir";
  children?: BrainTreeNode[];
};

export type BrainTreeResponse = {
  tree: BrainTreeNode[];
};

export type BrainFileResponse = {
  path: string;
  content: string;
};

export type BrainProject = {
  id: string;
  slug: string;
  name: string;
  origin: BrainProjectOrigin;
  workspaceProject: string | null;
  status: string;
  updatedAt: string;
};

export type BrainProjectDetail = BrainProject & {
  overview: string;
  timeline: string;
  decisions: string;
  createdAt: string;
};

export type BrainProjectListResponse = {
  projects: BrainProject[];
  nextCursor: string | null;
  total: number;
};

export type BrainProjectDetailResponse = {
  project: BrainProjectDetail;
};

export type BrainCreateProjectRequest = {
  name: string;
  slug?: string;
  origin?: BrainProjectOrigin;
};

export type BrainUpdateProjectRequest = {
  name?: string;
  status?: string;
  overview?: string;
  timeline?: string;
  decisions?: string;
};

export type BrainLogEntry = {
  id: string;
  projectSlug: string | null;
  day: string;
  kind: BrainEventKind;
  source: BrainSource;
  body: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  path: string;
};

export type BrainLogListResponse = {
  entries: BrainLogEntry[];
  nextCursor: string | null;
  total: number;
};

export type BrainAppendLogRequest = {
  project?: string | null;
  day?: string;
  kind: BrainEventKind | string;
  body: string;
  metadata?: Record<string, unknown>;
  idempotencyKey?: string;
  source?: BrainSource;
};

export type BrainAppendLogResponse = {
  entry: BrainLogEntry;
  path: string;
};

export type BrainSearchHit = {
  kind: "project" | "log";
  id: string;
  projectSlug: string | null;
  day: string | null;
  title: string;
  snippet: string;
  path: string;
};

export type BrainSearchResponse = {
  hits: BrainSearchHit[];
  nextCursor: string | null;
  total: number;
};

export type BrainMoneyRecord = {
  id: string;
  projectSlug: string | null;
  day: string;
  direction: BrainMoneyDirection;
  amountMinor: number;
  currency: string;
  category: string;
  note: string;
  createdAt: string;
};

export type BrainMoneyListResponse = {
  records: BrainMoneyRecord[];
  nextCursor: string | null;
  total: number;
};

export type BrainRecordMoneyRequest = {
  project?: string | null;
  day?: string;
  direction: BrainMoneyDirection;
  amountMinor: number;
  currency?: string;
  category: string;
  note?: string;
};

export type BrainMoneyResponse = {
  record: BrainMoneyRecord;
};

export type BrainDigestSummary = {
  prs: number;
  workItems: number;
  moneyInMinor: number;
  moneyOutMinor: number;
  next: string[];
};

export type BrainDigest = {
  id: string;
  day: string;
  markdown: string;
  summary: BrainDigestSummary;
  path: string;
  createdAt: string;
};

export type BrainDigestListResponse = {
  digests: BrainDigest[];
  nextCursor: string | null;
  total: number;
};

export type BrainDigestResponse = {
  digest: BrainDigest;
};

export type BrainJournalResponse = {
  day: string;
  markdown: string;
  path: string;
};

export type BrainReindexResponse = {
  projects: number;
  logs: number;
  money: number;
};

export type BrainDigestRun = {
  id: string;
  day: string;
  status: "running" | "completed" | "failed";
  cursorUserId: string | null;
  processed: number;
  startedAt: string;
  finishedAt: string | null;
};

export type BrainDigestRunResponse = {
  run: BrainDigestRun;
};

export type BrainDigestRunRequest = {
  day?: string;
  resume?: boolean;
};

export type BrainListQuery = {
  q?: string;
  project?: string;
  day?: string;
  kind?: string;
  cursor?: string;
  limit?: number;
};
