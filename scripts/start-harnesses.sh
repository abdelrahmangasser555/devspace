#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

while IFS=$'\t' read -r package port; do
  [[ -n "$package" ]] || continue
  pnpm --filter "$package" start >"$ROOT/tmp/logs/harness-${package}.log" 2>&1 &
  echo "started $package on port $port (pid $!)"
done < <(pnpm exec tsx -e 'import { loadRegistry } from "./packages/mcp-kit/src/index.ts"; const registry = loadRegistry(process.cwd()); for (const harness of registry.harnesses) console.log(`${harness.packageName}\t${harness.port}`);')
