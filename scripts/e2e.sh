#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
# shellcheck disable=SC1091
source "$ROOT/scripts/load-env.sh"

API="${BETTER_AUTH_URL:-http://127.0.0.1:3001}"
PROXY="http://127.0.0.1:${AI_PROXY_PORT:-8080}"
MCP="http://127.0.0.1:${MCP_HARNESS_PORT:-3100}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@devspace.local}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-change-me-admin}"
USER_EMAIL="dev-$(date +%s)@devspace.local"
USER_PASSWORD="developer-pass"
COOKIE_ADMIN="$ROOT/tmp/admin.cookie"
COOKIE_USER="$ROOT/tmp/user.cookie"
SECRET_MARKERS=("mock-pooled-oauth-token-do-not-leak" "pooled-account@example.invalid" "${CLIPROXY_API_KEY:-local-cliproxy-dev-key}")

mkdir -p "$ROOT/tmp"

fail() { echo "E2E FAIL: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null || fail "$1 is required"; }
need curl
need jq

echo "== health =="
curl -fsS "$API/health" | jq -e '.ok == true' >/dev/null
curl -fsS "$PROXY/health" | jq -e '.ok == true' >/dev/null
curl -fsS "$MCP/health" | jq -e '.ok == true' >/dev/null

echo "== admin sign-in =="
curl -fsS -c "$COOKIE_ADMIN" -H 'content-type: application/json' \
  -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$ADMIN_PASSWORD\"}" \
  "$API/api/auth/sign-in/email" >/dev/null

echo "== developer cannot call admin API =="
# created below; first prove unauthenticated admin is 401
code="$(curl -s -o /tmp/admin-unauth.json -w '%{http_code}' "$API/v1/admin/users")"
[[ "$code" == "401" ]] || fail "unauthenticated admin list should be 401, got $code"

echo "== admin creates user =="
create="$(curl -fsS -b "$COOKIE_ADMIN" -H 'content-type: application/json' \
  -d "{\"email\":\"$USER_EMAIL\",\"name\":\"Dev User\",\"regionId\":\"local\",\"devboxEnabled\":true}" \
  "$API/v1/admin/users")"
USER_ID="$(echo "$create" | jq -r '.user.id')"
SETUP_URL="$(echo "$create" | jq -r '.setupUrl')"
[[ -n "$USER_ID" && "$USER_ID" != "null" ]] || fail "user id missing: $create"
[[ "$SETUP_URL" == "$API"/v1/setup/* ]] || fail "setup link missing: $create"
SETUP_TOKEN="${SETUP_URL##*/}"
curl -fsS -H 'content-type: application/json' \
  -d "{\"password\":\"$USER_PASSWORD\"}" \
  "$API/v1/setup/$SETUP_TOKEN" >/dev/null
curl -fsS -b "$COOKIE_ADMIN" -H 'content-type: application/json' \
  -X PUT "$API/v1/admin/users/$USER_ID/devbox" \
  -d '{"enabled":true,"regionId":"local"}' >/dev/null

echo "== admin sets allowances =="
curl -fsS -b "$COOKIE_ADMIN" -H 'content-type: application/json' \
  -X PUT "$API/v1/admin/users/$USER_ID/allowances" \
  -d '{"provider":"claude","meterId":"claude-monthly","kind":"monthly","label":"Monthly","limitUnits":40}' >/dev/null
curl -fsS -b "$COOKIE_ADMIN" -H 'content-type: application/json' \
  -X PUT "$API/v1/admin/users/$USER_ID/allowances" \
  -d '{"provider":"codex","meterId":"codex-monthly","kind":"monthly","label":"Monthly","limitUnits":40}' >/dev/null

echo "== user signs in and creates token =="
curl -fsS -c "$COOKIE_USER" -H 'content-type: application/json' \
  -d "{\"email\":\"$USER_EMAIL\",\"password\":\"$USER_PASSWORD\"}" \
  "$API/api/auth/sign-in/email" >/dev/null

admin_as_user="$(curl -s -o /tmp/admin-as-user.json -w '%{http_code}' -b "$COOKIE_USER" "$API/v1/admin/users")"
[[ "$admin_as_user" == "403" ]] || fail "developer must not access admin API, got $admin_as_user"

token_json="$(curl -fsS -b "$COOKIE_USER" -H 'content-type: application/json' \
  -d '{"name":"e2e"}' "$API/v1/tokens")"
TOKEN="$(echo "$token_json" | jq -r '.token.secret')"
TOKEN_ID="$(echo "$token_json" | jq -r '.token.id')"
[[ "$TOKEN" == dsp_* ]] || fail "token was not issued"

hash_gone="$(curl -s -o /tmp/hash-gone.json -w '%{http_code}' "$API/internal/token-hash-check?token=$TOKEN")"
[[ "$hash_gone" == "404" ]] || fail "unauthenticated token-hash-check should be gone, got $hash_gone"
hash_rows="$(cd "$ROOT/apps/api" && TOKEN="$TOKEN" node --input-type=module -e '
import pg from "pg";
import { createHash } from "node:crypto";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const token = process.env.TOKEN;
const hash = createHash("sha256").update(token).digest("hex");
const plain = await pool.query("SELECT COUNT(*)::int AS n FROM devspace_tokens WHERE token_hash = $1", [token]);
const hashed = await pool.query("SELECT COUNT(*)::int AS n FROM devspace_tokens WHERE token_hash = $1", [hash]);
console.log(`${plain.rows[0].n} ${hashed.rows[0].n}`);
await pool.end();
')"
[[ "$hash_rows" == "0 1" ]] || fail "token plaintext was stored or hash missing: $hash_rows"

echo "== stream mocked Claude and Codex =="
claude_out="$(curl -fsS -N -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"model":"claude-mock","stream":true,"messages":[{"role":"user","content":"hi"}]}' \
  "$PROXY/anthropic/v1/messages")"
echo "$claude_out" | grep -q "Mock Claude" || fail "claude stream missing mock text: $claude_out"

codex_out="$(curl -fsS -N -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"model":"codex-mock","stream":true,"input":"hi"}' \
  "$PROXY/codex/v1/responses")"
echo "$codex_out" | grep -q "Mock Codex" || fail "codex stream missing mock text: $codex_out"

for marker in "${SECRET_MARKERS[@]}"; do
  echo "$claude_out$codex_out" | grep -F "$marker" && fail "upstream credential leaked in stream: $marker"
done

echo "== usage moves =="
usage="$(curl -fsS -H "Authorization: Bearer $TOKEN" "$PROXY/v1/usage")"
echo "$usage" | jq -e '.version == 1 and (.accounts | length) >= 2' >/dev/null || fail "usage shape: $usage"
echo "$usage" | jq -e '.accounts[] | select(.id=="claude") | .windows[0].usedPercent > 0' >/dev/null \
  || fail "claude usedPercent did not move: $usage"
echo "$usage" | jq -e '.accounts[] | select(.id=="codex") | .windows[0].usedPercent > 0' >/dev/null \
  || fail "codex usedPercent did not move: $usage"
echo "$usage" | grep -E 'pooled-account|example.invalid|mock-pooled' && fail "usage leaked pooled identity"

summary="$(curl -fsS -b "$COOKIE_USER" "$API/v1/usage-summary")"
echo "$summary" | jq -e '.meters | length >= 2' >/dev/null || fail "developer usage summary missing"

admin_usage="$(curl -fsS -b "$COOKIE_ADMIN" "$API/v1/admin/usage")"
echo "$admin_usage" | jq -e '.records | length >= 2' >/dev/null || fail "admin usage records missing"

echo "== exhaust allowance =="
# 40 unit limit; each mock call is about 20 units. Keep calling until refused.
refused=0
for i in 1 2 3 4 5 6; do
  code="$(curl -s -o /tmp/quota-body.json -w '%{http_code}' -H "Authorization: Bearer $TOKEN" \
    -H 'content-type: application/json' \
    -d '{"model":"claude-mock","stream":true,"messages":[{"role":"user","content":"hi"}]}' \
    "$PROXY/anthropic/v1/messages")"
  if [[ "$code" == "429" ]]; then
    refused=1
    grep -q "allowance" /tmp/quota-body.json || fail "429 body was not clear: $(cat /tmp/quota-body.json)"
    break
  fi
done
[[ "$refused" == "1" ]] || fail "allowance exhaustion was not refused"

echo "== revoke token =="
curl -fsS -b "$COOKIE_USER" -X POST "$API/v1/tokens/$TOKEN_ID/revoke" >/dev/null
revoked_code="$(curl -s -o /tmp/revoked.json -w '%{http_code}' -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"model":"codex-mock","stream":false,"input":"hi"}' \
  "$PROXY/codex/v1/responses")"
[[ "$revoked_code" == "401" ]] || fail "revoked token should be 401, got $revoked_code"
grep -q "revoked" /tmp/revoked.json || fail "revoked error was not clear: $(cat /tmp/revoked.json)"

echo "== MCP harness =="

# Issue a fresh token because the previous one was revoked.
token_json="$(curl -fsS -b "$COOKIE_USER" -H 'content-type: application/json' \
  -d '{"name":"mcp"}' "$API/v1/tokens")"
MCP_TOKEN="$(echo "$token_json" | jq -r '.token.secret')"
mcp_unauth="$(curl -s -o /tmp/mcp-unauth.json -w '%{http_code}' -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"e2e","version":"0"}}}' \
  "$MCP/mcp")"
[[ "$mcp_unauth" == "401" ]] || fail "MCP without token should be 401, got $mcp_unauth"

mcp_init="$(curl -fsS -H "Authorization: Bearer $MCP_TOKEN" -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"e2e","version":"0"}}}' \
  "$MCP/mcp")"
echo "$mcp_init" | grep -q "devspace-test-echo" || fail "MCP initialize failed: $mcp_init"

echo "== generated MCP config lists and calls every registered tool =="
DEVSPACE_TOKEN="$MCP_TOKEN" pnpm harness:check
DEVSPACE_TOKEN="$MCP_TOKEN" pnpm harness:connect

echo "== disable locks the user out everywhere =="
curl -fsS -b "$COOKIE_ADMIN" -H 'content-type: application/json' \
  -d '{"disabled":true}' "$API/v1/admin/users/$USER_ID/disable" >/dev/null
disabled_proxy="$(curl -s -o /tmp/disabled-proxy.json -w '%{http_code}' -H "Authorization: Bearer $MCP_TOKEN" \
  "$PROXY/v1/usage")"
[[ "$disabled_proxy" == "401" || "$disabled_proxy" == "403" ]] || fail "disabled user proxy token should fail, got $disabled_proxy"
disabled_mcp="$(curl -s -o /tmp/disabled-mcp.json -w '%{http_code}' -H "Authorization: Bearer $MCP_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"e2e","version":"0"}}}' \
  "$MCP/mcp")"
[[ "$disabled_mcp" == "401" ]] || fail "disabled user MCP token should fail, got $disabled_mcp"
disabled_me="$(curl -s -o /tmp/disabled-me.json -w '%{http_code}' -b "$COOKIE_USER" "$API/v1/me")"
[[ "$disabled_me" == "401" || "$disabled_me" == "403" ]] || fail "disabled user session should fail, got $disabled_me"

echo
echo "E2E PASS"
