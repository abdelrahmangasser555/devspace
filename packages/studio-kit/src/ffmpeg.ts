import { promises as fs } from "node:fs";
import path from "node:path";
import { StudioError } from "./errors.js";
import { STUDIO_LIMITS } from "./limits.js";
import { spawnArgv } from "./spawn.js";
import type { VideoTimeline } from "./timeline.js";
import { timelineDurationMs } from "./timeline.js";

export type FfmpegPlan = {
  argv: string[];
  textFiles: string[];
  durationMs: number;
};

function escapeFilterPath(filePath: string): string {
  return filePath.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

/**
 * Compile a validated timeline to an FFmpeg argv array.
 * Inputs are separate `-i` paths (already resolved inside the workspace).
 * User text never enters the filter graph; it is written to text files.
 */
export async function compileTimeline(options: {
  timeline: VideoTimeline;
  workDir: string;
  outputPath: string;
  inputs: Array<{ id: string; absPath: string }>;
  preview?: boolean;
  format?: "mp4" | "webm" | "gif";
}): Promise<FfmpegPlan> {
  const { timeline, workDir, outputPath, inputs } = options;
  if (timeline.video.length < 1) throw new StudioError("invalid_timeline", "A timeline needs at least one clip.");
  const byId = new Map(inputs.map((item) => [item.id, item.absPath]));
  await fs.mkdir(workDir, { recursive: true });

  const argv: string[] = ["-nostdin", "-hide_banner", "-y", "-protocol_whitelist", "file"];
  for (const clip of timeline.video) {
    const abs = byId.get(clip.id);
    if (!abs) throw new StudioError("missing_input", `Missing media for clip ${clip.id}.`);
    const start = (clip.inMs / 1000).toFixed(3);
    const dur = ((clip.outMs - clip.inMs) / clip.speed / 1000).toFixed(3);
    argv.push("-ss", start, "-t", dur, "-i", abs);
  }

  const n = timeline.video.length;
  const w = options.preview ? Math.min(1280, timeline.width) : timeline.width;
  const h = options.preview ? Math.min(720, timeline.height) : timeline.height;
  const vParts: string[] = [];
  const aParts: string[] = [];
  for (let i = 0; i < n; i++) {
    vParts.push(
      `[${i}:v]fps=${timeline.fps},scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1[v${i}]`,
    );
    aParts.push(`[${i}:a]aformat=sample_rates=48000:channel_layouts=stereo[a${i}]`);
  }
  const concatIn = timeline.video.map((_, i) => `[v${i}][a${i}]`).join("");
  let filter = [...vParts, ...aParts, `${concatIn}concat=n=${n}:v=1:a=1[v][a]`].join(";");

  const textFiles: string[] = [];
  let lastV = "v";
  const titles = timeline.overlays.filter((overlay) => overlay.type === "title" && overlay.text);
  const font = process.env.DEVSPACE_STUDIO_FONT ?? "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";
  let fontOk = false;
  try {
    await fs.access(font);
    fontOk = true;
  } catch {
    fontOk = false;
  }
  if (fontOk) {
    for (const overlay of titles) {
      const file = path.join(workDir, `title-${overlay.id}.txt`);
      await fs.writeFile(file, overlay.text ?? "", "utf8");
      textFiles.push(file);
      const start = (overlay.startMs / 1000).toFixed(3);
      const end = (overlay.endMs / 1000).toFixed(3);
      const y =
        overlay.position === "top" ? "h*0.08" : overlay.position === "bottom" ? "h*0.82" : "(h-text_h)/2";
      const label = `ov${overlay.id.replace(/[^a-zA-Z0-9]/g, "")}`;
      filter += `;[${lastV}]drawtext=fontfile=${escapeFilterPath(font)}:textfile=${escapeFilterPath(file)}:fontsize=48:fontcolor=white:x=(w-text_w)/2:y=${y}:enable='between(t,${start},${end})'[${label}]`;
      lastV = label;
    }
  }

  argv.push("-filter_complex", filter, "-map", `[${lastV}]`, "-map", "[a]");
  argv.push("-threads", "2", "-map_metadata", "-1");

  const format = options.format ?? "mp4";
  if (format === "webm") {
    argv.push("-c:v", "libvpx-vp9", "-c:a", "libopus", "-b:v", options.preview ? "1M" : "2M");
  } else if (format === "gif") {
    argv.push("-an", "-c:v", "gif");
  } else {
    argv.push(
      "-c:v",
      "libx264",
      "-preset",
      options.preview ? "ultrafast" : "veryfast",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
    );
  }
  argv.push(outputPath);
  return { argv, textFiles, durationMs: timelineDurationMs(timeline) };
}

export async function runFfmpeg(argv: string[], timeoutMs = STUDIO_LIMITS.videoTimeoutMs, cwd?: string) {
  const result = await spawnArgv("ffmpeg", argv, { timeoutMs, cwd });
  if (result.timedOut) throw new StudioError("timeout", "FFmpeg timed out.", 504);
  if (result.code !== 0) {
    throw new StudioError("ffmpeg_failed", sanitiseFfmpegError(result.stderr || result.stdout), 500);
  }
  return result;
}

export async function runFfprobe(file: string, timeoutMs = STUDIO_LIMITS.probeTimeoutMs) {
  const result = await spawnArgv(
    "ffprobe",
    ["-hide_banner", "-protocol_whitelist", "file", "-show_format", "-show_streams", "-print_format", "json", file],
    { timeoutMs },
  );
  if (result.timedOut) throw new StudioError("timeout", "FFprobe timed out.", 504);
  if (result.code !== 0) {
    throw new StudioError("probe_failed", sanitiseFfmpegError(result.stderr || result.stdout) || "The file could not be probed.", 400);
  }
  try {
    return JSON.parse(result.stdout) as FfprobeResult;
  } catch {
    throw new StudioError("probe_failed", "FFprobe returned invalid JSON.", 500);
  }
}

export type FfprobeResult = {
  format?: { duration?: string; format_name?: string; size?: string; bit_rate?: string };
  streams?: Array<{
    codec_type?: string;
    codec_name?: string;
    width?: number;
    height?: number;
    avg_frame_rate?: string;
    duration?: string;
  }>;
};

export function summariseProbe(probe: FfprobeResult) {
  const duration = Number(probe.format?.duration ?? 0);
  const video = probe.streams?.find((s) => s.codec_type === "video");
  const audio = probe.streams?.find((s) => s.codec_type === "audio");
  const subtitle = probe.streams?.filter((s) => s.codec_type === "subtitle") ?? [];
  return {
    durationSec: Number.isFinite(duration) ? duration : 0,
    format: probe.format?.format_name ?? "unknown",
    width: video?.width ?? 0,
    height: video?.height ?? 0,
    videoCodec: video?.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    hasAudio: Boolean(audio),
    hasVideo: Boolean(video),
    captionStreams: subtitle.length,
  };
}

function sanitiseFfmpegError(stderr: string): string {
  return (
    stderr
      .split("\n")
      .filter((line) => /error|failed|invalid/i.test(line))
      .slice(0, 8)
      .join("\n")
      .slice(0, 2000) || "FFmpeg failed."
  );
}

export async function generateSyntheticClip(file: string, seconds: number, size = "320x240"): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const argv = [
    "-nostdin",
    "-y",
    "-f",
    "lavfi",
    "-i",
    `testsrc2=duration=${seconds}:size=${size}:rate=30`,
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=440:duration=${seconds}`,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-preset",
    "ultrafast",
    "-c:a",
    "aac",
    "-shortest",
    "-movflags",
    "+faststart",
    file,
  ];
  const result = await spawnArgv("ffmpeg", argv, { timeoutMs: 30_000 });
  if (result.code !== 0) throw new StudioError("ffmpeg_failed", sanitiseFfmpegError(result.stderr), 500);
}

export function ffmpegArgvLooksSafe(argv: string[]): boolean {
  if (argv.some((a) => a.includes("\n") || a.includes("\0"))) return false;
  if (argv.includes("-filter_complex")) {
    const idx = argv.indexOf("-filter_complex");
    const graph = argv[idx + 1] ?? "";
    if (/https?:|concat:|subfile:|udp:|rtmp:/i.test(graph)) return false;
  }
  return argv.includes("-protocol_whitelist") && argv.includes("file") && argv.includes("-nostdin");
}
