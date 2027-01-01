import { promises as fs } from "node:fs";

const CANDIDATES = [
  process.env.DEVSPACE_STUDIO_CHROME,
  process.env.CHROME_PATH,
  process.env.PUPPETEER_EXECUTABLE_PATH,
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/lib/chromium/chromium",
  "/usr/local/bin/chromium",
  "/usr/local/bin/google-chrome",
  "/usr/local/bin/google-chrome-stable",
  "/opt/google/chrome/chrome",
];

/** Locate a Chromium-family binary for marp-cli. Never downloads a browser. */
export async function findChromium(): Promise<string | null> {
  for (const candidate of CANDIDATES) {
    if (!candidate) continue;
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // try next
    }
  }
  try {
    const playwright = await import("playwright");
    const exe = playwright.chromium.executablePath();
    await fs.access(exe);
    return exe;
  } catch {
    return null;
  }
}

export function pdfEnginePreference(): "marp-cli" | "pdflib" | "auto" {
  const raw = (process.env.DEVSPACE_STUDIO_PDF_ENGINE ?? "auto").trim().toLowerCase();
  if (raw === "pdflib" || raw === "pdf-lib") return "pdflib";
  if (raw === "marp-cli" || raw === "playwright" || raw === "chromium") return "marp-cli";
  return "auto";
}
