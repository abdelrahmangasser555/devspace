export type StudioAppId =
  | "video"
  | "presentations"
  | "finance"
  | "documents"
  | "diagrams"
  | "data"
  | "images"
  | "audio";

export type StudioOpenIntent = {
  appId: StudioAppId;
  path: string;
  ts: number;
};

const EVENT_NAME = "devspace:studio-open";
let pendingIntent: StudioOpenIntent | null = null;

/** Convert an Explorer path (e.g. "/demo/clip.mp4") into a virtual Studio workspace path ("/workspaces/demo/clip.mp4"). */
export function toStudioWorkspacePath(rawPath: string): string {
  const clean = rawPath.trim().replace(/\\/g, "/");
  if (!clean) return "/workspaces";
  if (clean.startsWith("/workspaces/")) return clean;
  if (clean === "/workspaces") return clean;
  return "/workspaces" + (clean.startsWith("/") ? clean : "/" + clean);
}

/** Pick the right Studio player app for a file extension, or null if not a Studio media/document type. */
export function studioAppForPath(filePath: string): StudioAppId | null {
  const lower = filePath.toLowerCase();
  if (/\.(mp4|webm|mov|m4v|mkv|avi)$/.test(lower)) return "video";
  if (/\.(mp3|wav|ogg|m4a|flac)$/.test(lower)) return "audio";
  if (/\.(png|jpe?g|webp|avif|gif|bmp)$/.test(lower)) return "images";
  if (/\.(mmd|mermaid|d2|svg)$/.test(lower)) return "diagrams";
  if (/\.(parquet|ndjson|jsonl)$/.test(lower)) return "data";
  if (/\.(docx|doc|odt|rtf)$/.test(lower)) return "documents";
  if (/\.(pdf|pptx|ppt)$/.test(lower) || /\.(deck|slides)\.html$/.test(lower)) {
    if (lower.endsWith(".pdf") && lower.includes("/documents/")) return "documents";
    return "presentations";
  }
  if (/\.(xlsx|xls|csv|tsv)$/.test(lower) || /\.report\.html$/.test(lower)) return "finance";
  if (lower.endsWith(".html")) {
    if (lower.includes("/presentations/") || lower.includes("deck") || lower.includes("slides")) return "presentations";
    if (lower.includes("/finance/") || lower.includes("report") || lower.includes("model")) return "finance";
    if (lower.includes("/documents/")) return "documents";
  }
  return null;
}

export function studioAppLabel(appId: StudioAppId): string {
  switch (appId) {
    case "video":
      return "Video";
    case "presentations":
      return "Slides";
    case "finance":
      return "Finance";
    case "documents":
      return "Docs";
    case "diagrams":
      return "Diagrams";
    case "data":
      return "Data";
    case "images":
      return "Images";
    case "audio":
      return "Audio";
  }
}

export function requestOpenInStudio(appId: StudioAppId, filePath: string, openApp?: (id: string) => void): void {
  const intent: StudioOpenIntent = { appId, path: toStudioWorkspacePath(filePath), ts: Date.now() };
  pendingIntent = intent;
  openApp?.(appId);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<StudioOpenIntent>(EVENT_NAME, { detail: intent }));
  }
}

export function consumeStudioOpenIntent(appId: StudioAppId): StudioOpenIntent | null {
  if (pendingIntent && pendingIntent.appId === appId) {
    const out = pendingIntent;
    pendingIntent = null;
    return out;
  }
  return null;
}

export function subscribeStudioOpenIntent(appId: StudioAppId, onOpen: (path: string) => void): () => void {
  const initial = consumeStudioOpenIntent(appId);
  if (initial) onOpen(initial.path);
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<StudioOpenIntent>).detail;
    if (detail && detail.appId === appId) {
      pendingIntent = null;
      onOpen(detail.path);
    }
  };
  window.addEventListener(EVENT_NAME, handler);
  return () => window.removeEventListener(EVENT_NAME, handler);
}
