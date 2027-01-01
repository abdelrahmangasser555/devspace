import { LAUNCHER_LIMITS } from "@devspace/contracts";

const MINUTE = 60_000;

type Window = { startedAt: number; count: number };

const starts = new Map<string, Window>();
const reads = new Map<string, Window>();

function hit(map: Map<string, Window>, userId: string, max: number): boolean {
  const now = Date.now();
  const current = map.get(userId);
  if (!current || now - current.startedAt >= MINUTE) {
    map.set(userId, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= max) return false;
  current.count += 1;
  return true;
}

export type LauncherAdmit = "ok" | "user";

export function admitLauncher(userId: string, kind: "start" | "read"): LauncherAdmit {
  if (kind === "read") {
    return hit(reads, userId, LAUNCHER_LIMITS.readsPerMinute) ? "ok" : "user";
  }
  return hit(starts, userId, LAUNCHER_LIMITS.startsPerMinute) ? "ok" : "user";
}

export function releaseLauncherStart(): void {
  // Token-bucket only; nothing to release.
}

export function resetLauncherRateLimits(): void {
  starts.clear();
  reads.clear();
}

export function launcherRateSnapshot(): { starts: number; reads: number } {
  return { starts: starts.size, reads: reads.size };
}
