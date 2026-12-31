import { z, type McpServer } from "@devspace/mcp-kit";
import { callStudioApi, toolText } from "./api.js";

export function registerTools(server: McpServer, userId: string, token = "") {
  const run = async (path: string, options?: { method?: string; body?: unknown }) =>
    toolText(await callStudioApi(token, path, options));

  server.tool("diagrams_create", "Create a Mermaid or D2 diagram. Source is stored next to renders.", { title: z.string(), source: z.string().optional(), engine: z.enum(["mermaid","d2"]).optional(), project: z.string().optional() }, async (args) =>
    run("/v1/studio/diagrams", { method: "POST", body: args }),
  );
  server.tool("diagrams_list", "List the caller's diagrams.", {}, async () => run("/v1/studio/diagrams"));
  server.tool("diagrams_get", "Read a diagram and its source.", { id: z.string() }, async ({ id }) =>
    run(`/v1/studio/diagrams/${encodeURIComponent(id)}`),
  );
  server.tool("diagrams_validate", "Validate Mermaid syntax without rendering.", { source: z.string() }, async (args) =>
    run("/v1/studio/diagrams/validate", { method: "POST", body: args }),
  );
  server.tool("diagrams_render", "Render a diagram to SVG and/or PNG.", { id: z.string(), formats: z.array(z.enum(["svg","png"])).optional() }, async ({ id, ...body }) =>
    run(`/v1/studio/diagrams/${encodeURIComponent(id)}/render`, { method: "POST", body }),
  );
  server.tool("diagrams_from_data", "Create an example Mermaid diagram from brain or project labels.", { title: z.string(), kind: z.enum(["brain","project"]), project: z.string().optional() }, async (args) =>
    run("/v1/studio/diagrams/from-data", { method: "POST", body: args }),
  );
  server.tool("diagrams_job_status", "Read a studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}`),
  );
  server.tool("diagrams_job_cancel", "Cancel a queued or running studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST", body: {} }),
  );

  void userId;
}

export const TOOL_EXAMPLES: Record<string, Record<string, string>> = {
  diagrams_create: {"title":"Flow","source":"flowchart LR\\n  a-->b"},
  diagrams_list: {},
  diagrams_get: {"id":"sta_demo"},
  diagrams_validate: {"source":"flowchart LR\\n  a-->b"},
  diagrams_render: {"id":"sta_demo"},
  diagrams_from_data: {"title":"Brain","kind":"brain"},
  diagrams_job_status: {"jobId":"sjb_demo"},
  diagrams_job_cancel: {"jobId":"sjb_demo"},
};
