import { SkillError } from "./types.js";
import { SKILL_LIMITS } from "./limits.js";

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function slugify(input: string): string {
  const trimmed = input.trim().toLowerCase();
  const ascii = trimmed
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SKILL_LIMITS.maxSlugLength);
  if (!ascii || !SLUG.test(ascii)) {
    throw new SkillError("invalid_slug", "Skill names must use lowercase letters, digits, and hyphens.");
  }
  return ascii;
}

export function assertSlug(value: string): string {
  if (!SLUG.test(value) || value.length > SKILL_LIMITS.maxSlugLength) {
    throw new SkillError("invalid_slug", "Skill names must use lowercase letters, digits, and hyphens.");
  }
  return value;
}
