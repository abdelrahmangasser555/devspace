import { readFileSync } from "node:fs";

export type JobMetrics = { wallMs: number; peakRss: number };

function rssNow(): number {
  return process.memoryUsage().rss;
}

/** Sample wall time and peak RSS of this process (and optional child pids via /proc). */
export async function withJobMetrics<T>(
  fn: () => Promise<T>,
  childPids: () => Array<number | undefined | null> = () => [],
): Promise<{ result: T } & JobMetrics> {
  const started = Date.now();
  let peakRss = rssNow();
  const sample = () => {
    peakRss = Math.max(peakRss, rssNow());
    for (const pid of childPids()) {
      if (!pid) continue;
      try {
        const status = readFileSync(`/proc/${pid}/status`, "utf8");
        const match = status.match(/VmHWM:\s+(\d+)\s+kB/);
        if (match) peakRss = Math.max(peakRss, Number(match[1]) * 1024);
      } catch {
        // process gone or not Linux
      }
    }
  };
  const timer = setInterval(sample, 25);
  try {
    const result = await fn();
    sample();
    return { result, wallMs: Date.now() - started, peakRss };
  } finally {
    clearInterval(timer);
  }
}

export function flagEnabled(name: string): boolean {
  const raw = (process.env[name] ?? "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}
