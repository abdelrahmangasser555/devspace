import { z, type McpServer } from "@devspace/mcp-kit";
import { callStudioApi, toolText } from "./api.js";

export function registerTools(server: McpServer, userId: string, token = "") {
  const run = async (path: string, options?: { method?: string; body?: unknown }) =>
    toolText(await callStudioApi(token, path, options));

  server.tool("audio_probe", "Probe an audio file with ffprobe.", { path: z.string() }, async ({ path }) =>
    run(`/v1/studio/audio/probe?path=${encodeURIComponent(path)}`),
  );
  server.tool("audio_trim", "Trim an audio file.", { path: z.string(), startMs: z.number(), endMs: z.number() }, async (args) =>
    run("/v1/studio/audio/trim", { method: "POST", body: args }),
  );
  server.tool("audio_concat", "Concatenate audio files under /workspaces.", { paths: z.array(z.string()) }, async (args) =>
    run("/v1/studio/audio/concat", { method: "POST", body: args }),
  );
  server.tool("audio_normalise", "Loudness-normalise an audio file (ffmpeg loudnorm).", { path: z.string() }, async (args) =>
    run("/v1/studio/audio/normalise", { method: "POST", body: args }),
  );
  server.tool("audio_convert", "Convert audio to wav, mp3, ogg, or flac.", { path: z.string(), format: z.enum(["wav","mp3","ogg","flac"]) }, async (args) =>
    run("/v1/studio/audio/convert", { method: "POST", body: args }),
  );
  server.tool("audio_waveform", "Compute waveform peak JSON.", { path: z.string(), points: z.number().optional() }, async (args) =>
    run("/v1/studio/audio/waveform", { method: "POST", body: args }),
  );
  server.tool("audio_transcribe", "Transcribe with whisper.cpp when enabled.", { path: z.string(), lang: z.string().optional() }, async (args) =>
    run("/v1/studio/audio/transcribe", { method: "POST", body: args }),
  );
  server.tool("audio_captions", "Write SRT or VTT captions (for the video harness).", { path: z.string().optional(), format: z.enum(["srt","vtt"]), srt: z.string().optional() }, async (args) =>
    run("/v1/studio/audio/captions", { method: "POST", body: args }),
  );
  server.tool("audio_job_status", "Read a studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}`),
  );
  server.tool("audio_job_cancel", "Cancel a queued or running studio job.", { jobId: z.string() }, async ({ jobId }) =>
    run(`/v1/studio/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST", body: {} }),
  );

  void userId;
}

export const TOOL_EXAMPLES: Record<string, Record<string, string>> = {
  audio_probe: {"path":"/workspaces/a.wav"},
  audio_trim: {"path":"/workspaces/a.wav","startMs":"0","endMs":"1000"},
  audio_concat: {"paths":"/workspaces/a.wav,/workspaces/b.wav"},
  audio_normalise: {"path":"/workspaces/a.wav"},
  audio_convert: {"path":"/workspaces/a.wav","format":"mp3"},
  audio_waveform: {"path":"/workspaces/a.wav"},
  audio_transcribe: {"path":"/workspaces/a.wav"},
  audio_captions: {"format":"srt","srt":"1\\n00:00:00,000 --> 00:00:01,000\\nHi"},
  audio_job_status: {"jobId":"sjb_demo"},
  audio_job_cancel: {"jobId":"sjb_demo"},
};
