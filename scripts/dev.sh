#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ ! -f .env ]]; then
  cp .env.example .env
  secret="$(openssl rand -base64 32 | tr -d '\n')"
  sed -i "s|^BETTER_AUTH_SECRET=.*|BETTER_AUTH_SECRET=${secret}|" .env
  echo "Wrote .env from .env.example with a generated BETTER_AUTH_SECRET."
fi

# shellcheck disable=SC1091
source "$ROOT/scripts/load-env.sh"
bash "$ROOT/scripts/ensure-postgres.sh"

if ! command -v pnpm >/dev/null 2>&1; then
  echo "pnpm is required" >&2
  exit 1
fi
if ! command -v go >/dev/null 2>&1; then
  echo "Go is required" >&2
  exit 1
fi

pnpm install
pnpm --filter @devspace/db migrate
pnpm --filter @devspace/api create-admin
pnpm mcp:config

mkdir -p "$ROOT/tmp/logs" "$ROOT/apps/ai-proxy/bin"
(cd "$ROOT/apps/ai-proxy" && go build -o bin/ai-proxy ./cmd/ai-proxy)

cleanup() {
  if [[ -f "$ROOT/tmp/dev.pids" ]]; then
    while read -r pid; do
      kill "$pid" >/dev/null 2>&1 || true
    done < "$ROOT/tmp/dev.pids"
  fi
}
trap cleanup EXIT INT TERM

: > "$ROOT/tmp/dev.pids"

start() {
  local name="$1"
  shift
  "$@" >"$ROOT/tmp/logs/${name}.log" 2>&1 &
  echo $! >> "$ROOT/tmp/dev.pids"
  echo "started $name (pid $!)"
}

start mock pnpm --filter @devspace/mock-cliproxy start
start api pnpm --filter @devspace/api start
start proxy "$ROOT/apps/ai-proxy/bin/ai-proxy"
start developer pnpm --filter @devspace/developer-web dev

while IFS=$'\t' read -r id package port; do
  start "harness-${id}" env MCP_HARNESS_PORT="$port" pnpm --filter "$package" start
done < <(pnpm exec tsx -e 'import { loadRegistry } from "./packages/mcp-kit/src/index.ts"; const registry = loadRegistry(process.cwd()); for (const harness of registry.harnesses) console.log(`${harness.id}\t${harness.packageName}\t${harness.port}`);')

echo
echo "DevSpace local stack"
echo "  API:        http://127.0.0.1:${API_PORT:-3001}"
echo "  AI proxy:   http://127.0.0.1:${AI_PROXY_PORT:-8080}"
echo "  Developer:  http://127.0.0.1:3003"
echo "  Mock CPA:   http://127.0.0.1:${MOCK_CLIPROXY_PORT:-8317}"
echo "  Admin app:  pnpm admin:dev"
echo "  Admin login ${ADMIN_EMAIL:-admin@devspace.local}"
echo
echo "Logs: $ROOT/tmp/logs"
echo "Press Ctrl+C to stop."

wait
