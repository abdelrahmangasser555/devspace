import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { StudioError } from "./errors.js";
import { spawnArgv } from "./spawn.js";

const BINS = ["soffice", "libreoffice"];

export async function findSoffice(): Promise<string | null> {
  for (const bin of BINS) {
    if (await binaryWorks(bin)) return bin;
  }
  return null;
}

async function binaryWorks(bin: string): Promise<boolean> {
  for (const flag of ["--version", "-version"]) {
    try {
      const result = await spawnArgv(bin, [flag], { timeoutMs: 8_000 });
      if (!result.timedOut && (result.code === 0 || result.code === 1)) return true;
    } catch {
      // try next flag
    }
  }
  return false;
}

/**
 * Convert a workspace Office file with LibreOffice headless.
 * Fixed argv, no shell, profile confined to workDir.
 */
export async function convertWithSoffice(options: {
  inputPath: string;
  outputDir: string;
  workDir: string;
  format?: "pdf" | "html";
  timeoutMs?: number;
}): Promise<{ outputPath: string }> {
  const bin = await findSoffice();
  if (!bin) {
    throw new StudioError("unsupported_conversion", "LibreOffice is not installed.", 400);
  }
  const format = options.format ?? "pdf";
  await fs.mkdir(options.outputDir, { recursive: true });
  const profileDir = path.join(options.workDir, "lo-profile");
  await fs.mkdir(profileDir, { recursive: true });
  const args = [
    "--headless",
    "--norestore",
    "--nolockcheck",
    "--nodefault",
    `-env:UserInstallation=${pathToFileURL(profileDir).href}`,
    "--convert-to",
    format,
    "--outdir",
    options.outputDir,
    options.inputPath,
  ];
  const result = await spawnArgv(bin, args, {
    timeoutMs: options.timeoutMs ?? 90_000,
    cwd: options.workDir,
    isolateEnv: true,
    env: {
      HOME: options.workDir,
      SAL_USE_VCLPLUGIN: "svp",
      ...(process.platform === "win32"
        ? { SystemRoot: process.env.SystemRoot, TEMP: options.workDir, TMP: options.workDir, USERPROFILE: options.workDir }
        : {}),
    },
  });
  if (result.timedOut) throw new StudioError("timeout", "LibreOffice timed out.", 504);
  if (result.code !== 0) {
    throw new StudioError("unsupported_conversion", "LibreOffice could not convert the file.", 400);
  }
  const base = path.basename(options.inputPath).replace(/\.[^.]+$/, "");
  const expected = path.join(options.outputDir, `${base}.${format}`);
  try {
    await fs.access(expected);
    return { outputPath: expected };
  } catch {
    const names = await fs.readdir(options.outputDir);
    const match = names.find((name) => name.toLowerCase().endsWith(`.${format}`));
    if (!match) throw new StudioError("unsupported_conversion", "LibreOffice produced no output.", 400);
    return { outputPath: path.join(options.outputDir, match) };
  }
}
