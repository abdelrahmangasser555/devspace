#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# Workspace packages and crates are discovered here. A new area test script
# does not require a workflow edit.
pnpm -r --if-present test
cargo test --workspace
