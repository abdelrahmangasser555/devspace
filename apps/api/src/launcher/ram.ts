import { readdir, readFile } from "node:fs/promises";

async function singleRssBytes(pid: number): Promise<number | null> {
  try {
    const status = await readFile(`/proc/${pid}/status`, "utf8");
    const match = status.match(/^VmRSS:\s+(\d+)\s+kB/m);
    if (!match) return null;
    return Number(match[1]) * 1024;
  } catch {
    return null;
  }
}

async function childPids(pid: number): Promise<number[]> {
  try {
    const tasks = await readdir(`/proc/${pid}/task`);
    const out: number[] = [];
    for (const tid of tasks) {
      const raw = await readFile(`/proc/${pid}/task/${tid}/children`, "utf8").catch(() => "");
      for (const tok of raw.trim().split(/\s+/)) {
        const n = Number(tok);
        if (Number.isInteger(n) && n > 0) out.push(n);
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function rssBytesForPid(pid: number | null | undefined): Promise<number | null> {
  if (!pid || pid <= 0) return null;
  const root = await singleRssBytes(pid);
  if (root === null) return null;
  const seen = new Set<number>([pid]);
  const queue = await childPids(pid);
  let total = root;
  while (queue.length > 0 && seen.size < 32) {
    const next = queue.shift()!;
    if (seen.has(next)) continue;
    seen.add(next);
    const bytes = await singleRssBytes(next);
    if (bytes !== null) total += bytes;
    for (const c of await childPids(next)) {
      if (!seen.has(c)) queue.push(c);
    }
  }
  return total;
}

export function processAlive(pid: number | null | undefined): boolean {
  if (!pid || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
