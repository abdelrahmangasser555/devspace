import { z, type McpServer } from "@devspace/mcp-kit";
import { callStudioApi, toolText } from "./api.js";

export function registerTools(server: McpServer, userId: string, token = "") {
  const run = async (path: string, options?: { method?: string; body?: unknown }) =>
    toolText(await callStudioApi(token, path, options));

  server.tool("docs_create", "Create a document from Markdown or structured JSON under /workspaces.", { title: z.string(), project: z.string().optional(), markdown: z.string().optional(), document: z.unknown().optional() }, async (args) =>
    run("/v1/studio/documents", { method: "POST", body: args }),
  );
  server.tool("docs_list", "List the caller's documents.", {}, async () => run("/v1/studio/documents"));
  server.tool("docs_get", "Read a document.", { id: z.string() }, async ({ id }) => run(`/v1/studio/documents/${encodeURIComponent(id)}`));
  server.tool("docs_export", "Export a document to HTML, PDF, and/or DOCX.", { id: z.string(), formats: z.array(z.enum(["html","pdf","docx"])).optional() }, async ({ id, ...body }) =>
    run(`/v1/studio/documents/${encodeURIComponent(id)}/export`, { method: "POST", body }),
  );
  server.tool("docs_merge", "Merge PDF files under /workspaces.", { paths: z.array(z.string()), title: z.string().optional() }, async (args) =>
    run("/v1/studio/documents/merge", { method: "POST", body: args }),
  );
  server.tool("docs_split", "Split a PDF into one file per page.", { path: z.string() }, async (args) =>
    run("/v1/studio/documents/split", { method: "POST", body: args }),
  );
  server.tool("docs_extract_text", "Extract text from a PDF.", { path: z.string() }, async (args) =>
    run("/v1/studio/documents/extract-text", { method: "POST", body: args }),
  );
  server.tool("docs_extract_pages", "Extract selected pages from a PDF.", { path: z.string(), pages: z.array(z.number()) }, async (args) =>
    run("/v1/studio/documents/extract-pages", { method: "POST", body: args }),
  );
  server.tool("docs_thumbnails", "Render page thumbnails for a PDF.", { path: z.string(), width: z.number().optional() }, async (args) =>
    run("/v1/studio/documents/thumbnails", { method: "POST", body: args }),
  );
  server.tool("docs_ocr", "OCR an image or PDF page when tesseract is enabled.", { path: z.string(), lang: z.string().optional() }, async (args) =>
    run("/v1/studio/documents/ocr", { method: "POST", body: args }),
  );
  server.tool("docs_job_status", "Read a studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}`),
  );
  server.tool("docs_job_cancel", "Cancel a queued or running studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST", body: {} }),
  );

  void userId;
}

export const TOOL_EXAMPLES: Record<string, Record<string, string>> = {
  docs_create: {"title":"Spec","markdown":"# Hello"},
  docs_list: {},
  docs_get: {"id":"sta_demo"},
  docs_export: {"id":"sta_demo","formats":"html,pdf"},
  docs_merge: {"paths":"/workspaces/a.pdf,/workspaces/b.pdf"},
  docs_split: {"path":"/workspaces/a.pdf"},
  docs_extract_text: {"path":"/workspaces/a.pdf"},
  docs_extract_pages: {"path":"/workspaces/a.pdf","pages":"1"},
  docs_thumbnails: {"path":"/workspaces/a.pdf"},
  docs_ocr: {"path":"/workspaces/scan.png"},
  docs_job_status: {"jobId":"sjb_demo"},
  docs_job_cancel: {"jobId":"sjb_demo"},
};
