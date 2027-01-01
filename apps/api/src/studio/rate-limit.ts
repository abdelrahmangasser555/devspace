import { STUDIO_LIMITS } from "@devspace/studio-kit";

const MINUTE = 60_000;
const TEN_MIN = 10 * MINUTE;
const DAY = 24 * 60 * MINUTE;

type Window = { startedAt: number; count: number };

const reads = new Map<string, Window>();
const edits = new Map<string, Window>();
const heavyTen = new Map<string, Window>();
const heavyDay = new Map<string, Window>();

function hit(map: Map<string, Window>, userId: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const current = map.get(userId);
  if (!current || now - current.startedAt >= windowMs) {
    map.set(userId, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= max) return false;
  current.count += 1;
  return true;
}

export type StudioAdmit = "ok" | "user";

export function admitStudio(userId: string, kind: "read" | "edit" | "heavy"): StudioAdmit {
  const allowOverride = process.env.NODE_ENV !== "test";
  if (kind === "read") {
    const maxReads = (allowOverride && Number(process.env.STUDIO_MAX_READS_PER_MIN)) || STUDIO_LIMITS.maxReadsPerMinute;
    return hit(reads, userId, maxReads, MINUTE) ? "ok" : "user";
  }
  if (kind === "edit") {
    return hit(edits, userId, STUDIO_LIMITS.maxEditsPerMinute, MINUTE) ? "ok" : "user";
  }
  const maxTen = (allowOverride && Number(process.env.STUDIO_MAX_HEAVY_PER_10M)) || STUDIO_LIMITS.maxHeavyJobsPerTenMinutes;
  if (!hit(heavyTen, userId, maxTen, TEN_MIN)) return "user";
  if (!hit(heavyDay, userId, STUDIO_LIMITS.maxHeavyJobsPerDay, DAY)) return "user";
  return "ok";
}

export function resetStudioRateLimits(): void {
  reads.clear();
  edits.clear();
  heavyTen.clear();
  heavyDay.clear();
}
