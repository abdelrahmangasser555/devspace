import { z, type McpServer } from "@devspace/mcp-kit";
import { callStudioApi, toolText } from "./api.js";

export function registerTools(server: McpServer, userId: string, token = "") {
  const run = async (path: string, options?: { method?: string; body?: unknown }) =>
    toolText(await callStudioApi(token, path, options));

  server.tool("video_probe", "Probe a workspace video or audio file with ffprobe.", { path: z.string() }, async ({ path }) =>
    run(`/v1/studio/probe?path=${encodeURIComponent(path)}`),
  );
  server.tool(
    "video_create",
    "Create a video project with an optional timeline of clips. Paths stay under /workspaces.",
    { title: z.string(), project: z.string().optional(), aspect: z.enum(["16:9", "9:16", "1:1"]).optional(), clips: z.array(z.unknown()).optional() },
    async (args) => run("/v1/studio/video", { method: "POST", body: args }),
  );
  server.tool("video_list", "List the caller's video projects.", {}, async () => run("/v1/studio/video"));
  server.tool("video_get", "Read a video project and its timeline.", { id: z.string() }, async ({ id }) =>
    run(`/v1/studio/video/${encodeURIComponent(id)}`),
  );
  server.tool(
    "video_edit",
    "Apply timeline operations (add, remove, trim, split, reorder, speed).",
    { id: z.string(), expectedRevision: z.number(), operations: z.array(z.unknown()) },
    async ({ id, ...body }) => run(`/v1/studio/video/${encodeURIComponent(id)}`, { method: "PATCH", body }),
  );
  server.tool(
    "video_add_overlay",
    "Add or remove a title/image overlay on a video timeline.",
    { id: z.string(), expectedRevision: z.number().optional(), overlay: z.unknown().optional(), removeId: z.string().optional() },
    async ({ id, ...body }) => run(`/v1/studio/video/${encodeURIComponent(id)}/overlay`, { method: "POST", body }),
  );
  server.tool(
    "video_set_audio",
    "Replace audio tracks on a video timeline.",
    { id: z.string(), expectedRevision: z.number().optional(), tracks: z.array(z.unknown()).optional() },
    async ({ id, ...body }) => run(`/v1/studio/video/${encodeURIComponent(id)}/audio`, { method: "POST", body }),
  );
  server.tool(
    "video_set_captions",
    "Attach captions (SRT/VTT path under /workspaces) to a video project.",
    { id: z.string(), lang: z.string().optional(), src: z.string().optional(), burnIn: z.boolean().optional() },
    async ({ id, ...body }) => run(`/v1/studio/video/${encodeURIComponent(id)}/captions`, { method: "POST", body }),
  );
  server.tool("video_preview", "Enqueue a 720p preview render.", { id: z.string(), idempotencyKey: z.string().optional() }, async ({ id, ...body }) =>
    run(`/v1/studio/video/${encodeURIComponent(id)}/preview`, { method: "POST", body }),
  );
  server.tool(
    "video_render",
    "Enqueue a final render (mp4, webm, or gif).",
    { id: z.string(), format: z.enum(["mp4", "webm", "gif"]).optional(), idempotencyKey: z.string().optional() },
    async ({ id, ...body }) => run(`/v1/studio/video/${encodeURIComponent(id)}/render`, { method: "POST", body }),
  );
  server.tool("video_restore_revision", "Read the current project (revision restore is a later pass).", { id: z.string() }, async ({ id }) =>
    run(`/v1/studio/video/${encodeURIComponent(id)}`),
  );
  server.tool("video_job_status", "Read a studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}`),
  );
  server.tool("video_job_cancel", "Cancel a queued or running studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST", body: {} }),
  );
  void userId;
}

export const TOOL_EXAMPLES: Record<string, Record<string, string>> = {
  video_probe: { path: "/workspaces/media/demo.mp4" },
  video_create: { title: "Demo" },
  video_list: {},
  video_get: { id: "sta_demo" },
  video_edit: { id: "sta_demo", expectedRevision: "1", operations: "[]" },
  video_add_overlay: { id: "sta_demo", overlay: "{}" },
  video_set_audio: { id: "sta_demo" },
  video_set_captions: { id: "sta_demo", lang: "en", src: "captions/en.srt" },
  video_preview: { id: "sta_demo" },
  video_render: { id: "sta_demo", format: "mp4" },
  video_restore_revision: { id: "sta_demo" },
  video_job_status: { jobId: "sjb_demo" },
  video_job_cancel: { jobId: "sjb_demo" },
};
