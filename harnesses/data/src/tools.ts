import { z, type McpServer } from "@devspace/mcp-kit";
import { callStudioApi, toolText } from "./api.js";

export function registerTools(server: McpServer, userId: string, token = "") {
  const run = async (path: string, options?: { method?: string; body?: unknown }) =>
    toolText(await callStudioApi(token, path, options));

  server.tool("data_inspect", "Inspect schema of a CSV, XLSX, Parquet, or JSON file under /workspaces.", { path: z.string() }, async (args) =>
    run("/v1/studio/data/inspect", { method: "POST", body: args }),
  );
  server.tool("data_query", "Run a read-only SQL query (SELECT/DESCRIBE/SUMMARIZE) over a registered file as table input.", { path: z.string(), sql: z.string(), limit: z.number().optional() }, async (args) =>
    run("/v1/studio/data/query", { method: "POST", body: args }),
  );
  server.tool("data_summarise", "Summary statistics for a tabular file.", { path: z.string() }, async (args) =>
    run("/v1/studio/data/summarise", { method: "POST", body: args }),
  );
  server.tool("data_chart_spec", "Build a Vega-Lite JSON spec from a query.", { path: z.string(), sql: z.string().optional(), x: z.string().optional(), y: z.string().optional(), mark: z.string().optional() }, async (args) =>
    run("/v1/studio/data/chart-spec", { method: "POST", body: args }),
  );
  server.tool("data_export", "Export query results to CSV or XLSX.", { path: z.string(), sql: z.string().optional(), format: z.enum(["csv","xlsx"]).optional() }, async (args) =>
    run("/v1/studio/data/export", { method: "POST", body: args }),
  );
  server.tool("data_job_status", "Read a studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}`),
  );
  server.tool("data_job_cancel", "Cancel a queued or running studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST", body: {} }),
  );

  void userId;
}

export const TOOL_EXAMPLES: Record<string, Record<string, string>> = {
  data_inspect: {"path":"/workspaces/sales.csv"},
  data_query: {"path":"/workspaces/sales.csv","sql":"SELECT * FROM input"},
  data_summarise: {"path":"/workspaces/sales.csv"},
  data_chart_spec: {"path":"/workspaces/sales.csv","mark":"bar"},
  data_export: {"path":"/workspaces/sales.csv","format":"csv"},
  data_job_status: {"jobId":"sjb_demo"},
  data_job_cancel: {"jobId":"sjb_demo"},
};
