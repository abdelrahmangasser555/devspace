#!/usr/bin/env node
// Check or bump every DevSpace platform version together.
// Usage:
//   node scripts/version.mjs check [--tag vX.Y.Z]
//   node scripts/version.mjs bump <major|minor|patch|X.Y.Z|X.Y.Z-rc.N>
//   node scripts/version.mjs notes vX.Y.Z
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const NUM = "(0|[1-9][0-9]*)";
const PLATFORM = new RegExp("^" + NUM + "\\." + NUM + "\\." + NUM + "(?:-rc\\.([1-9][0-9]*))?$");
const FORK = new RegExp("^" + NUM + "\\." + NUM + "\\." + NUM + "-devspace\\.([1-9][0-9]*)$");
const SECTIONS = ["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security", "Upgrade / Rollback Notes"];
const COMPATIBILITY = "docs/releases/compatibility.json";

function fail(message) {
  console.error("version: " + message);
  process.exit(1);
}

const read = (path) => readFileSync(join(root, path), "utf8").replace(/\r\n/g, "\n");
const json = (path) => JSON.parse(read(path));

function parse(version) {
  const m = PLATFORM.exec(version ?? "");
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), rc: m[4] ? Number(m[4]) : null };
}

function compare(a, b) {
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) fail("invalid version: " + (!x ? a : b));
  for (const key of ["major", "minor", "patch"]) {
    if (x[key] !== y[key]) return x[key] - y[key];
  }
  if (x.rc === y.rc) return 0;
  if (x.rc === null) return 1;
  if (y.rc === null) return -1;
  return x.rc - y.rc;
}

function literal(path, before, after = '"', label = path) {
  const locate = (text) => {
    const start = text.indexOf(before);
    if (start < 0 || text.indexOf(before, start + before.length) >= 0) {
      throw new Error(label + ": expected exactly one version location");
    }
    const from = start + before.length;
    const to = text.indexOf(after, from);
    if (to < 0) throw new Error(label + ": unterminated version");
    return { from, to };
  };
  return {
    label,
    path,
    get(text) {
      const { from, to } = locate(text);
      return text.slice(from, to);
    },
    set(text, version) {
      const { from, to } = locate(text);
      return text.slice(0, from) + version + text.slice(to);
    },
  };
}

function cargoTarget(path) {
  const locate = (text) => {
    const lines = text.split("\n");
    let inPackage = false;
    for (let i = 0; i < lines.length; i++) {
      if (/^\s*\[/.test(lines[i])) inPackage = lines[i].trim() === "[package]";
      if (inPackage && /^version\s*=\s*"[^"]+"/.test(lines[i])) return { lines, i };
    }
    throw new Error(path + ": missing [package] version");
  };
  return {
    label: path,
    path,
    get(text) {
      const { lines, i } = locate(text);
      return lines[i].match(/"([^"]+)"/)[1];
    },
    set(text, version) {
      const { lines, i } = locate(text);
      lines[i] = 'version = "' + version + '"';
      return lines.join("\n");
    },
  };
}

function targets() {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
  const jsonVersion = (path) => literal(path, '\n  "version": "');
  const list = [jsonVersion("package.json")];
  for (const file of files) {
    if (/^(apps|packages|deploy)\/[^/]+\/package\.json$/.test(file)) list.push(jsonVersion(file));
  }
  for (const app of ["dev-box", "admin-desktop"]) list.push(jsonVersion("apps/" + app + "/src-tauri/tauri.conf.json"));
  for (const file of files) {
    if (/^(apps\/[^/]+\/src-tauri|crates\/[^/]+)\/Cargo\.toml$/.test(file)) {
      const name = read(file).match(/^name\s*=\s*"([^"]+)"/m)?.[1];
      if (!name) throw new Error(file + ": missing package name");
      list.push(cargoTarget(file));
      list.push(literal("Cargo.lock", "[[package]]\nname = \"" + name + "\"\nversion = \"", '"', "Cargo.lock (" + name + ")"));
    }
  }
  list.push(
    literal("packages/contracts/src/identity.ts", 'export const PLATFORM_VERSION = "'),
    literal("harnesses/registry.json", '\n  "platformVersion": "'),
    literal("apps/cloud/src/index.ts", 'new McpServer({ name: "devspace-cloud", version: "'),
    literal("apps/mcp-gateway/src/index.ts", 'serverInfo: { name: "devspace-gateway", version: "'),
    literal("apps/mcp-gateway/src/mcp-http.ts", 'clientInfo: { name: "devspace-gateway", version: "'),
  );
  return list;
}

function changelogSection(version) {
  const lines = read("CHANGELOG.md").split("\n");
  const start = lines.findIndex((line) => line === "## [" + version + "]" || line.startsWith("## [" + version + "] - "));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i]) || /^\[[^\]]+\]:\s+https?:\/\//.test(lines[i])) {
      end = i;
      break;
    }
  }
  return { heading: lines[start], body: lines.slice(start + 1, end).join("\n").trim() };
}

function check(tag) {
  const errors = [];
  const current = json("package.json").version;
  if (!parse(current)) errors.push("root package.json has invalid version: " + current);
  const list = targets();
  for (const target of list) {
    try {
      const value = target.get(read(target.path));
      if (value !== current) errors.push(target.label + ": " + value + " != " + current);
    } catch (error) {
      errors.push(error.message);
    }
  }

  for (const harness of json("harnesses/registry.json").harnesses) {
    const manifestPath = harness.dir + "/manifest.json";
    const packagePath = harness.dir + "/package.json";
    if (!existsSync(join(root, manifestPath)) || !existsSync(join(root, packagePath))) {
      errors.push("missing harness files for " + harness.id);
      continue;
    }
    if (json(manifestPath).version !== harness.currentVersion || json(packagePath).version !== harness.currentVersion) {
      errors.push(harness.dir + ": manifest, package.json, and registry versions differ");
    }
  }

  if (!existsSync(join(root, "CHANGELOG.md"))) errors.push("CHANGELOG.md is missing");
  else if (!changelogSection("Unreleased")) errors.push("CHANGELOG.md needs an [Unreleased] section");

  try {
    const c = json(COMPATIBILITY);
    if (c.schemaVersion !== 1) errors.push(COMPATIBILITY + ": unsupported schemaVersion");
    if (c.devspaceVersion !== current) errors.push(COMPATIBILITY + ": devspaceVersion " + c.devspaceVersion + " != " + current);
    for (const [id, repository] of [
      ["t3code", "abdelrahmangasser555/t3code"],
      ["openbot", "abdelrahmangasser555/openbot"],
    ]) {
      const app = c.apps?.[id];
      if (!app) {
        errors.push(COMPATIBILITY + ": missing " + id);
        continue;
      }
      const where = COMPATIBILITY + " (" + id + "): ";
      if (app.repository !== repository) errors.push(where + "wrong repository");
      const m = FORK.exec(app.version ?? "");
      if (!m) errors.push(where + "invalid fork version " + app.version);
      else if (app.upstreamVersion !== m[1] + "." + m[2] + "." + m[3]) errors.push(where + "upstreamVersion does not match");
      if (!["development", "verified"].includes(app.status)) errors.push(where + "invalid status");
      if (!["stable", "beta", "canary"].includes(app.channel)) errors.push(where + "invalid channel");
      if (!/^[0-9a-f]{40}$/.test(app.commit ?? "")) errors.push(where + "needs a full commit SHA");
      if (app.previousVersion !== null && !FORK.test(app.previousVersion ?? "")) errors.push(where + "invalid previousVersion");
      if (app.imageDigest !== null && !/^sha256:[0-9a-f]{64}$/.test(app.imageDigest ?? "")) errors.push(where + "invalid imageDigest");
      if (app.status === "verified") {
        if (!app.imageDigest) errors.push(where + "verified release needs an image digest");
        if (app.tag !== "v" + app.version) errors.push(where + "verified release needs tag v" + app.version);
      }
      for (const key of ["launch", "status", "mcp"]) {
        if (!Number.isInteger(app.contracts?.[key]) || app.contracts[key] !== c.contracts?.[key]) {
          errors.push(where + key + " contract is incompatible");
        }
      }
      if (tag && app.status !== "verified") {
        console.warn("version: warning: " + id + " is not a verified release pin; review before publishing");
      }
    }
  } catch (error) {
    errors.push(COMPATIBILITY + ": " + error.message);
  }

  if (tag) {
    const version = tag.startsWith("v") ? tag.slice(1) : "";
    if (!parse(version)) errors.push("invalid release tag: " + tag);
    else {
      if (version !== current) errors.push("tag " + tag + " does not match version " + current);
      const section = existsSync(join(root, "CHANGELOG.md")) ? changelogSection(version) : null;
      if (!section) errors.push("CHANGELOG.md has no section for " + version);
      else {
        if (!/^## \[[^\]]+\] - \d{4}-\d{2}-\d{2}$/.test(section.heading)) errors.push("CHANGELOG.md release heading needs a YYYY-MM-DD date");
        for (const name of SECTIONS) {
          if (!section.body.split("\n").includes("### " + name)) errors.push("CHANGELOG.md " + version + " is missing " + name);
        }
      }
    }
  }

  if (errors.length) {
    for (const error of errors) console.error("version: " + error);
    process.exit(1);
  }
  console.log("Version check passed: " + current + " (" + list.length + " synchronized values)");
}

function bump(request) {
  const current = json("package.json").version;
  const p = parse(current);
  if (!p) fail("root package.json has invalid version: " + current);
  let next;
  if (request === "major") next = p.major + 1 + ".0.0";
  else if (request === "minor") next = p.major + "." + (p.minor + 1) + ".0";
  else if (request === "patch") next = p.major + "." + p.minor + "." + (p.patch + 1) + ".0";
  else next = request;
  if (!parse(next)) fail("expected major, minor, patch, X.Y.Z, or X.Y.Z-rc.N");
  if (compare(next, current) <= 0) fail(next + " must be higher than " + current);

  const changes = new Map();
  for (const target of targets()) {
    const text = changes.get(target.path) ?? read(target.path);
    changes.set(target.path, target.set(text, next));
  }
  const compatibility = json(COMPATIBILITY);
  compatibility.devspaceVersion = next;
  // Retest both forks against every new platform version.
  for (const app of Object.values(compatibility.apps)) app.status = "development";
  changes.set(COMPATIBILITY, JSON.stringify(compatibility, null, 2) + "\n");

  for (const [path, text] of changes) writeFileSync(join(root, path), text);
  console.log("Updated DevSpace " + current + " -> " + next + " in " + changes.size + " files.");
  console.log("Now update CHANGELOG.md and retest the fork compatibility matrix.");
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "check") {
    if (args.length === 0) check();
    else if (args.length === 2 && args[0] === "--tag") check(args[1]);
    else fail("usage: check [--tag vX.Y.Z]");
  } else if (command === "bump" && args.length === 1) bump(args[0]);
  else if (command === "notes" && args.length === 1) {
    const section = changelogSection(args[0].replace(/^v/, ""));
    if (!section) fail("no changelog section for " + args[0]);
    console.log(section.body);
  } else {
    fail("usage: node scripts/version.mjs check [--tag vX.Y.Z] | bump <major|minor|patch|version> | notes vX.Y.Z");
  }
} catch (error) {
  fail(error.message);
}
