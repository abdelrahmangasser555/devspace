#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const id = process.argv[2];
const name = process.argv[3] ?? id;

if (!id || !/^[a-z][a-z0-9-]*$/.test(id)) {
  console.error("Usage: pnpm harness:create <id> [name]");
  process.exit(1);
}

const dest = join(root, "harnesses", id);
if (existsSync(dest)) {
  console.error(`harnesses/${id} already exists`);
  process.exit(1);
}

const registryPath = join(root, "harnesses/registry.json");
const registry = JSON.parse(readFileSync(registryPath, "utf8"));
const usedPorts = new Set(registry.harnesses.map((item) => item.port));
let port = 3100;
while (usedPorts.has(port)) port += 1;
const portEnv = `MCP_${id.replace(/-/g, "_").toUpperCase()}_PORT`;

function fill(text) {
  return text
    .replaceAll("{{id}}", id)
    .replaceAll("{{name}}", name)
    .replaceAll("{{port}}", String(port))
    .replaceAll("{{portEnv}}", portEnv);
}

function copyDir(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from)) {
    const src = join(from, entry);
    const target = join(to, entry);
    if (statSync(src).isDirectory()) copyDir(src, target);
    else writeFileSync(target, fill(readFileSync(src, "utf8")));
  }
}

copyDir(join(root, "harnesses/_template"), dest);

registry.harnesses.push({
  id,
  packageName: `@devspace/harness-${id}`,
  dir: `harnesses/${id}`,
  port,
  currentVersion: "0.1.0",
  previousVersion: null,
  versions: [{ version: "0.1.0", notes: "releases/0.1.0.md" }],
});
writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`);

console.log(`Created harnesses/${id} on port ${port}`);
console.log("Next: pnpm install && pnpm harness:check && pnpm mcp:config");
