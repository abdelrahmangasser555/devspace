#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateMcpConfigs, loadManifest, loadRegistry, manifestTools } from "../packages/mcp-kit/src/index.ts";
import { callTool, listTools } from "./mcp-client.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const token = process.env.DEVSPACE_TOKEN;
if (!token) {
  console.error("DEVSPACE_TOKEN is required");
  process.exit(1);
}

const registry = loadRegistry(root);
const configs = generateMcpConfigs(registry);
const claude = configs.claudeCode.mcpServers;
const started = [];

async function waitForHealth(port) {
  for (let i = 0; i < 40; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return true;
    } catch {
      // still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function ensureRunning(entry) {
  try {
    const response = await fetch(`http://127.0.0.1:${entry.port}/health`);
    if (response.ok) return;
  } catch {
    // start it
  }
  const { spawn } = await import("node:child_process");
  const child = spawn("pnpm", ["--filter", entry.packageName, "start"], {
    cwd: root,
    stdio: "ignore",
    env: process.env,
  });
  started.push(child);
  const ok = await waitForHealth(entry.port);
  if (!ok) throw new Error(`${entry.id} did not start on port ${entry.port}`);
}

for (const entry of registry.harnesses) {
  const name = `devspace-${entry.id}`;
  const server = claude[name];
  if (!server) throw new Error(`Generated Claude config is missing ${name}`);
  await ensureRunning(entry);
  const header = server.headers.Authorization.replace("${DEVSPACE_TOKEN}", token).replace(
    `Bearer \${${registry.tokenEnv}}`,
    `Bearer ${token}`,
  );
  const resolved = header.replace(`\${${registry.tokenEnv}}`, token);
  if (!resolved.includes(token)) {
    throw new Error(`Could not apply the DevSpace token to ${name}`);
  }

  const tools = await listTools(server.url, token);
  const names = new Set(tools.map((tool) => tool.name));
  const manifest = loadManifest(root, entry.dir);
  let examples = {};
  try {
    const mod = await import(join(root, entry.dir, "src/tools.ts"));
    examples = mod.TOOL_EXAMPLES ?? {};
  } catch {
    examples = {};
  }
  for (const tool of manifestTools(manifest)) {
    if (!names.has(tool)) throw new Error(`${entry.id} is missing tool ${tool}`);
    const result = await callTool(server.url, token, tool, examples[tool] ?? {});
    if (result.error) throw new Error(`${entry.id}.${tool} failed: ${JSON.stringify(result.error)}`);
    const text = JSON.stringify(result);
    if (!text.includes("content") && !text.includes("result")) {
      throw new Error(`${entry.id}.${tool} returned no content: ${text}`);
    }
  }
  console.log(`Connected ${name} with ${manifestTools(manifest).length} tool(s)`);
}

for (const child of started) child.kill();
console.log("Harness connect test passed");
