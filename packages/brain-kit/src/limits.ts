import { LAYOUT } from "@devspace/workspace";

export const BRAIN_LIMITS = {
  maxSlugLength: 63,
  maxNameLength: 80,
  maxStatusLength: 64,
  maxAppendBytes: 16 * 1024,
  maxDailyFileBytes: 256 * 1024,
  maxDocumentBytes: 64 * 1024,
  maxQueryBytes: 8 * 1024,
  maxProjectsPerUser: 100,
  maxAppendsPerMinute: 30,
  maxAppendsPerHour: 120,
  maxMoneyPerHour: 60,
  maxPageSize: 50,
  digestBatchSize: 200,
  /** Safety cap for one API invocation. The C4 pass criterion is still 30s wall for 10k users. */
  digestUserBudgetMs: 120_000,
} as const;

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

export const BRAIN_MONEY_DIRECTIONS = ["in", "out"] as const;

export const BRAIN_MONEY_CATEGORIES = [
  "business",
  "personal",
  "salary",
  "subscription",
  "installment",
  "income",
  "cost",
  "other",
] as const;

export const RESERVED_PROJECT_SLUGS = new Set([
  "journal",
  "digests",
  "finance",
  "daily",
  "readme",
  "agents",
  "linking",
]);

export const CANONICAL_BRAIN_DIR = LAYOUT.brain;
