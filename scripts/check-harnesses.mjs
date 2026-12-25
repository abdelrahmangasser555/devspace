#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import {
  compareVersions,
  featuresFromReleaseNotes,
  loadManifest,
  loadRegistry,
  manifestTools,
} from "../packages/mcp-kit/src/index.ts";
import { listTools } from "./mcp-client.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];

function fail(message) {
  errors.push(message);
}

function git(command) {
  try {
    return execSync(command, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

function mergeBase() {
  const bases = [
    process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : "",
    "origin/cursor/identity-permissions-618d",
    "origin/main",
    "HEAD~1",
  ].filter(Boolean);
  for (const base of bases) {
    const sha = git(`git merge-base HEAD ${base}`);
    if (sha) return sha;
  }
  return "";
}

function changedFiles(base, dir) {
  if (!base) return [];
  const out = git(`git diff --name-only ${base} -- ${dir}`);
  return out ? out.split("\n").filter(Boolean) : [];
}

function fileAt(base, path) {
  if (!base) return "";
  if (!git(`git rev-parse --verify ${base}:${path}`)) return "";
  return git(`git show ${base}:${path}`);
}

async function waitForHealth(port) {
  for (let i = 0; i < 40; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return true;
    } catch {
      // still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function ensureRunning(entry) {
  try {
    const response = await fetch(`http://127.0.0.1:${entry.port}/health`);
    if (response.ok) return null;
  } catch {
    // start it
  }
  const child = spawn("pnpm", ["--filter", entry.packageName, "start"], {
    cwd: root,
    stdio: "ignore",
    env: process.env,
  });
  const ok = await waitForHealth(entry.port);
  if (!ok) {
    child.kill();
    fail(`${entry.id} did not start on port ${entry.port}`);
  }
  return child;
}

const registry = loadRegistry(root);
const base = mergeBase();
const started = [];

const skipLive = process.env.HARNESS_CHECK_SKIP_LIVE === "1" || !process.env.DEVSPACE_TOKEN;

for (const entry of registry.harnesses) {
  const dir = join(root, entry.dir);
  if (!existsSync(join(dir, "manifest.json"))) fail(`${entry.id} is missing manifest.json`);
  const manifest = loadManifest(root, entry.dir);
  if (manifest.id !== entry.id) fail(`${entry.id} manifest id does not match the registry`);
  if (manifest.version !== entry.currentVersion) {
    fail(`${entry.id} manifest version ${manifest.version} does not match registry ${entry.currentVersion}`);
  }
  if (compareVersions(manifest.minPlatformVersion, registry.platformVersion) > 0) {
    fail(`${entry.id} needs platform ${manifest.minPlatformVersion}, registry has ${registry.platformVersion}`);
  }

  const notesPath = join(dir, "releases", `${manifest.version}.md`);
  if (!existsSync(notesPath)) fail(`${entry.id} version ${manifest.version} has no release notes`);
  const notes = existsSync(notesPath) ? readFileSync(notesPath, "utf8") : "";
  const releaseFeatures = featuresFromReleaseNotes(notes);
  const manifestFeatures = new Set(manifest.features.map((feature) => feature.id));
  for (const feature of manifest.features) {
    if (feature.tools.length === 0) fail(`${entry.id} feature ${feature.id} has no MCP tool`);
  }
  for (const featureId of releaseFeatures) {
    if (!manifestFeatures.has(featureId)) {
      fail(`${entry.id} release notes list feature ${featureId} that is not in the manifest`);
    }
  }
  for (const feature of manifest.features) {
    if (releaseFeatures.length > 0 && !releaseFeatures.includes(feature.id)) {
      fail(`${entry.id} manifest feature ${feature.id} is missing from release notes`);
    }
  }

  for (const version of entry.versions) {
    const path = join(dir, version.notes);
    if (!existsSync(path)) fail(`${entry.id} is missing recorded release notes ${version.notes}`);
  }
  if (entry.versions.at(-1)?.version !== entry.currentVersion) {
    fail(`${entry.id} registry versions must end with currentVersion`);
  }
  if (entry.previousVersion) {
    if (!entry.versions.some((item) => item.version === entry.previousVersion)) {
      fail(`${entry.id} previousVersion ${entry.previousVersion} is not recorded for rollback`);
    }
    if (!existsSync(join(dir, "releases", `${entry.previousVersion}.md`))) {
      fail(`${entry.id} previous version ${entry.previousVersion} has no release notes`);
    }
  }

  const testsDir = join(dir, "tests");
  const testText = existsSync(testsDir)
    ? readdirSync(testsDir)
        .filter((name) => name.endsWith(".ts"))
        .map((name) => readFileSync(join(testsDir, name), "utf8"))
        .join("\n")
    : "";
  if (!testText) fail(`${entry.id} has no tests`);
  for (const tool of manifestTools(manifest)) {
    if (!testText.includes(tool)) fail(`${entry.id} tool ${tool} has no test`);
  }

  const previousManifestRaw = fileAt(base, `${entry.dir}/manifest.json`);
  const files = changedFiles(base, entry.dir);
  const codeChanged = files.some(
    (file) =>
      !file.endsWith("/manifest.json") &&
      !file.includes("/releases/") &&
      file !== "harnesses/registry.json",
  );
  if (previousManifestRaw) {
    const previous = JSON.parse(previousManifestRaw);
    if (previous.version !== manifest.version && !existsSync(notesPath)) {
      fail(`${entry.id} version changed without release notes`);
    }
    if (codeChanged && previous.version === manifest.version) {
      fail(`${entry.id} code changed without a version change`);
    }
    if (previous.version !== manifest.version && entry.previousVersion !== previous.version) {
      fail(`${entry.id} must keep previousVersion ${previous.version} for rollback`);
    }
  } else if (files.length > 0 && !existsSync(notesPath)) {
    fail(`${entry.id} is new or changed and needs release notes for ${manifest.version}`);
  }

  if (skipLive) continue;
  const child = await ensureRunning(entry);
  if (child) started.push(child);
  const token = process.env.DEVSPACE_TOKEN;
  if (!token) {
    fail("DEVSPACE_TOKEN is required to list tools on the running harness");
    continue;
  }
  try {
    const tools = await listTools(`http://127.0.0.1:${entry.port}/mcp`, token);
    const names = new Set(tools.map((tool) => tool.name));
    for (const tool of manifestTools(manifest)) {
      if (!names.has(tool)) fail(`${entry.id} declared tool ${tool} is missing from the running server`);
    }
  } catch (error) {
    fail(`${entry.id} live tool list failed: ${error instanceof Error ? error.message : error}`);
  }
}

if (process.env.HARNESS_CHECK_KEEP !== "1") {
  for (const child of started) child.kill();
}

if (errors.length) {
  for (const error of errors) console.error(`harness check: ${error}`);
  process.exit(1);
}
console.log(`Harness check passed for ${registry.harnesses.length} harness(es)`);
