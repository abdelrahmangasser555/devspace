import { StudioError } from "./errors.js";
import { STUDIO_LIMITS, VIDEO_ASPECTS } from "./limits.js";
import { sanitiseTitle } from "./slug.js";

export type VideoAspect = keyof typeof VIDEO_ASPECTS;
export type VideoFit = "contain" | "cover" | "stretch";
export type VideoTransition = { type: "fade" | "none"; durationMs: number };

export type TimelineClip = {
  id: string;
  src: string;
  inMs: number;
  outMs: number;
  fit: VideoFit;
  speed: number;
  volume: number;
  transition?: VideoTransition;
};

export type TimelineAudio = {
  id: string;
  src: string;
  startMs: number;
  gainDb: number;
  fadeInMs: number;
  fadeOutMs: number;
};

export type TimelineOverlay = {
  id: string;
  type: "title" | "image";
  text?: string;
  src?: string;
  startMs: number;
  endMs: number;
  position: "center" | "top" | "bottom";
};

export type TimelineCaption = {
  lang: string;
  src: string;
  burnIn: boolean;
};

export type VideoTimeline = {
  schemaVersion: 1;
  width: number;
  height: number;
  fps: number;
  video: TimelineClip[];
  audio: TimelineAudio[];
  overlays: TimelineOverlay[];
  captions: TimelineCaption[];
};

const ID = /^[a-zA-Z0-9_-]{1,40}$/;
const LANG = /^[a-z]{2}(?:-[A-Z]{2})?$/;

function intMs(value: unknown, label: string, min = 0, max = STUDIO_LIMITS.maxOutputMs): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new StudioError("invalid_timeline", `${label} must be an integer between ${min} and ${max} ms.`);
  }
  return value;
}

function clipId(value: unknown): string {
  if (typeof value !== "string" || !ID.test(value)) {
    throw new StudioError("invalid_timeline", "Clip ids must be short letters, digits, underscores or hyphens.");
  }
  return value;
}

function srcPath(value: unknown): string {
  if (typeof value !== "string" || value.includes("\0") || value.length > 1024) {
    throw new StudioError("invalid_timeline", "A media path is required.");
  }
  const trimmed = value.trim().replace(/\\/g, "/");
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("file:") || trimmed.includes("://")) {
    throw new StudioError("remote_forbidden", "Remote media URLs are not allowed.");
  }
  if (trimmed.includes("concat:") || trimmed.includes("subfile:") || /\.m3u8?$/i.test(trimmed) || /\.mpd$/i.test(trimmed)) {
    throw new StudioError("invalid_media", "Playlists and concat scripts are not allowed as media sources.");
  }
  return trimmed;
}

export function parseTimeline(input: unknown): VideoTimeline {
  if (!input || typeof input !== "object") throw new StudioError("invalid_timeline", "timeline.json is required.");
  const raw = input as Record<string, unknown>;
  const width = Number(raw.width);
  const height = Number(raw.height);
  const fps = Number(raw.fps);
  if (!Number.isInteger(width) || width < 16 || width > STUDIO_LIMITS.maxVideoWidth) {
    throw new StudioError("invalid_timeline", "Width is out of range.");
  }
  if (!Number.isInteger(height) || height < 16 || height > STUDIO_LIMITS.maxVideoHeight) {
    throw new StudioError("invalid_timeline", "Height is out of range.");
  }
  if (!Number.isInteger(fps) || fps < 1 || fps > STUDIO_LIMITS.maxFps) {
    throw new StudioError("invalid_timeline", "Frame rate is out of range.");
  }
  const videoRaw = Array.isArray(raw.video) ? raw.video : [];
  const audioRaw = Array.isArray(raw.audio) ? raw.audio : [];
  const overlayRaw = Array.isArray(raw.overlays) ? raw.overlays : [];
  const captionRaw = Array.isArray(raw.captions) ? raw.captions : [];
  if (videoRaw.length > STUDIO_LIMITS.maxClips) throw new StudioError("too_many_clips", "Too many video clips.");
  if (audioRaw.length > STUDIO_LIMITS.maxAudioTracks) throw new StudioError("too_many_clips", "Too many audio tracks.");
  if (overlayRaw.length > STUDIO_LIMITS.maxOverlays) throw new StudioError("too_many_clips", "Too many overlays.");

  const video: TimelineClip[] = videoRaw.map((item, index) => {
    const clip = item as Record<string, unknown>;
    const inMs = intMs(clip.inMs ?? 0, `video[${index}].inMs`);
    const outMs = intMs(clip.outMs, `video[${index}].outMs`, 1);
    if (outMs <= inMs) throw new StudioError("invalid_timeline", "Clip outMs must be greater than inMs.");
    const speed = typeof clip.speed === "number" ? clip.speed : 1;
    if (speed < 0.25 || speed > 4) throw new StudioError("invalid_timeline", "Speed must be between 0.25 and 4.");
    const volume = typeof clip.volume === "number" ? clip.volume : 1;
    if (volume < 0 || volume > 2) throw new StudioError("invalid_timeline", "Volume must be between 0 and 2.");
    const fit = clip.fit === "cover" || clip.fit === "stretch" ? clip.fit : "contain";
    let transition: VideoTransition | undefined;
    if (clip.transition && typeof clip.transition === "object") {
      const t = clip.transition as Record<string, unknown>;
      const type = t.type === "fade" ? "fade" : "none";
      transition = { type, durationMs: intMs(t.durationMs ?? 0, "transition.durationMs", 0, 5000) };
    }
    return {
      id: clipId(clip.id ?? `c${index + 1}`),
      src: srcPath(clip.src),
      inMs,
      outMs,
      fit,
      speed,
      volume,
      transition,
    };
  });

  const audio: TimelineAudio[] = audioRaw.map((item, index) => {
    const track = item as Record<string, unknown>;
    return {
      id: clipId(track.id ?? `a${index + 1}`),
      src: srcPath(track.src),
      startMs: intMs(track.startMs ?? 0, `audio[${index}].startMs`),
      gainDb: typeof track.gainDb === "number" && track.gainDb >= -60 && track.gainDb <= 12 ? track.gainDb : 0,
      fadeInMs: intMs(track.fadeInMs ?? 0, "fadeInMs", 0, 10_000),
      fadeOutMs: intMs(track.fadeOutMs ?? 0, "fadeOutMs", 0, 10_000),
    };
  });

  const overlays: TimelineOverlay[] = overlayRaw.map((item, index) => {
    const overlay = item as Record<string, unknown>;
    const type = overlay.type === "image" ? "image" : "title";
    const startMs = intMs(overlay.startMs ?? 0, "overlay.startMs");
    const endMs = intMs(overlay.endMs ?? startMs + 1000, "overlay.endMs", startMs + 1);
    const position = overlay.position === "top" || overlay.position === "bottom" ? overlay.position : "center";
    const text = type === "title" ? sanitiseTitle(String(overlay.text ?? "Title")) : undefined;
    const src = type === "image" ? srcPath(overlay.src) : undefined;
    return { id: clipId(overlay.id ?? `o${index + 1}`), type, text, src, startMs, endMs, position };
  });

  const captions: TimelineCaption[] = captionRaw.map((item) => {
    const cap = item as Record<string, unknown>;
    const lang = String(cap.lang ?? "en");
    if (!LANG.test(lang)) throw new StudioError("invalid_timeline", "Caption language must be like en or en-GB.");
    return { lang, src: srcPath(cap.src), burnIn: Boolean(cap.burnIn) };
  });

  const durationMs = video.reduce((sum, clip) => sum + (clip.outMs - clip.inMs) / clip.speed, 0);
  if (durationMs > STUDIO_LIMITS.maxOutputMs) {
    throw new StudioError("too_long", "Rendered video may be at most 20 minutes.");
  }

  return {
    schemaVersion: 1,
    width,
    height,
    fps,
    video,
    audio,
    overlays,
    captions,
  };
}

export function emptyTimeline(aspect: VideoAspect = "16:9"): VideoTimeline {
  const size = VIDEO_ASPECTS[aspect];
  return { schemaVersion: 1, width: size.width, height: size.height, fps: 30, video: [], audio: [], overlays: [], captions: [] };
}

export function timelineDurationMs(timeline: VideoTimeline): number {
  return Math.round(timeline.video.reduce((sum, clip) => sum + (clip.outMs - clip.inMs) / clip.speed, 0));
}

export type VideoEditOp =
  | { op: "add"; clip: TimelineClip }
  | { op: "remove"; id: string }
  | { op: "trim"; id: string; inMs: number; outMs: number }
  | { op: "split"; id: string; atMs: number }
  | { op: "reorder"; ids: string[] }
  | { op: "speed"; id: string; speed: number };

export function applyVideoOps(timeline: VideoTimeline, ops: VideoEditOp[]): VideoTimeline {
  if (ops.length > 50) throw new StudioError("too_many_ops", "At most 50 edit operations per request.");
  let next = { ...timeline, video: [...timeline.video], audio: [...timeline.audio], overlays: [...timeline.overlays], captions: [...timeline.captions] };
  for (const op of ops) {
    if (op.op === "add") {
      next.video.push(parseTimeline({ ...next, video: [op.clip] }).video[0]);
    } else if (op.op === "remove") {
      next.video = next.video.filter((clip) => clip.id !== op.id);
    } else if (op.op === "trim") {
      next.video = next.video.map((clip) => (clip.id === op.id ? { ...clip, inMs: op.inMs, outMs: op.outMs } : clip));
    } else if (op.op === "split") {
      const index = next.video.findIndex((clip) => clip.id === op.id);
      if (index < 0) throw new StudioError("not_found", "Clip not found.", 404);
      const clip = next.video[index];
      if (op.atMs <= clip.inMs || op.atMs >= clip.outMs) {
        throw new StudioError("invalid_timeline", "Split point must be inside the clip.");
      }
      const left = { ...clip, id: `${clip.id}_a`, outMs: op.atMs };
      const right = { ...clip, id: `${clip.id}_b`, inMs: op.atMs };
      next.video.splice(index, 1, left, right);
    } else if (op.op === "reorder") {
      const map = new Map(next.video.map((clip) => [clip.id, clip]));
      const ordered: TimelineClip[] = [];
      for (const id of op.ids) {
        const clip = map.get(id);
        if (!clip) throw new StudioError("not_found", "Clip not found.", 404);
        ordered.push(clip);
        map.delete(id);
      }
      next.video = [...ordered, ...map.values()];
    } else if (op.op === "speed") {
      if (op.speed < 0.25 || op.speed > 4) throw new StudioError("invalid_timeline", "Speed must be between 0.25 and 4.");
      next.video = next.video.map((clip) => (clip.id === op.id ? { ...clip, speed: op.speed } : clip));
    }
  }
  return parseTimeline(next);
}
