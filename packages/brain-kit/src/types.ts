import type { BRAIN_EVENT_KINDS, BRAIN_MONEY_CATEGORIES, BRAIN_MONEY_DIRECTIONS } from "./limits.js";

export type BrainEventKind = (typeof BRAIN_EVENT_KINDS)[number];
export type BrainMoneyDirection = (typeof BRAIN_MONEY_DIRECTIONS)[number];
export type BrainMoneyCategory = (typeof BRAIN_MONEY_CATEGORIES)[number];
export type BrainSource = "system" | "agent" | "user";
export type BrainProjectOrigin = "auto" | "manual";

export class BrainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = "BrainError";
  }
}

export type BrainAdapter = {
  kind: "symlink" | "file";
  path: string;
  target?: string;
  contents?: string;
};

export type BrainOwner = {
  userId: string;
  name: string;
};

export type BrainProjectInput = {
  slug: string;
  name: string;
  origin: BrainProjectOrigin;
  workspaceProject?: string | null;
};

export type BrainLogInput = {
  projectSlug?: string | null;
  day: string;
  kind: BrainEventKind;
  source: BrainSource;
  body: string;
  metadata?: Record<string, unknown>;
};

export type BrainMoneyInput = {
  projectSlug?: string | null;
  day: string;
  direction: BrainMoneyDirection;
  amountMinor: number;
  currency: string;
  category: string;
  note: string;
};

export type DigestSummary = {
  prs: number;
  workItems: number;
  moneyInMinor: number;
  moneyOutMinor: number;
  next: string[];
};

export type DigestInput = {
  ownerName: string;
  day: string;
  weekday: string;
  projects: Array<{
    slug: string;
    name: string;
    logs: Array<{ kind: string; body: string }>;
    money: Array<{ direction: BrainMoneyDirection; amountMinor: number; currency: string; category: string; note: string }>;
    next: string[];
  }>;
};

export type BrainTreeNode = {
  name: string;
  path: string;
  kind: "file" | "dir";
  children?: BrainTreeNode[];
};
