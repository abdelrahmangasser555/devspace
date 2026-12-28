#!/usr/bin/env node
/**
 * Compare idle FPS across git refs using the current dev-box dist and a running preview.
 * Usage: node scripts/perf/profile-branches.mjs --url http://127.0.0.1:1421
 */
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { probeFpsByTheme } from "./runtime-probe.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
function arg(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
}

const url = arg("--url", "http://127.0.0.1:1421");
const budgets = JSON.parse(readFileSync(path.join(ROOT, "scripts/perf/budgets.json"), "utf8"));
const cfg = { ...budgets.runtime, baseUrl: url };

async function buildRef(ref) {
  const label = ref.replace(/[^\w.-]+/g, "_");
  const worktree = path.join(ROOT, `tmp/perf-ref-${label}`);
  execSync(`git worktree remove -f "${worktree}"`, { cwd: ROOT, stdio: "ignore" });
  execSync(`git worktree add -f "${worktree}" "${ref}"`, { cwd: ROOT, stdio: "inherit" });
  execSync("pnpm install --frozen-lockfile", { cwd: worktree, stdio: "inherit" });
  execSync("pnpm --filter @devspace/dev-box build", { cwd: worktree, stdio: "inherit" });
  return { worktree, dist: path.join(worktree, "apps/dev-box/dist") };
}

async function main() {
  const refs = [
    { name: "main", ref: "origin/main" },
    { name: "pass1", ref: "331ffbf" },
    { name: "head", ref: "HEAD" },
  ];
  const out = {};
  for (const { name, ref } of refs) {
    console.log(`\n== Building ${name} (${ref}) ==`);
    const { worktree, dist } = await buildRef(ref);
    execSync(`rsync -a --delete "${dist}/" "${ROOT}/apps/dev-box/dist/"`, { stdio: "inherit" });
    console.log(`== Measuring ${name} ==`);
    out[name] = await probeFpsByTheme(cfg, url);
    execSync(`git worktree remove -f "${worktree}"`, { cwd: ROOT, stdio: "inherit" });
  }
  const reportPath = path.join(ROOT, "tmp/perf-branch-compare.json");
  mkdirSync(path.dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, JSON.stringify(out, null, 2));
  console.log(`\nWrote ${reportPath}`);
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});