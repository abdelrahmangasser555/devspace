/** Deterministic JSON: sorted object keys, no insignificant whitespace. */

export function canonicalJson(value: unknown): string {
  return stringify(value);
}

function stringify(value: unknown): string {
  if (value === null) return "null";
  const t = typeof value;
  if (t === "number") {
    if (!Number.isFinite(value)) throw new Error("canonical JSON cannot encode non-finite numbers");
    return JSON.stringify(value);
  }
  if (t === "boolean") return value ? "true" : "false";
  if (t === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return "[" + value.map((item) => stringify(item)).join(",") + "]";
  }
  if (t === "object") {
    const keys = Object.keys(value as Record<string, unknown>).sort();
    return (
      "{" +
      keys
        .map((key) => JSON.stringify(key) + ":" + stringify((value as Record<string, unknown>)[key]))
        .join(",") +
      "}"
    );
  }
  throw new Error("canonical JSON cannot encode " + t);
}
