#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];
const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

function section(name) {
  const match = agents.match(new RegExp(`<!-- ${name} -->([\\s\\S]*?)<!-- /${name} -->`));
  if (!match) {
    errors.push(`AGENTS.md is missing the ${name} section`);
    return "";
  }
  return match[1];
}

const map = section("repo-map");
const commands = section("commands");
const skills = section("skills");

const required = [
  "apps/api",
  "apps/ai-proxy",
  "apps/admin-desktop",
  "apps/dev-box",
  "apps/mcp-gateway",
  "apps/cloud",
  "packages/contracts",
  "packages/api-client",
  "packages/dashboard-core",
  "packages/ui",
  "packages/db",
  "packages/mcp-kit",
  "harnesses",
  "crates/desktop-session",
  "crates/node-agent",
  "crates/installer",
  "deploy",
  "deploy/cluster",
  "scripts",
  "docs",
  "docs/areas",
  "docs/parallel-work.md",
];

for (const path of required) {
  if (!existsSync(join(root, path))) errors.push(`mapped path does not exist: ${path}`);
  if (!map.includes(`\`${path}\``) && !map.includes(path)) errors.push(`AGENTS.md map is missing ${path}`);
}

for (const group of ["apps", "packages", "harnesses", "crates"]) {
  const dir = join(root, group);
  if (!existsSync(dir)) continue;
  for (const name of readdirSync(dir)) {
    if (name.startsWith("_") || name.startsWith(".")) continue;
    const path = `${group}/${name}`;
    if (!statSync(join(root, path)).isDirectory()) continue;
    if (!map.includes(path)) errors.push(`workspace folder ${path} is missing from the AGENTS.md map`);
  }
}

for (const match of agents.matchAll(/`((?:apps|packages|harnesses|crates|deploy|scripts|docs|\.agents)\/[^`]+)`/g)) {
  const path = match[1].replace(/\/$/, "");
  if (path.includes("*")) continue;
  if (!existsSync(join(root, path))) errors.push(`AGENTS.md lists missing path ${path}`);
}

for (const match of commands.matchAll(/`pnpm ([^`]+)`/g)) {
  const script = match[1].split(" ")[0];
  if (!pkg.scripts[script] && !["install"].includes(script)) {
    errors.push(`AGENTS.md lists missing command pnpm ${script}`);
  }
}

const skillDirs = readdirSync(join(root, ".agents/skills")).filter((name) =>
  existsSync(join(root, ".agents/skills", name, "SKILL.md")),
);
for (const name of skillDirs) {
  if (!skills.includes(name)) errors.push(`skill ${name} is not listed in AGENTS.md`);
  const claude = join(root, ".claude/skills", name);
  if (!existsSync(claude)) errors.push(`Claude Code skill link missing: .claude/skills/${name}`);
}
for (const match of skills.matchAll(/`([a-z0-9-]+)`/g)) {
  if (!skillDirs.includes(match[1])) errors.push(`AGENTS.md lists unknown skill ${match[1]}`);
}

if (!existsSync(join(root, "CLAUDE.md")) || !readFileSync(join(root, "CLAUDE.md"), "utf8").includes("@AGENTS.md")) {
  errors.push("CLAUDE.md must import AGENTS.md so Claude Code reads the same source");
}

const areas = [
  "devbox-control",
  "servers",
  "connections",
  "admin-desktop",
  "dev-box",
  "installer",
  "cluster",
  "skills",
];
for (const area of areas) {
  for (const file of ["README.md", "decisions.md"]) {
    const path = join(root, "docs/areas", area, file);
    if (!existsSync(path)) errors.push(`missing area doc ${path}`);
  }
}

if (!existsSync(join(root, "apps/developer-web"))) {
  // renamed to apps/dev-box
} else {
  errors.push("apps/developer-web must be renamed to apps/dev-box");
}

if (errors.length) {
  for (const error of errors) console.error(`agent-docs: ${error}`);
  process.exit(1);
}
console.log("Agent docs check passed");
