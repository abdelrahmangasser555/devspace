import { spawn, type ChildProcess } from "node:child_process";
import { StudioError } from "./errors.js";

export type SpawnResult = {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
};

export function commandAvailable(bin: string): Promise<boolean> {
  return tryVersion(bin, "-version").then((ok) => (ok ? true : tryVersion(bin, "--version")));
}

function tryVersion(bin: string, flag: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(bin, [flag], { stdio: "ignore", shell: false });
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // gone
      }
      resolve(false);
    }, 5_000);
    child.once("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code === 0 || code === 1);
    });
  });
}

/** Spawn with a fixed argv. Never `shell: true`. Kills the process group on timeout. */
export function spawnArgv(
  file: string,
  args: string[],
  options: { cwd?: string; timeoutMs: number; stdin?: Buffer; env?: NodeJS.ProcessEnv; isolateEnv?: boolean },
): Promise<SpawnResult> & { child: ChildProcess | null } {
  let child: ChildProcess | null = null;
  const promise = new Promise<SpawnResult>((resolve, reject) => {
    child = spawn(file, args, {
      cwd: options.cwd,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...(options.isolateEnv ? {} : process.env), ...options.env, PATH: process.env.PATH },
      detached: process.platform !== "win32",
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout?.on("data", (chunk) => stdout.push(chunk as Buffer));
    child.stderr?.on("data", (chunk) => stderr.push(chunk as Buffer));
    if (options.stdin) child.stdin?.end(options.stdin);
    else child.stdin?.end();

    const timer = setTimeout(() => {
      killTree(child);
      resolve({
        code: null,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
        timedOut: true,
      });
    }, options.timeoutMs);

    child.once("error", (err) => {
      clearTimeout(timer);
      reject(new StudioError("spawn_failed", err.message, 500));
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve({
        code,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
        timedOut: false,
      });
    });
  });
  return Object.assign(promise, { child });
}

export function killTree(child: ChildProcess | null): void {
  if (!child || child.killed) return;
  const pid = child.pid;
  if (pid && process.platform !== "win32") {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      try {
        child.kill("SIGKILL");
      } catch {
        // already gone
      }
    }
  } else {
    try {
      child.kill("SIGKILL");
    } catch {
      // already gone
    }
  }
}
