#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateMcpConfigs, loadRegistry } from "../packages/mcp-kit/src/index.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const registry = loadRegistry(root);
const configs = generateMcpConfigs(registry);
const outDir = join(root, "tmp/mcp-config");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "claude-code.json"), `${JSON.stringify(configs.claudeCode, null, 2)}\n`);
writeFileSync(join(outDir, "cursor.json"), `${JSON.stringify(configs.cursor, null, 2)}\n`);
writeFileSync(join(outDir, "openbot.json"), `${JSON.stringify(configs.openbot, null, 2)}\n`);
writeFileSync(join(outDir, "codex.toml"), `${configs.codexToml}\n`);
console.log(`Wrote MCP configs for the gateway (${registry.harnesses.length} registered harness(es)) to tmp/mcp-config`);
