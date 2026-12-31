#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];

/** Repo-relative paths always use POSIX slashes so checks work on Windows. */
function repoRel(file) {
  return relative(root, file).split("\\").join("/");
}

const BROWSER_SESSION_FILES = new Set([
  "apps/dev-box/src/web-session.ts",
  "apps/dev-box/src/transport.ts",
  "apps/admin-desktop/src/transport.ts",
]);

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
const desktopApps = new Set(["admin-desktop", "dev-box"]);
const compiledStart = new Set([
  "@devspace/api",
  "@devspace/mcp-gateway",
  "@devspace/cloud",
  "@devspace/mock-cliproxy",
]);
for (const item of packages) {
  if (item.group !== "harnesses" && !compiledStart.has(item.json.name)) continue;
  const start = item.json.scripts?.start ?? "";
  if (/\btsx\b/.test(start)) errors.push(`${item.json.name} production start must not use tsx (keep tsx on the dev script)`);
  if (!/\bnode\b/.test(start) || !/dist\//.test(start)) {
    errors.push(`${item.json.name} production start must run compiled JS (node dist/…)`);
  }
}

for (const item of packages) {
  const deps = { ...item.json.dependencies, ...item.json.devDependencies };
  if (item.group === "apps") {
    for (const dep of Object.keys(deps)) {
      if (appNames.has(dep)) errors.push(`${item.json.name} must not depend on app ${dep}`);
    }
  }
  if (desktopApps.has(item.name)) {
    if (!deps["@devspace/api-client"]) errors.push(`${item.json.name} must depend on @devspace/api-client`);
    if (!deps["@devspace/dashboard-core"]) errors.push(`${item.json.name} must depend on @devspace/dashboard-core`);
    for (const banned of ["@devspace/db", "pg", "@devspace/mcp-kit"]) {
      if (deps[banned]) errors.push(`${item.json.name} must not depend on ${banned}`);
    }
  }
  if (["contracts", "api-client", "ui", "dashboard-core", "admin-core", "release"].includes(item.name)) {
    for (const banned of ["@devspace/db", "pg"]) {
      if (deps[banned]) errors.push(`${item.json.name} must not depend on ${banned}`);
    }
  }
  if (item.name === "dashboard-core" || item.name === "admin-core") {
    for (const banned of ["react", "react-dom", "react-native", "@tauri-apps/api", "@tauri-apps/cli"]) {
      if (deps[banned]) errors.push(`${item.name} must not depend on ${banned}`);
    }
  }
  if (item.name === "api-client") {
    for (const banned of ["react", "react-dom", "@tauri-apps/api"]) {
      if (deps[banned]) errors.push(`api-client must not depend on ${banned}`);
    }
  }
  if (item.name === "ui") {
    for (const banned of ["@devspace/api-client", "@devspace/db", "pg", "@tauri-apps/api"]) {
      if (deps[banned]) errors.push(`ui must not depend on ${banned}`);
    }
  }
}

const sourceFiles = walk(root).filter((path) => /\.(ts|tsx|js|mjs|go|rs)$/.test(path));
for (const file of sourceFiles) {
  const rel = repoRel(file);
  const text = readFileSync(file, "utf8");
  if (rel.startsWith("apps/") && /from ["']@devspace\/(api|ai-proxy|admin-desktop|dev-box|developer-web|mcp-gateway|cloud)["']/.test(text)) {
    errors.push(`${rel} imports another app`);
  }
  if (
    (rel.startsWith("apps/admin-desktop/") ||
      rel.startsWith("apps/dev-box/") ||
      rel.startsWith("packages/ui/") ||
      rel.startsWith("packages/api-client/") ||
      rel.startsWith("packages/dashboard-core/") ||
      rel.startsWith("packages/admin-core/")) &&
    (/from ["']pg["']/.test(text) || /from ["']@devspace\/db["']/.test(text) || /DATABASE_URL/.test(text))
  ) {
    errors.push(`${rel} reaches the database; dashboards must use the API client`);
  }
  if (
    (rel.startsWith("apps/admin-desktop/src/") || rel.startsWith("apps/dev-box/src/")) &&
    /fetch\(/.test(text) &&
    !rel.includes("api-client") &&
    !BROWSER_SESSION_FILES.has(rel)
  ) {
    errors.push(`${rel} calls fetch directly; use @devspace/api-client`);
  }
  if (
    (rel.startsWith("apps/admin-desktop/src/") || rel.startsWith("apps/dev-box/src/")) &&
    /from ["']@tauri-apps\//.test(text) &&
    !rel.endsWith("transport.ts")
  ) {
    errors.push(`${rel} imports Tauri outside transport.ts`);
  }
  if (
    (rel.startsWith("packages/dashboard-core/") || rel.startsWith("packages/admin-core/")) &&
    /from ["'](react|react-dom|react-native|@tauri-apps\/)/.test(text)
  ) {
    errors.push(`${rel} imports UI or Tauri; dashboard and admin core must stay UI-free`);
  }
  if (
    (rel.startsWith("packages/dashboard-core/") || rel.startsWith("packages/admin-core/")) &&
    (/\bdocument\b/.test(text) || /\bwindow\b/.test(text))
  ) {
    errors.push(`${rel} uses the DOM; dashboard and admin core must stay UI-free`);
  }
  if (rel.startsWith("packages/ui/") && /from ["']@devspace\/api-client["']/.test(text)) {
    errors.push(`${rel} loads data; UI must stay free of the API client`);
  }
  if (rel.startsWith("apps/") && /harnesses\/test-echo|devspace-test-echo/.test(text)) {
    errors.push(`${rel} hard-codes a harness; register harnesses instead`);
  }
}

const backendDb = ["apps/api/", "apps/cloud/", "packages/db/"];
for (const file of sourceFiles) {
  const rel = repoRel(file);
  const text = readFileSync(file, "utf8");
  if (
    (/from ["']@devspace\/db["']/.test(text) || /from ["']pg["']/.test(text)) &&
    !backendDb.some((prefix) => rel.startsWith(prefix)) &&
    !rel.startsWith("scripts/")
  ) {
    errors.push(`${rel} imports the database outside a backend service`);
  }
}

if (errors.length) {
  for (const error of errors) console.error(`deps: ${error}`);
  process.exit(1);
}
console.log("Dependency rules passed");
