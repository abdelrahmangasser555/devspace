import { StudioError } from "./errors.js";

/** Reject remote URLs, ffmpeg protocol tricks, and NUL in user-supplied media paths. */
export function assertLocalFileSrc(value: unknown, label = "path"): string {
  if (typeof value !== "string" || value.includes("\0") || value.length > 2048) {
    throw new StudioError("path_escape", `A ${label} is required.`);
  }
  const trimmed = value.trim().replace(/\\/g, "/");
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("file:") ||
    trimmed.includes("://")
  ) {
    throw new StudioError("remote_forbidden", "Remote media URLs are not allowed.");
  }
  if (trimmed.includes("concat:") || trimmed.includes("subfile:") || trimmed.includes("udp:") || trimmed.includes("rtmp:")) {
    throw new StudioError("invalid_media", "Protocol tricks are not allowed.");
  }
  return trimmed;
}
