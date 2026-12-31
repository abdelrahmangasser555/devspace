import { readFile } from "node:fs/promises";

export async function rssBytesForPid(pid: number | null | undefined): Promise<number | null> {
  if (!pid || pid <= 0) return null;
  try {
    const status = await readFile(`/proc/${pid}/status`, "utf8");
    const match = status.match(/^VmRSS:\s+(\d+)\s+kB/m);
    if (!match) return null;
    return Number(match[1]) * 1024;
  } catch {
    return null;
  }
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
