export function normalizeAuthPath(requestUrl: string): string | null {
  const pathOnly = requestUrl.split("?")[0] ?? "";
  let decoded = pathOnly;
  for (let i = 0; i < 3; i += 1) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      return null;
    }
  }
  if (!decoded.startsWith("/") || decoded.includes("\0") || decoded.includes("\\") || decoded.includes("%")) {
    return null;
  }
  const parts: string[] = [];
  for (const part of decoded.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
      continue;
    }
    parts.push(part.toLowerCase());
  }
  return `/${parts.join("/")}`;
}

export const ALLOWED_AUTH_ROUTES = new Set(["POST /api/auth/sign-in/email", "GET /api/auth/get-session"]);
