const SLUG_RE = /^[a-z][a-z0-9_]{0,62}$/;

/** Turn a connection label into a tool-namespace slug (`AWS prod` → `aws_prod`). */
export function slugFromLabel(label: string): string {
  const trimmed = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const compact = trimmed.replace(/_+/g, "_").slice(0, 48);
  if (!compact) return "conn";
  const withLetter = /^[a-z]/.test(compact) ? compact : `c_${compact}`;
  return withLetter;
}

export function assertSlug(slug: string): string {
  if (!SLUG_RE.test(slug)) {
    throw new Error("Connection slug must be lowercase letters, digits, and underscores.");
  }
  return slug;
}

export function isValidSlug(slug: string): boolean {
  return SLUG_RE.test(slug);
}

export function namespacedTool(slug: string, toolName: string): string {
  return `${slug}__${toolName}`;
}

export function splitNamespacedTool(name: string): { slug: string; toolName: string } | null {
  const idx = name.indexOf("__");
  if (idx <= 0) return null;
  const slug = name.slice(0, idx);
  const toolName = name.slice(idx + 2);
  if (!slug || !toolName) return null;
  return { slug, toolName };
}

export const LEGACY_TOOL_RE = /^(harness:[^:]+|cloud:cloud|conn:[^:]+|bridge:[^:]+):(.+)$/;

export function splitGatewayTool(name: string): { backendKey: string; toolName: string; kind: "legacy" | "slug" } | null {
  const legacy = LEGACY_TOOL_RE.exec(name);
  if (legacy) return { backendKey: legacy[1]!, toolName: legacy[2]!, kind: "legacy" };
  const namespaced = splitNamespacedTool(name);
  if (namespaced) return { backendKey: `slug:${namespaced.slug}`, toolName: namespaced.toolName, kind: "slug" };
  return null;
}
