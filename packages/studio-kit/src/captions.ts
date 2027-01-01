import { StudioError } from "./errors.js";

export type CaptionCue = { startMs: number; endMs: number; text: string };

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export function parseSrt(input: string): CaptionCue[] {
  const text = input.replace(CONTROL, "").replace(/^\uFEFF/, "");
  const blocks = text.split(/\r?\n\r?\n/);
  const cues: CaptionCue[] = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/).filter((l) => l.length);
    if (lines.length < 2) continue;
    const time = lines.find((l) => l.includes("-->"));
    if (!time) continue;
    const m = /(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/.exec(time);
    if (!m) continue;
    const startMs = hms(m[1], m[2], m[3], m[4]);
    const endMs = hms(m[5], m[6], m[7], m[8]);
    const body = lines.slice(lines.indexOf(time) + 1).join("\n").trim();
    if (body) cues.push({ startMs, endMs, text: body.slice(0, 500) });
  }
  if (cues.length > 2000) throw new StudioError("too_many_cues", "Too many captions.");
  return cues;
}

export function toWebVtt(cues: CaptionCue[]): string {
  const body = cues
    .map((cue) => `${fmt(cue.startMs)} --> ${fmt(cue.endMs)}\n${cue.text.replace(/-->/g, "→")}`)
    .join("\n\n");
  return `WEBVTT\n\n${body}\n`;
}

function hms(h: string, m: string, s: string, ms: string): number {
  const milli = (ms + "000").slice(0, 3);
  return Number(h) * 3600000 + Number(m) * 60000 + Number(s) * 1000 + Number(milli);
}

function fmt(ms: number): string {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const milli = ms % 1000;
  return `${pad(h)}:${pad(m)}:${pad(s)}.${String(milli).padStart(3, "0")}`;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
