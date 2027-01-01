#!/usr/bin/env node
/**
 * Production bundle for API, MCP gateway, cloud, harnesses, and the studio worker.
 * Workspace TypeScript is inlined. ExcelJS / Marp / IronCalc stay external so a
 * dynamic import() only loads them in a worker (or the first studio XLSX request).
 */
import * as esbuild from "esbuild";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

const entry = process.argv[2] ?? "src/index.ts";
const outdir = process.argv[3] ?? "dist";
const pkgDir = process.cwd();

const outAbs = path.resolve(pkgDir, outdir);
rmSync(outAbs, { recursive: true, force: true });
mkdirSync(outAbs, { recursive: true });

const heavy = [
  "exceljs",
  "@marp-team/marp-core",
  "@marp-team/marp-cli",
  "@ironcalc/wasm",
  "pptxgenjs",
  "pdf-lib",
  "playwright",
  "playwright-core",
  "@napi-rs/canvas",
  "sharp",
];

await esbuild.build({
  absWorkingDir: pkgDir,
  entryPoints: [entry],
  bundle: true,
  platform: "node",
  format: "esm",
  splitting: true,
  outdir,
  outbase: path.posix.dirname(entry.replaceAll("\\", "/")) || ".",
  sourcemap: true,
  target: "node22",
  logLevel: "warning",
  legalComments: "none",
  // Node ESM bundles still need require() for a few CJS deps (Fastify/Ajv, pg).
  banner: {
    js: 'import { createRequire as __dsCreateRequire } from "node:module"; import { fileURLToPath as __dsFileURLToPath } from "node:url"; import { dirname as __dsDirname } from "node:path"; const require = __dsCreateRequire(import.meta.url); const __filename = __dsFileURLToPath(import.meta.url); const __dirname = __dsDirname(__filename);',
  },
  external: ["pg", "pg-native", ...heavy],
  plugins: [
    {
      name: "external-native-addons",
      setup(build) {
        build.onResolve({ filter: /\.node$/ }, (args) => ({
          path: args.path,
          external: true,
        }));
      },
    },
  ],
});
