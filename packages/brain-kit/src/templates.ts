import type { BrainOwner, BrainProjectInput } from "./types.js";

export function rootReadme(owner: BrainOwner, projects: BrainProjectInput[]): string {
  const rows =
    projects.length === 0
      ? "_No projects yet. Create or clone a project in DevSpace, or add one here._"
      : [
          "| Project | Status | Folder |",
          "|---|---|---|",
          ...projects.map((p) => `| [${p.name}](${p.slug}/README.md) | active | [${p.slug}/](${p.slug}/) |`),
        ].join("\n");
  return `# ${owner.name}'s brain

Markdown knowledge base for **${owner.name}**. This folder is the single source of truth for projects, daily work, and money. Agents read [AGENTS.md](AGENTS.md). Linking rules: [LINKING.md](LINKING.md). Overall money: [finance.md](finance.md).

## Projects

${rows}

## Journal

One note per day that links every project's daily log: [journal/](journal/README.md).

## Digests

Once a day DevSpace writes a short summary for the assistant and the desktop: [digests/](digests/README.md).
`;
}

export function rootAgents(owner: BrainOwner): string {
  return `# Agents — ${owner.name}'s brain

This folder is **${owner.name}**'s DevSpace brain. It is **markdown only**. Humans and AI agents (G3 Code, Devsist, Cursor, Codex) update these files. Never add application code here.

Canonical path (from \`/workspaces\`): \`.devspace/brain/\`. Adapter symlinks: \`.agents/brain\` and \`.claude/brain\`.

## Update rules

1. **Single source of truth.** Each fact lives in exactly one place; everywhere else uses a relative link. See [LINKING.md](LINKING.md).
2. **Daily logs are append-only.** \`<project>/daily/YYYY-MM-DD.md\` and \`journal/YYYY-MM-DD.md\` only gain new entries. Do not rewrite history. Use MCP \`brain_append_log\` or the API; a rewrite is rejected.
3. **Living documents may be updated.** \`overview.md\`, \`status.md\`, \`timeline.md\`, \`decisions.md\`, and finance files are the current picture, not a log.
4. **Secrets.** Never commit passwords, tokens, keys, or bank account numbers.
5. **Dates.** \`YYYY-MM-DD\` (UTC unless the user later sets a timezone).
6. **Estimates.** Label **(estimate)** when not verified.
7. **Never fabricate** numbers, names, or dates. Write **Unknown** when missing.
8. **Do not delete files** without the owner's OK.

## How to read

- Start at [README.md](README.md) for the project index.
- Open a project folder for overview, status, timeline, decisions, finance, and daily logs.
- Today's roll-up is [journal/](journal/README.md). The assistant digest is [digests/](digests/README.md).

## How to write

- Finished work (PRs, commits, G3 Code sessions, tasks): append to that project's \`daily/YYYY-MM-DD.md\`. The journal gains a link automatically.
- Money in or out: \`brain_record_money\` (or edit \`finance.md\` / \`<project>/finance/\`) — one fact, one home.
- New project: created automatically when the user creates or clones a project in DevSpace, or with \`brain_update_project\` / \`POST /v1/brain/projects\`.
`;
}

export function linkingDoc(): string {
  return `# Linking convention

This brain is a graph of facts. **One fact, one home.** Everywhere else uses relative links.

## Relative paths

Use standard Markdown relative links to files that exist. Examples of the shape (not live links until that project exists):

- Project overview: \`<slug>/overview.md\`
- Today's journal: \`journal/YYYY-MM-DD.md\`
- Project income ledger: \`<slug>/finance/income.md\`

Real links in this folder always point at files that are here: [README.md](README.md), [AGENTS.md](AGENTS.md), [finance.md](finance.md), [journal](journal/README.md), [digests](digests/README.md).

## Rules

| Rule | Detail |
|------|--------|
| No duplicate facts | If a number lives in finance, link to it — do not copy the amount into \`status.md\` without a link. |
| Summaries link outward | Journal and digest entries link to the project daily file that owns the detail. |
| Cross-project | Link; do not restate shared expenses. |
| External URLs | PRs and commits: link once in the daily note, then reference that note elsewhere. |
`;
}

export function financeDoc(owner: BrainOwner): string {
  return `# Cash flow — ${owner.name}

Canonical home for the current overall position. Project revenue and costs stay in each project's \`finance/\` folder; this file links to them.

## Current position {#current-position}

| Date | Balance | Note |
|------|---------|------|
| | Unknown | Add the first ledger row. |

## Ledger {#ledger}

Newest at the bottom. Add a row for every major in/out.

| Date | In/Out | Amount | Category | Source / what | Link |
|------|--------|--------|----------|---------------|------|

Category is one of: business · personal · salary · subscription · installment · income · cost · other.
`;
}

export function journalIndex(): string {
  return `# Journal

One file per day. Each day links every project's daily log for that date.

Files: \`journal/YYYY-MM-DD.md\`.
`;
}

export function digestIndex(): string {
  return `# Digests

Once a day DevSpace writes a short summary (PRs, work done, money, what is next) that links to that day's [journal](../journal/README.md).

Files: \`digests/YYYY-MM-DD.md\`. The assistant (Devsist) and the desktop read these through the API.
`;
}

export function projectReadme(project: BrainProjectInput): string {
  return `# ${project.name}

| | |
|---|---|
| Slug | \`${project.slug}\` |
| Origin | ${project.origin} |
| Workspace | ${project.workspaceProject ? `\`${project.workspaceProject}\`` : "—"} |

- [Overview](overview.md)
- [Status](status.md)
- [Timeline](timeline.md)
- [Decisions](decisions.md)
- [Finance](finance/README.md)
- [Daily logs](daily/README.md)
`;
}

export function projectOverview(project: BrainProjectInput): string {
  return `# Overview — ${project.name}

What this project is, who it is for, and why it exists.

_Unknown — fill this in._
`;
}

export function projectStatus(project: BrainProjectInput): string {
  return `# Status — ${project.name}

## Now {#now}

_Unknown._

## Next {#next}

- _Unknown._
`;
}

export function projectTimeline(project: BrainProjectInput): string {
  return `# Timeline — ${project.name}

Newest at the bottom. Link daily notes rather than copying them.

| Date | What |
|------|------|
`;
}

export function projectDecisions(project: BrainProjectInput): string {
  return `# Decisions — ${project.name}

| Date | Decision | Why |
|------|----------|-----|
`;
}

export function projectFinanceIndex(project: BrainProjectInput): string {
  return `# Finance — ${project.name}

- [Income](income.md)
- [Costs](costs.md)
- [Projections](projections.md)

Numbers live in those files. Status and overview link here; they do not copy amounts.
`;
}

export function projectFinanceIncome(project: BrainProjectInput): string {
  return `# Income — ${project.name}

| Date | Amount | Source | Note |
|------|--------|--------|------|
`;
}

export function projectFinanceCosts(project: BrainProjectInput): string {
  return `# Costs — ${project.name}

| Date | Amount | What | Note |
|------|--------|------|------|
`;
}

export function projectFinanceProjections(project: BrainProjectInput): string {
  return `# Projections — ${project.name}

| Period | Expected in | Expected out | Note |
|--------|-------------|--------------|------|
`;
}

export function projectDailyIndex(project: BrainProjectInput): string {
  return `# Daily logs — ${project.name}

Append-only. One file per day: \`daily/YYYY-MM-DD.md\`.
`;
}

export function emptyDaily(title: string, day: string, weekday: string): string {
  return `# ${title} — ${day} (${weekday})

## Summary {#summary}

No recorded activity.

`;
}

export function cursorBrainRule(): string {
  return `---
description: DevSpace personal brain — project notes, daily logs, and money. Read AGENTS.md before updating.
globs:
alwaysApply: true
---
The user's DevSpace brain lives at \`/workspaces/.devspace/brain/\` (also \`.agents/brain\` and \`.claude/brain\`).

Read \`AGENTS.md\` in that folder before editing. Daily logs under \`*/daily/YYYY-MM-DD.md\` and \`journal/YYYY-MM-DD.md\` are append-only. Prefer the MCP tools \`brain_read\`, \`brain_search\`, \`brain_append_log\`, \`brain_update_project\`, and \`brain_record_money\` when the working directory is a project subfolder.
`;
}
