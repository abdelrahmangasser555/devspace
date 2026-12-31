import { BrainError } from "./types.js";
import { BRAIN_LIMITS, RESERVED_PROJECT_SLUGS } from "./limits.js";

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function slugify(input: string): string {
  const trimmed = input.trim().toLowerCase();
  const ascii = trimmed
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, BRAIN_LIMITS.maxSlugLength);
  if (!ascii || !SLUG.test(ascii)) {
    throw new BrainError("invalid_slug", "Names must use lowercase letters, digits, and hyphens.");
  }
  if (RESERVED_PROJECT_SLUGS.has(ascii)) {
    throw new BrainError("reserved_slug", `"${ascii}" is reserved by the brain layout.`);
  }
  return ascii;
}

export function assertSlug(value: string): string {
  if (!SLUG.test(value) || value.length > BRAIN_LIMITS.maxSlugLength) {
    throw new BrainError("invalid_slug", "Names must use lowercase letters, digits, and hyphens.");
  }
  if (RESERVED_PROJECT_SLUGS.has(value)) {
    throw new BrainError("reserved_slug", `"${value}" is reserved by the brain layout.`);
  }
  return value;
}

export function assertDay(value: string): string {
  if (!DAY.test(value)) {
    throw new BrainError("invalid_day", "Days must be YYYY-MM-DD.");
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new BrainError("invalid_day", "Days must be a real calendar date.");
  }
  return value;
}

export function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function utcWeekday(day: string): string {
  const [year, month, date] = assertDay(day).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date)).toLocaleDateString("en-GB", {
    weekday: "long",
    timeZone: "UTC",
  });
}

export function yesterdayUtc(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
  return utcDay(d);
}
