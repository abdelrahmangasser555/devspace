import { performance } from "node:perf_hooks";
import { doctor, type DoctorReport } from "./doctor.js";
import type { SleepState } from "./layout.js";

export type WakeResult = {
  state: SleepState;
  wakeMs: number;
  report: DoctorReport;
};

const state = new Map<string, SleepState>();

export function sleepStateFor(userId: string): SleepState {
  return state.get(userId) ?? "sleeping";
}

export function markSleeping(userId: string): void {
  state.set(userId, "sleeping");
}

/**
 * Simulated scale-from-zero: mark the user awake and repair the layout.
 * Used in CI. Real Kata cold start is 3–15 s on hardware and is not gated here.
 */
export async function simulateWake(userId: string, options: { repair?: boolean } = {}): Promise<WakeResult> {
  const started = performance.now();
  const report = await doctor(userId, { repair: options.repair !== false });
  state.set(userId, "awake");
  return {
    state: "awake",
    wakeMs: performance.now() - started,
    report,
  };
}

export function resetSleepState(): void {
  state.clear();
}
