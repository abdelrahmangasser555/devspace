import { BRAIN_LIMITS } from "@devspace/brain-kit";

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const GLOBAL_IN_FLIGHT = 24;
const PER_USER_IN_FLIGHT = 2;

type Window = { startedAt: number; count: number };

const appendsHour = new Map<string, Window>();
const appendsMinute = new Map<string, Window>();
const moneyHour = new Map<string, Window>();
let globalInFlight = 0;
const userInFlight = new Map<string, number>();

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

export type BrainRateLimit = "ok" | "user" | "busy";

export function admitBrainMutation(userId: string, kind: "append" | "money"): BrainRateLimit {
  const running = userInFlight.get(userId) ?? 0;
  if (globalInFlight >= GLOBAL_IN_FLIGHT || running >= PER_USER_IN_FLIGHT) return "busy";
  if (kind === "append") {
    if (!hit(appendsMinute, userId, BRAIN_LIMITS.maxAppendsPerMinute, MINUTE_MS)) return "user";
    if (!hit(appendsHour, userId, BRAIN_LIMITS.maxAppendsPerHour, HOUR_MS)) return "user";
  } else if (!hit(moneyHour, userId, BRAIN_LIMITS.maxMoneyPerHour, HOUR_MS)) {
    return "user";
  }
  globalInFlight += 1;
  userInFlight.set(userId, running + 1);
  return "ok";
}

export function releaseBrainMutation(userId: string): void {
  globalInFlight = Math.max(0, globalInFlight - 1);
  const running = (userInFlight.get(userId) ?? 1) - 1;
  if (running <= 0) userInFlight.delete(userId);
  else userInFlight.set(userId, running);
}

export function resetBrainRateLimits(): void {
  appendsHour.clear();
  appendsMinute.clear();
  moneyHour.clear();
  globalInFlight = 0;
  userInFlight.clear();
}
