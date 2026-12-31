import { z, type McpServer } from "@devspace/mcp-kit";
import { callStudioApi, toolText } from "./api.js";

export function registerTools(server: McpServer, userId: string, token = "") {
  const run = async (path: string, options?: { method?: string; body?: unknown }) =>
    toolText(await callStudioApi(token, path, options));

  server.tool(
    "presentations_create",
    "Create a deck from slides JSON, Markdown, or the sample 12-slide template.",
    {
      title: z.string(),
      project: z.string().optional(),
      theme: z.string().optional(),
      markdown: z.string().optional(),
      slides: z.array(z.unknown()).optional(),
    },
    async (args) => run("/v1/studio/presentations", { method: "POST", body: args }),
  );
  server.tool("presentations_list", "List the caller's decks.", {}, async () => run("/v1/studio/presentations"));
  server.tool("presentations_get", "Read a deck and its slides.", { id: z.string() }, async ({ id }) =>
    run(`/v1/studio/presentations/${encodeURIComponent(id)}`),
  );
  server.tool(
    "presentations_edit_slides",
    "Apply slide operations (add, update, remove, move).",
    { id: z.string(), expectedRevision: z.number(), operations: z.array(z.unknown()) },
    async ({ id, ...body }) => run(`/v1/studio/presentations/${encodeURIComponent(id)}`, { method: "PATCH", body }),
  );
  server.tool(
    "presentations_set_theme",
    "Set theme, aspect, or language on a deck.",
    { id: z.string(), theme: z.string().optional(), aspect: z.enum(["16:9", "4:3"]).optional(), language: z.string().optional() },
    async ({ id, ...body }) => run(`/v1/studio/presentations/${encodeURIComponent(id)}/theme`, { method: "POST", body }),
  );
  server.tool(
    "presentations_import",
    "Import Markdown or enqueue a PPTX conversion job.",
    { path: z.string().optional(), markdown: z.string().optional() },
    async (args) => run("/v1/studio/presentations/import", { method: "POST", body: args }),
  );
  server.tool("presentations_preview", "Read the deck manifest used by the player.", { id: z.string() }, async ({ id }) =>
    run(`/v1/studio/presentations/${encodeURIComponent(id)}/manifest`),
  );
  server.tool(
    "presentations_export",
    "Enqueue HTML, PDF, and/or PPTX export.",
    { id: z.string(), formats: z.array(z.enum(["html", "pdf", "pptx"])).optional(), idempotencyKey: z.string().optional() },
    async ({ id, ...body }) => run(`/v1/studio/presentations/${encodeURIComponent(id)}/export`, { method: "POST", body }),
  );
  server.tool("presentations_restore_revision", "Read the current deck (full restore is a later pass).", { id: z.string() }, async ({ id }) =>
    run(`/v1/studio/presentations/${encodeURIComponent(id)}`),
  );
  server.tool("presentations_job_status", "Read a studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}`),
  );
  server.tool("presentations_job_cancel", "Cancel a queued or running studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST", body: {} }),
  );
  void userId;
}

export const TOOL_EXAMPLES: Record<string, Record<string, string>> = {
  presentations_create: { title: "Quarterly review" },
  presentations_list: {},
  presentations_get: { id: "sta_demo" },
  presentations_edit_slides: { id: "sta_demo", expectedRevision: "1", operations: "[]" },
  presentations_set_theme: { id: "sta_demo", theme: "studio" },
  presentations_import: { markdown: "# Title\n\nHello" },
  presentations_preview: { id: "sta_demo" },
  presentations_export: { id: "sta_demo", formats: "html,pdf,pptx" },
  presentations_restore_revision: { id: "sta_demo" },
  presentations_job_status: { jobId: "sjb_demo" },
  presentations_job_cancel: { jobId: "sjb_demo" },
};
