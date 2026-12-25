#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];

function walk(dir, files = []) {
  if (!statSync(dir, { throwIfNoEntry: false })) return files;
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist" || entry === "target" || entry === ".git") continue;
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, files);
    else files.push(path);
  }
  return files;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

const packages = [];
for (const group of ["apps", "packages", "harnesses", "deploy"]) {
  const dir = join(root, group);
  if (!statSync(dir, { throwIfNoEntry: false })) continue;
  for (const name of readdirSync(dir)) {
    const pkg = join(dir, name, "package.json");
    if (statSync(pkg, { throwIfNoEntry: false })) {
      packages.push({ group, name, dir: join(dir, name), json: readJson(pkg) });
    }
  }
}

const appNames = new Set(packages.filter((item) => item.group === "apps").map((item) => item.json.name));

for (const item of packages) {
  const deps = { ...item.json.dependencies, ...item.json.devDependencies };
  if (item.group === "apps") {
    for (const dep of Object.keys(deps)) {
      if (appNames.has(dep)) errors.push(`${item.json.name} must not depend on app ${dep}`);
    }
  }
  if (item.name === "admin-desktop" || item.name === "developer-web") {
    if (!deps["@devspace/api-client"]) errors.push(`${item.json.name} must depend on @devspace/api-client`);
    for (const banned of ["@devspace/db", "pg", "@devspace/mcp-kit"]) {
      if (deps[banned]) errors.push(`${item.json.name} must not depend on ${banned}`);
    }
  }
  if (["contracts", "api-client", "ui"].includes(item.name)) {
    for (const banned of ["@devspace/db", "pg"]) {
      if (deps[banned]) errors.push(`${item.json.name} must not depend on ${banned}`);
    }
  }
}

const sourceFiles = walk(root).filter((path) => /\.(ts|tsx|js|mjs|go|rs)$/.test(path));
for (const file of sourceFiles) {
  const rel = relative(root, file);
  const text = readFileSync(file, "utf8");
  if (rel.startsWith("apps/") && /from ["']@devspace\/(api|ai-proxy|admin-desktop|developer-web)["']/.test(text)) {
    errors.push(`${rel} imports another app`);
  }
  if ((rel.startsWith("apps/admin-desktop/") || rel.startsWith("apps/developer-web/") || rel.startsWith("packages/ui/") || rel.startsWith("packages/api-client/")) &&
      (/from ["']pg["']/.test(text) || /from ["']@devspace\/db["']/.test(text) || /DATABASE_URL/.test(text))) {
    errors.push(`${rel} reaches the database; dashboards must use the API client`);
  }
  if ((rel.startsWith("apps/admin-desktop/src/") || rel.startsWith("apps/developer-web/src/")) &&
      /fetch\(/.test(text) && !rel.includes("api-client")) {
    errors.push(`${rel} calls fetch directly; use @devspace/api-client`);
  }
  if (rel.startsWith("apps/") && /harnesses\/test-echo|devspace-test-echo/.test(text)) {
    errors.push(`${rel} hard-codes a harness; register harnesses instead`);
  }
}

const backendDb = ["apps/api/", "packages/db/", "packages/mcp-kit/", "harnesses/"];
for (const file of sourceFiles) {
  const rel = relative(root, file);
  const text = readFileSync(file, "utf8");
  if ((/from ["']@devspace\/db["']/.test(text) || /from ["']pg["']/.test(text)) &&
      !backendDb.some((prefix) => rel.startsWith(prefix)) &&
      !rel.startsWith("scripts/")) {
    errors.push(`${rel} imports the database outside a backend service`);
  }
}

if (errors.length) {
  for (const error of errors) console.error(`deps: ${error}`);
  process.exit(1);
}
console.log("Dependency rules passed");
