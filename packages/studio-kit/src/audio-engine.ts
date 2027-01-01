import { promises as fs } from "node:fs";
import path from "node:path";
import { StudioError } from "./errors.js";
import { STUDIO_LIMITS } from "./limits.js";
import { spawnArgv, commandAvailable } from "./spawn.js";
import { flagEnabled } from "./metrics.js";
import { parseSrt, toWebVtt, type CaptionCue } from "./captions.js";
import { writeAtomic } from "./paths.js";
import { assertLocalFileSrc } from "./media-src.js";
import { runFfprobe, summariseProbe } from "./ffmpeg.js";

export type WaveformPeaks = { peaks: number[]; durationSec: number; sampleRate: number };

function ffmpegFileArgv(extra: string[]): string[] {
  return ["-nostdin", "-hide_banner", "-y", "-protocol_whitelist", "file", ...extra];
}

export async function generateSyntheticTone(file: string, seconds = 1, freq = 440): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const result = await spawnArgv(
    "ffmpeg",
    ["-nostdin", "-y", "-f", "lavfi", "-i", `sine=frequency=${freq}:duration=${seconds}`, "-c:a", "pcm_s16le", file],
    { timeoutMs: 15_000 },
  );
  if (result.code !== 0) throw new StudioError("ffmpeg_failed", "Could not generate a test tone.", 500);
}

export async function trimAudio(input: string, output: string, startMs: number, endMs: number): Promise<void> {
  assertLocalFileSrc(input);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || startMs < 0) {
    throw new StudioError("invalid_audio", "Trim range is invalid.");
  }
  const start = (startMs / 1000).toFixed(3);
  const dur = ((endMs - startMs) / 1000).toFixed(3);
  const result = await spawnArgv(
    "ffmpeg",
    ffmpegFileArgv(["-ss", start, "-t", dur, "-i", input, "-c:a", "pcm_s16le", output]),
    { timeoutMs: STUDIO_LIMITS.previewTimeoutMs },
  );
  if (result.timedOut) throw new StudioError("timeout", "Audio trim timed out.", 500);
  if (result.code !== 0) throw new StudioError("invalid_audio", "FFmpeg could not trim the file.");
}

export async function concatAudio(inputs: string[], output: string, workDir: string): Promise<void> {
  if (inputs.length < 2 || inputs.length > 32) throw new StudioError("invalid_audio", "Concat needs 2–32 files.");
  for (const file of inputs) assertLocalFileSrc(file);
  const filter = inputs.map((_, i) => `[${i}:a]`).join("") + `concat=n=${inputs.length}:v=0:a=1[a]`;
  const argv = ffmpegFileArgv([]);
  for (const file of inputs) argv.push("-i", file);
  argv.push("-filter_complex", filter, "-map", "[a]", "-c:a", "pcm_s16le", output);
  const result = await spawnArgv("ffmpeg", argv, { timeoutMs: STUDIO_LIMITS.previewTimeoutMs, cwd: workDir });
  if (result.timedOut) throw new StudioError("timeout", "Audio concat timed out.", 500);
  if (result.code !== 0) throw new StudioError("invalid_audio", "FFmpeg could not concat the files.");
}

export async function normaliseAudio(input: string, output: string): Promise<void> {
  assertLocalFileSrc(input);
  const result = await spawnArgv(
    "ffmpeg",
    ffmpegFileArgv(["-i", input, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-c:a", "pcm_s16le", output]),
    { timeoutMs: STUDIO_LIMITS.previewTimeoutMs },
  );
  if (result.timedOut) throw new StudioError("timeout", "Audio loudnorm timed out.", 500);
  if (result.code !== 0) throw new StudioError("invalid_audio", "FFmpeg could not normalise the file.");
}

export async function convertAudio(input: string, output: string, format: "wav" | "mp3" | "ogg" | "flac"): Promise<void> {
  assertLocalFileSrc(input);
  const codec =
    format === "mp3" ? ["-c:a", "libmp3lame", "-q:a", "4"] : format === "ogg" ? ["-c:a", "libvorbis"] : format === "flac" ? ["-c:a", "flac"] : ["-c:a", "pcm_s16le"];
  const result = await spawnArgv("ffmpeg", ffmpegFileArgv(["-i", input, ...codec, output]), {
    timeoutMs: STUDIO_LIMITS.previewTimeoutMs,
  });
  if (result.timedOut) throw new StudioError("timeout", "Audio convert timed out.", 500);
  if (result.code !== 0) throw new StudioError("invalid_audio", "FFmpeg could not convert the file.");
}

export async function waveformPeaks(input: string, points = 128, workDir?: string): Promise<WaveformPeaks> {
  assertLocalFileSrc(input);
  const n = Math.min(Math.max(Math.floor(points), 8), 2048);
  const dir = workDir ?? path.dirname(input);
  const tmp = path.join(dir, `peaks-${process.pid}.s16`);
  const raw = await spawnArgv("ffmpeg", ffmpegFileArgv(["-i", input, "-ac", "1", "-ar", "8000", "-f", "s16le", tmp]), {
    timeoutMs: STUDIO_LIMITS.probeTimeoutMs,
    cwd: dir,
  });
  if (raw.timedOut) throw new StudioError("timeout", "Waveform timed out.", 500);
  if (raw.code !== 0) throw new StudioError("invalid_audio", "FFmpeg could not decode the file.");
  const samples = await fs.readFile(tmp);
  await fs.rm(tmp, { force: true });
  const count = Math.floor(samples.length / 2);
  const bucket = Math.max(1, Math.floor(count / n));
  const peaks: number[] = [];
  for (let i = 0; i < n; i++) {
    let max = 0;
    const start = i * bucket;
    for (let s = start; s < Math.min(count, start + bucket); s++) {
      const v = Math.abs(samples.readInt16LE(s * 2)) / 32768;
      if (v > max) max = v;
    }
    peaks.push(Number(max.toFixed(4)));
  }
  const probe = summariseProbe(await runFfprobe(input));
  return { peaks, durationSec: probe.durationSec, sampleRate: 8000 };
}

export async function transcribeWhisper(input: string, workDir: string, lang = "en"): Promise<{ text: string; srtPath?: string }> {
  if (!flagEnabled("DEVSPACE_STUDIO_WHISPER")) {
    throw new StudioError("unsupported_conversion", "Transcription is disabled.", 400);
  }
  const bin = process.env.DEVSPACE_STUDIO_WHISPER_BIN ?? "whisper-cli";
  if (!(await commandAvailable(bin))) {
    throw new StudioError("unsupported_conversion", "whisper.cpp is not installed.", 400);
  }
  const model = process.env.DEVSPACE_STUDIO_WHISPER_MODEL ?? "ggml-small.bin";
  const outBase = path.join(workDir, "transcript");
  const result = await spawnArgv(bin, ["-m", model, "-f", input, "-of", outBase, "-l", lang, "-otxt", "-osrt"], {
    timeoutMs: STUDIO_LIMITS.videoTimeoutMs,
    cwd: workDir,
  });
  if (result.timedOut) throw new StudioError("timeout", "Transcription timed out.", 500);
  if (result.code !== 0) throw new StudioError("transcribe_failed", "whisper.cpp failed.", 400);
  const text = await fs.readFile(`${outBase}.txt`, "utf8").catch(() => result.stdout);
  return { text, srtPath: `${outBase}.srt` };
}

export function captionsFromCues(cues: CaptionCue[], format: "srt" | "vtt"): string {
  if (format === "vtt") return toWebVtt(cues);
  return cues
    .map((cue, i) => {
      const fmt = (ms: number) => {
        const h = Math.floor(ms / 3600000);
        const m = Math.floor((ms % 3600000) / 60000);
        const s = Math.floor((ms % 60000) / 1000);
        const milli = ms % 1000;
        return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(milli).padStart(3, "0")}`;
      };
      return `${i + 1}\n${fmt(cue.startMs)} --> ${fmt(cue.endMs)}\n${cue.text}`;
    })
    .join("\n\n") + "\n";
}

export async function writeCaptionsFile(file: string, cues: CaptionCue[], format: "srt" | "vtt"): Promise<void> {
  await writeAtomic(file, captionsFromCues(cues, format));
}

void parseSrt;
