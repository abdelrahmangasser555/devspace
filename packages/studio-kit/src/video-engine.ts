import { StudioError } from "./errors.js";
import { compileTimeline, type FfmpegPlan } from "./ffmpeg.js";
import type { VideoTimeline } from "./timeline.js";

export type VideoEngineId = "ffmpeg" | "filmcraft";

export function videoEngine(): VideoEngineId {
  return process.env.DEVSPACE_STUDIO_VIDEO_ENGINE === "filmcraft" ? "filmcraft" : "ffmpeg";
}

/**
 * FilmCraft stays behind the flag. Its headless MCP is not folder-confined
 * (storytold/filmcraft README, 2026-12-31). Do not vendor the binary.
 */
export async function compileWithVideoEngine(options: {
  timeline: VideoTimeline;
  workDir: string;
  outputPath: string;
  inputs: Array<{ id: string; absPath: string }>;
  preview?: boolean;
  format?: "mp4" | "webm" | "gif";
}): Promise<FfmpegPlan> {
  if (videoEngine() === "filmcraft") {
    throw new StudioError(
      "filmcraft_disabled",
      "FilmCraft headless MCP is not confined to a workspace folder yet. Leave DEVSPACE_STUDIO_VIDEO_ENGINE unset.",
      400,
    );
  }
  return compileTimeline(options);
}
