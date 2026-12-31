#!/usr/bin/env node
// Flag unknown licences. exceljs@4.4.0 used to pull unzipper@0.10 → buffers@0.1.1
// (pnpm reports UNKNOWN). The root pnpm override pins unzipper@0.12.5, which dropped
// that package. If buffers@0.1.1 reappears, --strict still fails.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const FLAG = new Set(["UNKNOWN", "UNLICENSED", "SEE LICENSE IN", ""]);

let json;
try {
  const raw = execFileSync("pnpm", ["licenses", "list", "--json"], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  json = JSON.parse(raw);
} catch (error) {
  console.error("release: pnpm licenses list failed: " + (error.stderr || error.message));
  process.exit(1);
}

const flagged = [];
const seen = new Set();

function versionsOf(pkg) {
  if (Array.isArray(pkg.versions) && pkg.versions.length) return pkg.versions.map(String);
  if (pkg.version) return [String(pkg.version)];
  return [];
}

for (const [licenseKey, packages] of Object.entries(json)) {
  if (!Array.isArray(packages)) continue;
  for (const pkg of packages) {
    const name = pkg.name ?? pkg.package ?? "";
    if (!name) continue;
    const license = String(pkg.license ?? pkg.licenses ?? licenseKey ?? "").toUpperCase();
    for (const version of versionsOf(pkg)) {
      const key = name + "@" + version;
      if (seen.has(key)) continue;
      const unknown = FLAG.has(license.split(" OR ")[0].trim());
      const buffersUnknown = name === "buffers" && version === "0.1.1";
      if (unknown || buffersUnknown) {
        seen.add(key);
        flagged.push({
          name,
          version,
          reason: buffersUnknown
            ? "buffers@0.1.1 historically reported as UNKNOWN"
            : "license=" + (pkg.license ?? licenseKey ?? "UNKNOWN"),
        });
      }
    }
  }
}

const outPath = join(root, "docs/releases/licenses-report.json");
writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), flagged }, null, 2) + "\n");

if (flagged.length) {
  console.error("release: flagged licences (" + flagged.length + "):");
  for (const item of flagged) console.error("  - " + item.name + "@" + item.version + " (" + item.reason + ")");
  if (process.argv.includes("--strict")) process.exit(1);
  process.exit(0);
}
console.log("release: no unknown licences");
