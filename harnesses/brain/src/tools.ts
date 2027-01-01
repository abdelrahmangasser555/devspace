import { z, type McpServer } from "@devspace/mcp-kit";
import { callBrainApi, toolText } from "./api.js";

export function registerTools(server: McpServer, userId: string, token = "") {
  const run = async (path: string, options?: { method?: string; body?: unknown }) =>
    toolText(await callBrainApi(token, path, options));

  server.tool(
    "brain_read",
    "Read a markdown file from the caller's DevSpace brain (path relative to .devspace/brain).",
    { path: z.string() },
    async ({ path }) => run(`/v1/brain/file?path=${encodeURIComponent(path)}`),
  );

  server.tool(
    "brain_search",
    "Full-text search across the caller's brain projects and daily logs.",
    { q: z.string() },
    async ({ q }) => run(`/v1/brain/search?q=${encodeURIComponent(q)}`),
  );

  server.tool("brain_list_projects", "List projects in the caller's brain.", {}, async () => run("/v1/brain/projects"));

  server.tool(
    "brain_get_digest",
    "Read the daily assistant digest for a YYYY-MM-DD day (defaults to the latest).",
    { day: z.string().optional() },
    async ({ day }) => {
      if (day) return run(`/v1/brain/digests/${encodeURIComponent(day)}`);
      return run("/v1/brain/digests?limit=1");
    },
  );

  server.tool(
    "brain_append_log",
    "Append an append-only daily log line. Rewrites are rejected.",
    {
      body: z.string(),
      kind: z.string().optional(),
      project: z.string().optional(),
      day: z.string().optional(),
      idempotencyKey: z.string().optional(),
    },
    async ({ body, kind, project, day, idempotencyKey }) =>
      run("/v1/brain/logs", {
        method: "POST",
        body: { body, kind: kind ?? "note", project, day, idempotencyKey, source: "agent" },
      }),
  );

  server.tool(
    "brain_update_project",
    "Update a living project document (overview, status, timeline, decisions). Not for daily logs.",
    {
      slug: z.string(),
      name: z.string().optional(),
      status: z.string().optional(),
      overview: z.string().optional(),
      timeline: z.string().optional(),
      decisions: z.string().optional(),
    },
    async ({ slug, ...patch }) =>
      run(`/v1/brain/projects/${encodeURIComponent(slug)}`, { method: "PATCH", body: patch }),
  );

  server.tool(
    "brain_record_money",
    "Record money in or out for the caller (integer minor units).",
    {
      direction: z.enum(["in", "out"]),
      amountMinor: z.number(),
      category: z.string(),
      currency: z.string().optional(),
      project: z.string().optional(),
      day: z.string().optional(),
      note: z.string().optional(),
    },
    async (args) => run("/v1/brain/money", { method: "POST", body: args }),
  );

  void userId;
}

export const TOOL_EXAMPLES: Record<string, Record<string, string>> = {
  brain_read: { path: "README.md" },
  brain_search: { q: "pull request" },
  brain_list_projects: {},
  brain_get_digest: { day: "2026-12-31" },
  brain_append_log: { body: "Opened the marketplace PR.", kind: "task", project: "devtok" },
  brain_update_project: { slug: "devtok", status: "active" },
  brain_record_money: { direction: "out", amountMinor: "199", category: "subscription" },
};
