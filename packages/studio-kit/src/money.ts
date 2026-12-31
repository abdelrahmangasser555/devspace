import { StudioError } from "./errors.js";

/** Round half away from zero to an integer (minor units). */
export function roundHalfAway(value: number): number {
  if (!Number.isFinite(value)) throw new StudioError("invalid_amount", "Amount is not a number.");
  if (value >= 0) return Math.round(value);
  return -Math.round(-value);
}

export function assertMinor(value: unknown, label = "amount"): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    throw new StudioError("invalid_amount", `${label} must be a non-negative integer in minor units.`);
  }
  return value;
}

export function applyBps(amountMinor: number, bps: number): number {
  return roundHalfAway((amountMinor * bps) / 10_000);
}
