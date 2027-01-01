import { z, type McpServer } from "@devspace/mcp-kit";
import { callStudioApi, toolText } from "./api.js";

export function registerTools(server: McpServer, userId: string, token = "") {
  const run = async (path: string, options?: { method?: string; body?: unknown }) =>
    toolText(await callStudioApi(token, path, options));

  server.tool("images_info", "Read width, height, format, and EXIF presence for an image under /workspaces.", { path: z.string() }, async ({ path }) =>
    run(`/v1/studio/images/info?path=${encodeURIComponent(path)}`),
  );
  server.tool("images_transform", "Resize, crop, convert, compress, thumbnail, or watermark an image.", { path: z.string(), width: z.number().optional(), height: z.number().optional(), format: z.enum(["jpeg","png","webp","avif"]).optional(), quality: z.number().optional(), thumbnail: z.boolean().optional(), watermark: z.string().optional() }, async (args) =>
    run("/v1/studio/images/transform", { method: "POST", body: args }),
  );
  server.tool("images_strip_meta", "Strip EXIF and other metadata from an image.", { path: z.string() }, async (args) =>
    run("/v1/studio/images/strip-meta", { method: "POST", body: args }),
  );
  server.tool("images_remove_bg", "Remove background when rembg is enabled.", { path: z.string() }, async (args) =>
    run("/v1/studio/images/remove-bg", { method: "POST", body: args }),
  );
  server.tool("images_job_status", "Read a studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}`),
  );
  server.tool("images_job_cancel", "Cancel a queued or running studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST", body: {} }),
  );

  void userId;
}

export const TOOL_EXAMPLES: Record<string, Record<string, string>> = {
  images_info: {"path":"/workspaces/pic.png"},
  images_transform: {"path":"/workspaces/pic.png","width":"256"},
  images_strip_meta: {"path":"/workspaces/pic.png"},
  images_remove_bg: {"path":"/workspaces/pic.png"},
  images_job_status: {"jobId":"sjb_demo"},
  images_job_cancel: {"jobId":"sjb_demo"},
};
