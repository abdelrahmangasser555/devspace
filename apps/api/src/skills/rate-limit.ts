import { SKILL_LIMITS } from "@devspace/skills-kit";

const WINDOW_MS = 60 * 60 * 1000;
const GLOBAL_IN_FLIGHT = 24;
const PER_USER_IN_FLIGHT = 2;

type Window = { startedAt: number; count: number };

const uploads = new Map<string, Window>();
const installs = new Map<string, Window>();
let globalInFlight = 0;
const userInFlight = new Map<string, number>();

function hit(map: Map<string, Window>, userId: string, max: number): boolean {
  const now = Date.now();
  const current = map.get(userId);
  if (!current || now - current.startedAt >= WINDOW_MS) {
    map.set(userId, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= max) return false;
  current.count += 1;
  return true;
}

export type SkillRateLimit = "ok" | "user" | "busy";

export function admitSkillMutation(userId: string, kind: "upload" | "install"): SkillRateLimit {
  const running = userInFlight.get(userId) ?? 0;
  if (globalInFlight >= GLOBAL_IN_FLIGHT || running >= PER_USER_IN_FLIGHT) return "busy";
  const allowed =
    kind === "upload"
      ? hit(uploads, userId, SKILL_LIMITS.maxUploadsPerHour)
      : hit(installs, userId, SKILL_LIMITS.maxInstallsPerHour);
  if (!allowed) return "user";
  globalInFlight += 1;
  userInFlight.set(userId, running + 1);
  return "ok";
}

export function releaseSkillMutation(userId: string): void {
  globalInFlight = Math.max(0, globalInFlight - 1);
  const running = (userInFlight.get(userId) ?? 1) - 1;
  if (running <= 0) userInFlight.delete(userId);
  else userInFlight.set(userId, running);
}

export function resetSkillRateLimits(): void {
  uploads.clear();
  installs.clear();
  globalInFlight = 0;
  userInFlight.clear();
}

export function skillRateLimitSnapshot(): { globalInFlight: number; users: number } {
  return { globalInFlight, users: userInFlight.size };
}
