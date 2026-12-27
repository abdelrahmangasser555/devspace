import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function loadRootEnv(env = process.env) {
  const envPath = path.join(repoRoot, ".env");
  if (!existsSync(envPath)) return false;
  for (const raw of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (env[key] === undefined) env[key] = value;
  }
  return true;
}

export function windowsToolPaths() {
  const home = process.env.USERPROFILE ?? process.env.HOME ?? "";
  const local = process.env.LOCALAPPDATA ?? "";
  return [
    path.join(home, ".cargo", "bin"),
    "C:\\Program Files\\Go\\bin",
    path.join(local, "DevSpace", "pgsql", "bin"),
    path.join(local, "Programs", "Go", "bin"),
  ].filter((entry) => entry && existsSync(entry));
}

export function applyToolPath(env = process.env) {
  if (process.platform !== "win32") return env;
  const extra = windowsToolPaths();
  if (!extra.length) return env;
  const current = env.Path ?? env.PATH ?? "";
  const next = [...extra, current].join(path.delimiter);
  env.Path = next;
  env.PATH = next;
  return env;
}
