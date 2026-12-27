import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { applyToolPath, loadRootEnv, repoRoot } from "./load-env.mjs";

const children = [];
let stopping = false;

function log(message) {
  console.log(message);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

function ensureEnvFile() {
  const envPath = path.join(repoRoot, ".env");
  const examplePath = path.join(repoRoot, ".env.example");
  if (existsSync(envPath)) return;
  if (!existsSync(examplePath)) fail(".env.example is missing.");
  let text = readFileSync(examplePath, "utf8");
  const secret = randomBytes(32).toString("base64");
  text = text.replace(/^BETTER_AUTH_SECRET=.*$/m, `BETTER_AUTH_SECRET=${secret}`);
  writeFileSync(envPath, text);
  log("Wrote .env from .env.example with a generated BETTER_AUTH_SECRET.");
}

function commandName(name) {
  if (process.platform !== "win32") return name;
  if (name === "pnpm") return "pnpm.cmd";
  if (name === "go") return "go.exe";
  return name;
}

function useShell(command) {
  return process.platform === "win32" && /\.cmd$/i.test(commandName(command));
}

function runOrFail(command, args, options = {}) {
  const resolved = commandName(command);
  const result = spawnSync(resolved, args, {
    cwd: repoRoot,
    env: process.env,
    stdio: "inherit",
    shell: useShell(command),
    windowsHide: true,
    ...options,
  });
  if (result.status !== 0) fail(`${command} ${args.join(" ")} failed`);
}

function which(command) {
  const probe = process.platform === "win32" ? "where" : "which";
  const result = spawnSync(probe, [command], {
    encoding: "utf8",
    env: process.env,
    shell: process.platform === "win32",
  });
  return result.status === 0;
}

function start(name, command, args, extraEnv = {}) {
  mkdirSync(path.join(repoRoot, "tmp", "logs"), { recursive: true });
  const logPath = path.join(repoRoot, "tmp", "logs", `${name}.log`);
  const child = spawn(commandName(command), args, {
    cwd: repoRoot,
    env: { ...process.env, ...extraEnv },
    shell: useShell(command),
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const chunks = [];
  const write = (chunk) => {
    chunks.push(chunk);
    writeFileSync(logPath, Buffer.concat(chunks));
  };
  child.stdout?.on("data", write);
  child.stderr?.on("data", write);
  child.on("exit", (code, signal) => {
    if (!stopping) {
      console.error(`${name} exited (${signal ?? code}). See ${logPath}`);
    }
  });
  children.push(child);
  log(`started ${name} (pid ${child.pid})`);
}

function stopChildren() {
  stopping = true;
  for (const child of children) {
    if (!child.pid) continue;
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    } else {
      try {
        child.kill("SIGTERM");
      } catch {
        // already gone
      }
    }
  }
}

function loadHarnesses() {
  const registry = JSON.parse(readFileSync(path.join(repoRoot, "harnesses", "registry.json"), "utf8"));
  return registry.harnesses ?? [];
}

ensureEnvFile();
loadRootEnv();
applyToolPath();

if (!which("pnpm")) fail("pnpm is required");
if (!which("go")) fail("Go is required. On Windows run: pnpm setup:windows");

runOrFail("node", [path.join("scripts", "ensure-postgres.mjs")]);
runOrFail("pnpm", ["install"]);
runOrFail("pnpm", ["--filter", "@devspace/db", "migrate"]);
runOrFail("pnpm", ["--filter", "@devspace/api", "create-admin"]);
runOrFail("pnpm", ["mcp:config"]);

mkdirSync(path.join(repoRoot, "apps", "ai-proxy", "bin"), { recursive: true });
const proxyName = process.platform === "win32" ? "ai-proxy.exe" : "ai-proxy";
const proxyPath = path.join(repoRoot, "apps", "ai-proxy", "bin", proxyName);
runOrFail("go", ["build", "-o", path.join("bin", proxyName), "./cmd/ai-proxy"], {
  cwd: path.join(repoRoot, "apps", "ai-proxy"),
});

process.on("SIGINT", () => {
  stopChildren();
  process.exit(0);
});
process.on("SIGTERM", () => {
  stopChildren();
  process.exit(0);
});
process.on("exit", stopChildren);

start("mock", "pnpm", ["--filter", "@devspace/mock-cliproxy", "start"]);
start("api", "pnpm", ["--filter", "@devspace/api", "start"]);
start("proxy", proxyPath, []);
start("cloud", "pnpm", ["--filter", "@devspace/cloud", "start"]);
start("gateway", "pnpm", ["--filter", "@devspace/mcp-gateway", "start"]);
for (const harness of loadHarnesses()) {
  start(`harness-${harness.id}`, "pnpm", ["--filter", harness.packageName, "start"], {
    MCP_HARNESS_PORT: String(harness.port),
    API_URL: process.env.API_URL ?? `http://127.0.0.1:${process.env.API_PORT ?? 3001}`,
  });
}

const withUi = process.argv.includes("--ui");
if (withUi) {
  start("admin-ui", "pnpm", ["--filter", "@devspace/admin-desktop", "dev"]);
  start("dev-box-ui", "pnpm", ["--filter", "@devspace/dev-box", "dev"]);
}

log("");
log("DevSpace local stack");
log(`  API:        http://127.0.0.1:${process.env.API_PORT ?? 3001}`);
log(`  AI proxy:   http://127.0.0.1:${process.env.AI_PROXY_PORT ?? 8080}`);
log(`  MCP gateway: http://127.0.0.1:${process.env.MCP_GATEWAY_PORT ?? 3200}/mcp`);
log(`  Cloud MCP:  http://127.0.0.1:${process.env.CLOUD_PORT ?? 3201}/mcp`);
log(`  Mock CPA:   http://127.0.0.1:${process.env.MOCK_CLIPROXY_PORT ?? 8317}`);
if (withUi) {
  log("  Admin UI:   http://127.0.0.1:1420");
  log("  Dev Box UI: http://127.0.0.1:1421");
} else {
  log("  Admin app:  pnpm admin:dev   (native)  or  pnpm admin:web");
  log("  Dev-box:    pnpm dev-box:dev (native)  or  pnpm dev-box:web");
  log("  Browser UI: pnpm open");
}
log(`  Admin login ${process.env.ADMIN_EMAIL ?? "admin@devspace.local"}`);
log("");
log(`Logs: ${path.join(repoRoot, "tmp", "logs")}`);
log("Press Ctrl+C to stop.");

setInterval(() => {}, 1 << 30);
