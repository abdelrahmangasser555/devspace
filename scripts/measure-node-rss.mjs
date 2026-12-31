#!/usr/bin/env node
/**
 * Idle RSS + cold start for a compiled Node service.
 * Usage: node scripts/measure-node-rss.mjs --name api --cmd "node …" --url http://127.0.0.1:3011/health
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

function arg(name, fallback = "") {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const name = arg("--name", "proc");
const cmd = arg("--cmd");
const url = arg("--url", "http://127.0.0.1:3001/health");
const settleMs = Number(arg("--settle-ms", "1500"));
const match = arg("--match", "dist/index.js");
if (!cmd) {
  console.error("usage: node scripts/measure-node-rss.mjs --name api --cmd 'node dist/index.js' --url http://…/health");
  process.exit(2);
}

function rssMiB(pid) {
  const status = readFileSync(`/proc/${pid}/status`, "utf8");
  const match = status.match(/^VmRSS:\s+(\d+)\s+kB/m);
  return match ? Number(match[1]) / 1024 : NaN;
}

function descendantPids(root) {
  const out = [];
  const queue = [root];
  while (queue.length) {
    const pid = queue.pop();
    if (!pid || out.includes(pid)) continue;
    out.push(pid);
    try {
      const kids = readFileSync(`/proc/${pid}/task/${pid}/children`, "utf8")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map(Number);
      queue.push(...kids);
    } catch {
      // process gone
    }
  }
  return out;
}

function cmdline(pid) {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ");
  } catch {
    return "";
  }
}

function heaviest(root) {
  const pids = descendantPids(root);
  const matched = pids.filter((pid) => !match || cmdline(pid).includes(match));
  const pool = matched.length ? matched : pids;
  let best = { pid: pool[0] ?? root, rss: 0 };
  for (const pid of pool) {
    const rss = rssMiB(pid);
    if (rss > best.rss) best = { pid, rss };
  }
  return best;
}

const started = Date.now();
const child = spawn(cmd, { shell: true, stdio: ["ignore", "pipe", "pipe"], detached: true, env: process.env });
let output = "";
child.stdout?.on("data", (chunk) => {
  output += chunk;
});
child.stderr?.on("data", (chunk) => {
  output += chunk;
});

let readyMs = 0;
let lastErr = "";
for (let i = 0; i < 80; i++) {
  await new Promise((r) => setTimeout(r, 250));
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(500) });
    if (res.ok) {
      readyMs = Date.now() - started;
      break;
    }
  } catch (err) {
    lastErr = err instanceof Error ? err.message : String(err);
  }
}
if (!readyMs) {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill("SIGTERM");
  }
  console.error(`timeout waiting for ${url}\n${output}\n${lastErr}`);
  process.exit(1);
}

await new Promise((r) => setTimeout(r, settleMs));
const heavy = heaviest(child.pid);
const result = {
  name,
  pid: heavy.pid,
  readyMs,
  idleRssMiB: Number(heavy.rss.toFixed(1)),
};
console.log(JSON.stringify(result));
try {
  process.kill(-child.pid, "SIGTERM");
} catch {
  child.kill("SIGTERM");
}
await new Promise((r) => setTimeout(r, 300));
try {
  process.kill(-child.pid, "SIGKILL");
} catch {
  // already gone
}
