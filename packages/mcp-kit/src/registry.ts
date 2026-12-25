import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseManifest, type HarnessManifest, type HarnessRegistry } from "./manifest.js";

export function repoRootFrom(metaUrl: string): string {
  let dir = dirname(fileURLToPath(metaUrl));
  for (let i = 0; i < 8; i += 1) {
    try {
      readFileSync(join(dir, "pnpm-workspace.yaml"));
      return dir;
    } catch {
      dir = dirname(dir);
    }
  }
  throw new Error("Could not find the DevSpace repo root.");
}

export function loadRegistry(root: string): HarnessRegistry {
  const raw = JSON.parse(readFileSync(join(root, "harnesses/registry.json"), "utf8")) as HarnessRegistry;
  if (!raw.platformVersion || !Array.isArray(raw.harnesses)) {
    throw new Error("harnesses/registry.json is missing platformVersion or harnesses.");
  }
  return raw;
}

export function loadManifest(root: string, dir: string): HarnessManifest {
  return parseManifest(JSON.parse(readFileSync(join(root, dir, "manifest.json"), "utf8")));
}

export function harnessUrl(port: number, host = "127.0.0.1"): string {
  return `http://${host}:${port}/mcp`;
}
