#!/usr/bin/env bash
# Production/CI start: compiled `node dist/index.js`. Run `pnpm node:build` first.
# Local development uses `pnpm dev` (tsx), not this script.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

mkdir -p "$ROOT/tmp/logs"

while IFS=$'\t' read -r id package port; do
  [[ -n "$package" ]] || continue
  # CI sets MCP_HARNESS_PORT=3100 for the test-echo slice. Each harness must still bind its registry port.
  MCP_HARNESS_PORT="$port" pnpm --filter "$package" start >"$ROOT/tmp/logs/harness-${id}.log" 2>&1 &
  echo "started $id on port $port (pid $!)"
done < <(pnpm exec tsx -e 'import { loadRegistry } from "./packages/mcp-kit/src/index.ts"; const registry = loadRegistry(process.cwd()); for (const harness of registry.harnesses) console.log(`${harness.id}\t${harness.packageName}\t${harness.port}`);')
