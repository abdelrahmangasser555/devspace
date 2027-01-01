import path from "node:path";

const TABLE: Array<{ ext: string[]; mime: string; kind: string }> = [
  { ext: [".mp4"], mime: "video/mp4", kind: "video" },
  { ext: [".webm"], mime: "video/webm", kind: "video" },
  { ext: [".mov"], mime: "video/quicktime", kind: "video" },
  { ext: [".mkv"], mime: "video/x-matroska", kind: "video" },
  { ext: [".mp3"], mime: "audio/mpeg", kind: "audio" },
  { ext: [".wav"], mime: "audio/wav", kind: "audio" },
  { ext: [".m4a"], mime: "audio/mp4", kind: "audio" },
  { ext: [".ogg"], mime: "audio/ogg", kind: "audio" },
  { ext: [".pdf"], mime: "application/pdf", kind: "pdf" },
  { ext: [".pptx"], mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", kind: "pptx" },
  { ext: [".xlsx"], mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", kind: "xlsx" },
  { ext: [".csv"], mime: "text/csv", kind: "csv" },
  { ext: [".html", ".htm"], mime: "text/html", kind: "html" },
  { ext: [".png"], mime: "image/png", kind: "image" },
  { ext: [".jpg", ".jpeg"], mime: "image/jpeg", kind: "image" },
  { ext: [".gif"], mime: "image/gif", kind: "image" },
  { ext: [".webp"], mime: "image/webp", kind: "image" },
  { ext: [".svg"], mime: "image/svg+xml", kind: "image" },
  { ext: [".vtt"], mime: "text/vtt", kind: "other" },
  { ext: [".srt"], mime: "application/x-subrip", kind: "other" },
  { ext: [".json"], mime: "application/json", kind: "other" },
  { ext: [".md"], mime: "text/markdown", kind: "other" },
];

export function studioFileKind(filePath: string): { mime: string; kind: string } {
  const ext = path.extname(filePath).toLowerCase();
  const hit = TABLE.find((row) => row.ext.includes(ext));
  return hit ?? { mime: "application/octet-stream", kind: "other" };
}

export function parseByteRange(header: string | undefined, size: number): { start: number; end: number } | "unsatisfiable" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || header.includes(",")) return "unsatisfiable";
  const startRaw = match[1];
  const endRaw = match[2];
  if (!startRaw && !endRaw) return "unsatisfiable";
  if (!startRaw) {
    const suffix = Number(endRaw);
    if (!Number.isInteger(suffix) || suffix <= 0) return "unsatisfiable";
    const start = Math.max(0, size - suffix);
    return { start, end: size - 1 };
  }
  const start = Number(startRaw);
  const end = endRaw ? Number(endRaw) : size - 1;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || start >= size) {
    return "unsatisfiable";
  }
  return { start, end: Math.min(end, size - 1) };
}
