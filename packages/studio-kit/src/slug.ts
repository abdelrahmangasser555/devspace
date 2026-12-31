import { StudioError } from "./errors.js";
import { STUDIO_LIMITS } from "./limits.js";

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function slugify(input: string): string {
  const ascii = input
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, STUDIO_LIMITS.maxSlugLength);
  if (!ascii || !SLUG.test(ascii)) {
    throw new StudioError("invalid_slug", "Names must use lowercase letters, digits, and hyphens.");
  }
  return ascii;
}

export function assertSlug(value: string): string {
  if (!SLUG.test(value) || value.length > STUDIO_LIMITS.maxSlugLength) {
    throw new StudioError("invalid_slug", "Names must use lowercase letters, digits, and hyphens.");
  }
  return value;
}

export function sanitiseTitle(value: string): string {
  const cleaned = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  if (!cleaned) throw new StudioError("invalid_title", "A title is required.");
  if (cleaned.length > STUDIO_LIMITS.maxTitleLength) {
    throw new StudioError("invalid_title", `Titles must be at most ${STUDIO_LIMITS.maxTitleLength} characters.`);
  }
  return cleaned;
}
