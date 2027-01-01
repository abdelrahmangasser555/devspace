const DESKTOP_WEB_ORIGINS = [
  "http://127.0.0.1:1420",
  "http://127.0.0.1:1421",
  "http://localhost:1420",
  "http://localhost:1421",
];

const LEGACY_SHELL_ORIGINS = ["http://localhost:3002", "http://localhost:3003"];

/** Extra browser origins for K3s Ingress hostnames (comma or whitespace separated). */
export function parseCorsOrigins(raw = process.env.CORS_ORIGINS ?? ""): string[] {
  return raw
    .split(/[,\s]+/)
    .map((value) => value.trim())
    .filter(Boolean);
}

export function localAppOrigins(
  adminOrigin: string,
  developerOrigin: string,
  extra: string[] = parseCorsOrigins(),
): string[] {
  return [...new Set([adminOrigin, developerOrigin, ...LEGACY_SHELL_ORIGINS, ...DESKTOP_WEB_ORIGINS, ...extra])];
}
