import { existsSync, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import { STUDIO_LIMITS, spawnArgv, killTree, commandAvailable } from "@devspace/studio-kit";
import { appendBrainLog } from "../brain/workspace.js";
import { claimNextJob, finishJob, getJob, type JobRow } from "./store.js";

type Running = { jobId: string; workDir: string; kill: () => void };

const running = new Map<string, Running>();
let drainScheduled = false;
let draining = false;
let poolRef: Pool | null = null;

export function studioIdleSnapshot(): { running: number; drainScheduled: boolean; hasInterval: boolean } {
  return { running: running.size, drainScheduled, hasInterval: false };
}

export function startStudioDispatcher(pool: Pool): { stop: () => void } {
  poolRef = pool;
  scheduleStudioDrain();
  return {
    stop() {
      poolRef = null;
      for (const item of running.values()) item.kill();
      running.clear();
    },
  };
}

export function scheduleStudioDrain(): void {
  if (drainScheduled || !poolRef) return;
  drainScheduled = true;
  setImmediate(() => {
    drainScheduled = false;
    void drainOnce();
  });
}

function timeoutFor(kind: string, payload: Record<string, unknown>): number {
  if (process.env.NODE_ENV === "test" && typeof payload.__testTimeoutMs === "number") {
    return payload.__testTimeoutMs;
  }
  if (kind === "video_probe") return STUDIO_LIMITS.probeTimeoutMs;
  if (kind === "video_preview") return STUDIO_LIMITS.previewTimeoutMs;
  if (kind === "video_render") return STUDIO_LIMITS.videoTimeoutMs;
  if (kind.startsWith("slides") || kind === "document_pdf") return STUDIO_LIMITS.slidesTimeoutMs;
  if (kind === "audio_transcribe") return STUDIO_LIMITS.transcribeTimeoutMs;
  if (kind.startsWith("audio_")) return STUDIO_LIMITS.audioTimeoutMs;
  if (kind.startsWith("docs_") || kind.startsWith("diagrams_") || kind.startsWith("data_") || kind.startsWith("images_")) {
    return STUDIO_LIMITS.documentTimeoutMs;
  }
  return STUDIO_LIMITS.financeTimeoutMs;
}

function executor(): "inline" | "local" | "k8s" {
  const raw = (process.env.STUDIO_EXECUTOR ?? (process.env.NODE_ENV === "test" ? "inline" : "local")).trim();
  if (raw === "k8s" || raw === "local" || raw === "inline") return raw;
  return "local";
}

async function drainOnce(): Promise<void> {
  if (draining || !poolRef) return;
  draining = true;
  try {
    for (;;) {
      const job = await claimNextJob(poolRef);
      if (!job) break;
      void runClaimed(poolRef, job);
      if (running.size >= 5) break;
    }
  } finally {
    draining = false;
  }
}

async function runClaimed(pool: Pool, job: JobRow): Promise<void> {
  const payload = (job.payload ?? {}) as Record<string, unknown>;
  const timeoutMs = timeoutFor(job.kind, payload);
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), `studio-${job.id}-`));
  const outputDir = path.join(workDir, "out");
  await fs.mkdir(outputDir, { recursive: true });
  let killed = false;
  const handle: Running = {
    jobId: job.id,
    workDir,
    kill() {
      killed = true;
    },
  };
  running.set(job.id, handle);
  try {
    const latest = await getJob(pool, null, job.id);
    if (!latest || latest.state === "cancelled") {
      await finishJob(pool, job.id, "cancelled", { error: "cancelled" });
      return;
    }
    if (process.env.NODE_ENV === "test" && typeof payload.__testHangMs === "number") {
      const spawned = spawnArgv("sleep", [String(Math.max(1, Math.ceil(payload.__testHangMs / 1000)))], {
        timeoutMs,
        cwd: workDir,
      });
      handle.kill = () => {
        killed = true;
        killTree(spawned.child);
      };
      const result = await spawned;
      if (killed) {
        await finishJob(pool, job.id, "cancelled", { error: "cancelled" });
        return;
      }
      if (result.timedOut) {
        await finishJob(pool, job.id, "failed", { error: "timeout" });
        return;
      }
      await finishJob(pool, job.id, "succeeded", { progress: 100, outputPath: null });
      return;
    }
    if (job.kind === "document_pdf" || job.kind === "slides_import_pptx") {
      const hasSoffice = await commandAvailable("soffice");
      if (!hasSoffice) {
        await finishJob(pool, job.id, "failed", { error: "unsupported_conversion" });
        return;
      }
    }
    const mode = executor();
    if (mode === "k8s") {
      await finishJob(pool, job.id, "failed", { error: "k8s_executor_not_applied_in_api_process" });
      return;
    }
    const timer = setTimeout(() => {
      killed = true;
      handle.kill();
    }, timeoutMs);
    try {
      const result =
        mode === "local"
          ? await runLocalWorker({
              kind: job.kind,
              workDir,
              outputDir,
              payload,
              timeoutMs,
              onSpawn(kill) {
                handle.kill = () => {
                  killed = true;
                  kill();
                };
              },
            })
          : await (await import("@devspace/studio-kit/worker")).runWorkerJob({
              kind: job.kind,
              workDir,
              outputDir,
              payload,
            });
      if (killed) {
        await finishJob(pool, job.id, "failed", { error: "timeout" });
        return;
      }
      const outputPath = typeof payload.outputVirtual === "string" ? payload.outputVirtual : result.outputPath;
      if (typeof payload.publishTo === "string") {
        const dest = payload.publishTo;
        await fs.mkdir(dest, { recursive: true }).catch(() => undefined);
        let destIsDir = false;
        try {
          destIsDir = (await fs.stat(dest)).isDirectory();
        } catch {
          destIsDir = false;
        }
        if (destIsDir) {
          await fs.cp(outputDir, dest, { recursive: true });
        } else if (result.outputPath) {
          await fs.mkdir(path.dirname(dest), { recursive: true });
          await fs.copyFile(result.outputPath, dest);
        }
      }
      await finishJob(pool, job.id, "succeeded", { progress: 100, outputPath });
      if (typeof payload.brainLog === "string") {
        try {
          await appendBrainLog(pool, { id: job.user_id, name: "studio" }, {
            kind: "harness",
            body: payload.brainLog,
            source: "system",
            day: new Date().toISOString().slice(0, 10),
            projectSlug: typeof payload.project === "string" ? payload.project : undefined,
            metadata: { jobId: job.id, kind: job.kind },
          });
        } catch {
          // Brain volume may be unmounted.
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 400) : "job failed";
    await finishJob(pool, job.id, killed ? "failed" : "failed", { error: killed ? "timeout" : message });
  } finally {
    running.delete(job.id);
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    scheduleStudioDrain();
  }
}

export async function cancelRunningJob(jobId: string): Promise<void> {
  const item = running.get(jobId);
  if (item) item.kill();
}

export async function dispatchStudioJobs(pool: Pool): Promise<{ claimed: boolean }> {
  poolRef = pool;
  scheduleStudioDrain();
  return { claimed: true };
}

function walkToRepo(startDir: string): string {
  let dir = startDir;
  for (let i = 0; i < 10; i += 1) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(startDir, "../../../..");
}

function findStudioWorker(): string {
  const repo = walkToRepo(path.dirname(fileURLToPath(import.meta.url)));
  const compiled = path.join(repo, "packages/studio-kit/dist/worker.js");
  return existsSync(compiled) ? compiled : "";
}

function findStudioWorkerSource(): string {
  const repo = walkToRepo(path.dirname(fileURLToPath(import.meta.url)));
  return path.join(repo, "packages/studio-kit/src/worker.ts");
}

/** Same worker CLI the Kata Job runs (`packages/studio-kit/dist/worker.js`). */
async function runLocalWorker(args: {
  kind: string;
  workDir: string;
  outputDir: string;
  payload: Record<string, unknown>;
  timeoutMs: number;
  onSpawn: (kill: () => void) => void;
}): Promise<{ outputPath: string; summary: Record<string, unknown> }> {
  const jobFile = path.join(args.workDir, "job.json");
  await fs.writeFile(
    jobFile,
    JSON.stringify({ kind: args.kind, workDir: args.workDir, outputDir: args.outputDir, payload: args.payload }),
  );
  const distWorker = process.env.DEVSPACE_STUDIO_WORKER || findStudioWorker();
  const workerArgv = distWorker
    ? ["--max-old-space-size=192", "--max-semi-space-size=8", distWorker, jobFile]
    : [...process.execArgv, findStudioWorkerSource(), jobFile];
  const spawned = spawnArgv(process.execPath, workerArgv, {
    timeoutMs: args.timeoutMs,
    cwd: args.workDir,
  });
  args.onSpawn(() => killTree(spawned.child));
  const result = await spawned;
  if (result.timedOut) throw new Error("timeout");
  const resultPath = path.join(args.outputDir, "result.json");
  let parsed: { ok?: boolean; outputPath?: string; summary?: Record<string, unknown>; error?: string } = {};
  try {
    parsed = JSON.parse(await fs.readFile(resultPath, "utf8")) as typeof parsed;
  } catch {
    parsed = {};
  }
  if (result.code !== 0 || parsed.ok === false) {
    throw new Error(parsed.error || "worker failed");
  }
  return { outputPath: parsed.outputPath ?? args.outputDir, summary: parsed.summary ?? {} };
}
