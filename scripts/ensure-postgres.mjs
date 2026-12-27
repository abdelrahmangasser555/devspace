import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { applyToolPath, loadRootEnv, repoRoot } from "./load-env.mjs";

loadRootEnv();
applyToolPath();

function databaseHost(url) {
  if (!url) return "";
  try {
    return new URL(url).hostname;
  } catch {
    console.error("DATABASE_URL is not a valid URL.");
    process.exit(1);
  }
}

function isLocalHost(host) {
  return !host || host === "127.0.0.1" || host === "localhost" || host === "::1";
}

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    encoding: "utf8",
    shell: false,
    windowsHide: true,
    ...options,
  });
}

function pgIsReady() {
  const result = run("pg_isready", ["-h", "127.0.0.1", "-p", "5432"]);
  return result.status === 0;
}

function windowsPgRoot() {
  return path.join(process.env.LOCALAPPDATA ?? "", "DevSpace", "pgsql");
}

function windowsPgData() {
  return path.join(process.env.LOCALAPPDATA ?? "", "DevSpace", "pgdata");
}

function startWindowsPostgres() {
  const bin = path.join(windowsPgRoot(), "bin");
  const pgCtl = path.join(bin, "pg_ctl.exe");
  const data = windowsPgData();
  if (!existsSync(pgCtl) || !existsSync(data)) return false;
  const log = path.join(process.env.LOCALAPPDATA ?? "", "DevSpace", "pg.log");
  const result = spawnSync(pgCtl, ["-D", data, "-l", log, "start"], {
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0 && !/already running/i.test(`${result.stdout}${result.stderr}`)) {
    console.error(result.stdout || result.stderr || "pg_ctl start failed");
  }
  return pgIsReady();
}

function startUnixPostgres() {
  const script = path.join(repoRoot, "scripts", "ensure-postgres.sh");
  if (!existsSync(script)) return false;
  const result = spawnSync("bash", [script], { encoding: "utf8", stdio: "inherit" });
  return result.status === 0;
}

const host = databaseHost(process.env.DATABASE_URL);
if (!isLocalHost(host)) {
  console.log("Skipping local Postgres check because DATABASE_URL is not on this machine.");
  process.exit(0);
}

if (pgIsReady()) process.exit(0);

if (process.platform === "win32") {
  if (startWindowsPostgres() || pgIsReady()) process.exit(0);
  console.error("PostgreSQL is not reachable on 127.0.0.1:5432.");
  console.error("Run: pnpm setup:windows");
  process.exit(1);
}

if (startUnixPostgres() || pgIsReady()) process.exit(0);

console.error("PostgreSQL is not reachable on 127.0.0.1:5432.");
console.error("Install Postgres 16 and create the databases from README.md, then retry.");
process.exit(1);
