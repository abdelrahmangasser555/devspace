# DevSpace

DevSpace backend: managed identity for every region, hashed DevSpace tokens, a Go AI proxy in front of CLIProxyAPI, usage metering, and a token-authenticated MCP test harness.

Dashboards (`apps/admin`, `apps/developer`) are **not** in this slice. The owner asked to approve dashboard design before any UI is built. The API already covers what those dashboards will need. See [docs/decisions.md](docs/decisions.md).

T3 Code and OpenBot stay in their own repos. This repo does not vendor them.

## What runs locally

| Service | Port | Role |
|---|---|---|
| `apps/api` | 3001 | Sign-in, users, allowances, tokens |
| `apps/ai-proxy` | 8080 | Token check, allowance, Claude/Codex streaming, `GET /v1/usage` |
| `deploy/mock-cliproxy` | 8317 | Stand-in for CLIProxyAPI. No real AI account. |
| `harnesses/test-echo` | 3100 | MCP server authenticated with a DevSpace token |
| Postgres | 5432 | Users, tokens (hashes only), allowances, usage |

Real pooled credentials never enter a user pod. Locally, the mock upstream returns fake credential headers; the proxy strips them.

## Setup

Requirements: Node 22, pnpm 10, Go 1.22, PostgreSQL 16, `curl`, `jq`.

```bash
# Ubuntu example
sudo apt-get install -y postgresql postgresql-contrib jq
sudo pg_ctlcluster 16 main start
sudo -u postgres psql -c "CREATE USER devspace WITH PASSWORD 'devspace' SUPERUSER;"
sudo -u postgres psql -c "CREATE DATABASE devspace OWNER devspace;"
```

Copy the example env if you want to edit it first. `scripts/dev.sh` will copy it and generate `BETTER_AUTH_SECRET` when `.env` is missing.

```bash
cp .env.example .env
```

No real secrets belong in the repo.

## One command to start everything

```bash
pnpm dev
```

That installs dependencies, migrates Postgres, creates the first admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD`, builds the Go proxy, and starts the mock CLIProxyAPI, API, proxy, and MCP harness.

Default admin (local only):

- email: `admin@devspace.local`
- password: `change-me-admin`

Create the first admin yourself:

```bash
pnpm migrate
ADMIN_EMAIL=admin@devspace.local ADMIN_PASSWORD=change-me-admin pnpm create-admin
```

## Prove the slice

With the stack running:

```bash
bash scripts/e2e.sh
```

The script signs in as the owner, creates a user with a setup link, sets allowances, signs in as that user, issues a token, streams mocked Claude and Codex, checks usage, exhausts the allowance, revokes the token, calls the MCP harness, and checks that a disabled user is locked out.

## API endpoints

Session cookies come from Better Auth. Browser dashboards will send those cookies. CLI / proxy / MCP use a DevSpace bearer token.

### Auth

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/sign-in/email` | none | Email and password sign-in |
| GET | `/v1/auth/github/start` | none | Start GitHub sign-in |
| POST | `/v1/auth/2fa/verify` | challenge | Finish sign-in with TOTP or a recovery code |
| POST | `/v1/auth/sign-out` | session | End the session |
| GET | `/api/auth/get-session` | session | Current Better Auth session |
| GET | `/health` | none | Liveness |
| GET | `/v1/me` | session | Signed-in user |
| GET | `/v1/me/permissions` | session | Effective permissions for the dashboards |

Public email sign-up is disabled. Admins create users and receive a one-time setup link. The first admin created by script becomes the owner. Full route and permission lists are in [docs/api-permissions.md](docs/api-permissions.md).

### Developer (session)

| Method | Path | Purpose |
|---|---|---|
| GET | `/v1/tokens` | List tokens (prefix only, never the secret) |
| POST | `/v1/tokens` | Issue a token; secret is returned once |
| POST | `/v1/tokens/:id/revoke` | Revoke a token |
| GET | `/v1/usage-summary` | Percentage used and left per meter |

### Admin (session, permission and region checked on the server)

Admin routes cover users, emails, sign-in methods, 2FA, setup links, roles, devbox access, allowances, usage, and action history. See [docs/api-permissions.md](docs/api-permissions.md).

A session without admin permissions that calls `/v1/admin/*` gets `403`. No session gets `401`. A region-scoped admin asking for another region's user gets `404`. A non-owner admin cannot change the owner or anyone with wider permissions or regions. `/api/auth/*` exposes only password sign-in and get-session.

### AI proxy (DevSpace token)

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness |
| GET | `/v1/usage` | T3 Code `HttpQuotaResponse` v1 |
| POST | `/anthropic/v1/messages` | Claude Messages, streamed through CLIProxyAPI |
| POST | `/codex/v1/responses` | Codex Responses, streamed through CLIProxyAPI |

`GET /v1/usage` matches T3 Code upstream `HttpQuotaResponse` v1 (`packages/contracts/src/providerUsageLimits.ts` and `docs/user/usage.md` in [pingdotgg/t3code](https://github.com/pingdotgg/t3code)):

```json
{
  "version": 1,
  "accounts": [
    {
      "id": "claude",
      "label": "Claude",
      "providerInstanceId": "devspace-claude",
      "windows": [
        {
          "id": "claude-monthly",
          "kind": "monthly",
          "label": "Monthly",
          "usedPercent": 35,
          "resetsAt": "2026-12-01T00:00:00Z"
        }
      ]
    }
  ]
}
```

One account per provider. Several windows/meters per provider are allowed. Pooled account emails and ids are never included.

When the allowance is used up the proxy returns `429` with `allowance_exhausted`. A request whose estimated input does not fit is refused. Claude `max_tokens` is lowered to what remains. Codex `max_output_tokens` is lowered only when the client sent it. If the client omits an output limit, the proxy counts generated text as the reply streams and ends the reply with `allowance_exhausted`. Several requests for the same user and provider can run at once while remaining units cover those reservations. A revoked token returns `401` with `token_revoked`. Other paths under `/anthropic/` or `/codex/` return `404`. The model must belong to the provider being charged. The token is checked first. Bodies larger than 32 MB return `413` with `request_too_large`. Extra requests past the in-flight limit return `429` with `in_flight_limit`.

## Connect a CLI

Issue a token from `POST /v1/tokens` after signing in. Put only that token in the pod or shell.

Claude Code:

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:8080/anthropic
export ANTHROPIC_AUTH_TOKEN="$DEVSPACE_TOKEN"
```

Codex (`~/.codex/config.toml`):

```toml
model_provider = "devspace"

[model_providers.devspace]
name = "DevSpace"
base_url = "http://127.0.0.1:8080/codex"
wire_api = "responses"
env_key = "DEVSPACE_TOKEN"
```

MCP test harness, Claude Code:

```bash
claude mcp add --transport http devspace-test http://127.0.0.1:3100/mcp \
  --header "Authorization: Bearer $DEVSPACE_TOKEN"
```

MCP test harness, Codex:

```toml
[mcp_servers.devspace-test]
url = "http://127.0.0.1:3100/mcp"
bearer_token_env_var = "DEVSPACE_TOKEN"
```

Exact copies also live in [docs/cli-mcp.md](docs/cli-mcp.md).

## Layout

```
apps/api          TypeScript sign-in, users, roles, tokens, usage, history
apps/ai-proxy     Go AI traffic, limits, usage, in front of CLIProxyAPI
packages/db       Postgres schema and migrations
packages/mcp-kit  Shared MCP auth and CLI config helpers
harnesses/        Test MCP server
deploy/           Local mock CLIProxyAPI
scripts/          Local start and end-to-end proof
docs/             Decisions, CLI config, Cursor proxy test
```

`apps/mcp-gateway` and `apps/cloud` come later and are not created as empty folders. Company dashboards come later; users, allowances, and usage rows already have a nullable `company_id`.

## Tests and CI

```bash
pnpm lint
pnpm typecheck
pnpm test
bash scripts/e2e.sh
```

GitHub Actions runs lint, types, unit tests, and the end-to-end script against Postgres and the mock upstream.

## Cursor proxy test

CLIProxyAPI has no Cursor account support. Findings from pointing `@cursor/sdk` 1.7.0 at a local stub are in [docs/cursor-proxy-test.md](docs/cursor-proxy-test.md).
