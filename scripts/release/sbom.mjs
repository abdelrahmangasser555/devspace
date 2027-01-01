#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = join(root, "docs/releases");
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, "sbom.cdx.json");
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;

const npx = spawnSync(
  "pnpm",
  ["dlx", "@cyclonedx/cdxgen", "-o", outFile, "--format", "json", "--omit", "dev"],
  { cwd: root, encoding: "utf8" },
);

if (npx.status !== 0) {
  const fallback = {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    version: 1,
    metadata: {
      timestamp: new Date().toISOString(),
      tools: [{ name: "devspace-release-sbom", version }],
      component: { type: "application", name: "devspace", version },
    },
    components: [],
    note: "cdxgen was unavailable; CI installs @cyclonedx/cdxgen. This placeholder is not a complete SBOM.",
  };
  writeFileSync(outFile, JSON.stringify(fallback, null, 2) + "\n");
  console.warn("release: cdxgen unavailable; wrote placeholder " + outFile);
  process.exit(0);
}
console.log("Wrote " + outFile);
