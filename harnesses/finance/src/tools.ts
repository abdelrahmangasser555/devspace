import { z, type McpServer } from "@devspace/mcp-kit";
import { callStudioApi, toolText } from "./api.js";

export function registerTools(server: McpServer, userId: string, token = "") {
  const run = async (path: string, options?: { method?: string; body?: unknown }) =>
    toolText(await callStudioApi(token, path, options));

  server.tool(
    "finance_read_brain",
    "Read the caller's brain finance actuals (same aggregate as finance_read_actuals).",
    { from: z.string().optional(), to: z.string().optional(), project: z.string().optional() },
    async (args) => {
      const search = new URLSearchParams();
      if (args.from) search.set("from", args.from);
      if (args.to) search.set("to", args.to);
      if (args.project) search.set("project", args.project);
      const qs = search.toString();
      return run(`/v1/studio/finance/actuals${qs ? `?${qs}` : ""}`);
    },
  );
  server.tool(
    "finance_read_actuals",
    "Read aggregated brain_money actuals (one SQL, integer minor units).",
    { from: z.string().optional(), to: z.string().optional(), project: z.string().optional() },
    async (args) => {
      const search = new URLSearchParams();
      if (args.from) search.set("from", args.from);
      if (args.to) search.set("to", args.to);
      if (args.project) search.set("project", args.project);
      const qs = search.toString();
      return run(`/v1/studio/finance/actuals${qs ? `?${qs}` : ""}`);
    },
  );
  server.tool("finance_report", "Read a sanitised HTML report from /workspaces.", { path: z.string() }, async ({ path }) =>
    run(`/v1/studio/report?path=${encodeURIComponent(path)}`),
  );
  server.tool(
    "finance_create_model",
    "Create a cash-basis projection model. Opening cash is required.",
    { title: z.string(), project: z.string().optional(), assumptions: z.unknown() },
    async (args) => run("/v1/studio/finance/models", { method: "POST", body: args }),
  );
  server.tool("finance_get", "Read a finance model and its results.", { id: z.string() }, async ({ id }) =>
    run(`/v1/studio/finance/models/${encodeURIComponent(id)}`),
  );
  server.tool("finance_list", "List finance models.", {}, async () => run("/v1/studio/finance/models"));
  server.tool(
    "finance_update_model",
    "Replace assumptions and recompute (expectedRevision required).",
    { id: z.string(), expectedRevision: z.number(), assumptions: z.unknown() },
    async ({ id, ...body }) => run(`/v1/studio/finance/models/${encodeURIComponent(id)}`, { method: "PATCH", body }),
  );
  server.tool(
    "finance_compare_scenarios",
    "Compare churn or price scenarios against a model.",
    { id: z.string(), scenarios: z.array(z.unknown()) },
    async ({ id, scenarios }) =>
      run(`/v1/studio/finance/models/${encodeURIComponent(id)}/compare`, { method: "POST", body: { scenarios } }),
  );
  server.tool(
    "finance_create_workbook",
    "Enqueue an XLSX export of a model.",
    { id: z.string(), idempotencyKey: z.string().optional() },
    async ({ id, idempotencyKey }) =>
      run(`/v1/studio/finance/models/${encodeURIComponent(id)}/export`, {
        method: "POST",
        body: { formats: ["xlsx"], idempotencyKey },
      }),
  );
  server.tool(
    "finance_import_preview",
    "Preview a CSV/XLSX import. Does not write the ledger.",
    { path: z.string() },
    async (args) => run("/v1/studio/finance/import/preview", { method: "POST", body: args }),
  );
  server.tool(
    "finance_commit",
    "Commit a previewed import. Requires confirm: true.",
    { previewId: z.string().optional(), confirm: z.boolean() },
    async (args) => run("/v1/studio/finance/commit", { method: "POST", body: args }),
  );
  server.tool(
    "finance_invoice_draft",
    "Create a draft invoice (integer minor units).",
    {
      customer: z.string(),
      currency: z.string().optional(),
      lines: z.array(z.object({ description: z.string(), quantity: z.number(), unitMinor: z.number() })),
    },
    async (args) => run("/v1/studio/finance/invoices", { method: "POST", body: args }),
  );
  server.tool(
    "finance_invoice_transition",
    "Issue, mark paid, or void an invoice. Requires confirm: true.",
    { id: z.string(), action: z.enum(["issue", "paid", "void"]), confirm: z.boolean() },
    async ({ id, ...body }) =>
      run(`/v1/studio/finance/invoices/${encodeURIComponent(id)}/transition`, { method: "POST", body }),
  );
  server.tool(
    "finance_export",
    "Enqueue markdown/HTML/XLSX/CSV export of a model.",
    { id: z.string(), formats: z.array(z.enum(["xlsx", "md", "html", "csv"])).optional(), idempotencyKey: z.string().optional() },
    async ({ id, ...body }) => run(`/v1/studio/finance/models/${encodeURIComponent(id)}/export`, { method: "POST", body }),
  );
  server.tool("finance_job_status", "Read a studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}`),
  );
  server.tool("finance_job_cancel", "Cancel a queued or running studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST", body: {} }),
  );
  void userId;
}

export const TOOL_EXAMPLES: Record<string, Record<string, string>> = {
  finance_read_brain: { project: "devtok" },
  finance_read_actuals: { from: "2026-01-01" },
  finance_report: { path: "/workspaces/.devspace/studio/finance/demo/exports/1/report.html" },
  finance_create_model: { title: "Roushdy", assumptions: "{}" },
  finance_get: { id: "sta_demo" },
  finance_list: {},
  finance_update_model: { id: "sta_demo", expectedRevision: "1", assumptions: "{}" },
  finance_compare_scenarios: { id: "sta_demo", scenarios: "[]" },
  finance_create_workbook: { id: "sta_demo" },
  finance_import_preview: { path: "/workspaces/finance/import.csv" },
  finance_commit: { confirm: "true" },
  finance_invoice_draft: { customer: "Acme", lines: "[]" },
  finance_invoice_transition: { id: "sinv_demo", action: "issue", confirm: "true" },
  finance_export: { id: "sta_demo", formats: "xlsx,md" },
  finance_job_status: { jobId: "sjb_demo" },
  finance_job_cancel: { jobId: "sjb_demo" },
};
