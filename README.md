# DevSpace

Self-hosted devbox: one identity, a Go AI proxy, MCP harnesses, an admin desktop shell, and a dev-box desktop shell.

T3 Code and OpenBot stay in their own public forks. In each fork, `main` mirrors upstream and DevSpace changes live on `devspace`. Dashboard screens wait for design approval. The shells only sign in and show an empty frame.

Read [AGENTS.md](AGENTS.md) before changing the repo. The plan is in [docs/roadmap.md](docs/roadmap.md).

## What runs locally

| Service | Port | Role |
|---|---|---|
| `apps/api` | 3001 | Sign-in, users, allowances, tokens, servers, analytics |
| `apps/ai-proxy` | 8080 | Token check, allowance, Claude/Codex streaming, `GET /v1/usage` |
| `deploy/mock-cliproxy` | 8317 | Stand-in for CLIProxyAPI. No real AI account. |
| `apps/mcp-gateway` | 3200 | One MCP address for harnesses, cloud tools, and user connections |
| `apps/cloud` | 3201 | User files and default cloud MCP tools |
| `harnesses/test-echo` | 3100 | Example MCP harness |
| `harnesses/admin-control` | 3101 | Admin control MCP tools |
| `harnesses/servers-ops` | 3102 | Server health, logs, and analytics MCP tools |
| Postgres | 5432 | Users, token hashes, allowances, usage. Local Postgres, or a remote Postgres such as Neon for development. |

The admin desktop app starts with `pnpm admin:dev`. The dev-box desktop app starts with `pnpm dev-box:dev`. Both talk to a configurable API address from Rust.

Real pooled credentials never enter a user pod. Locally, the mock upstream returns fake credential headers; the proxy strips them.

## Setup

Requirements: Node 22, pnpm 10, Go 1.22, Rust stable, PostgreSQL 16, `curl`, `jq`. The admin app also needs the [Tauri Linux libraries](https://v2.tauri.app/start/prerequisites/). On Windows, run `pnpm setup:windows` once, then `pnpm dev`. That path does not need Bash or WSL.

```bash
# Ubuntu example
sudo apt-get install -y postgresql postgresql-contrib jq
sudo pg_ctlcluster 16 main start
sudo -u postgres psql -c "CREATE USER devspace WITH PASSWORD 'devspace' SUPERUSER;"
sudo -u postgres psql -c "CREATE DATABASE devspace OWNER devspace;"
sudo -u postgres psql -c "CREATE DATABASE devspace_test OWNER devspace;"
```

```bash
cp .env.example .env
```

`scripts/dev.sh` copies `.env` and generates `BETTER_AUTH_SECRET` when `.env` is missing. No real secrets belong in the repo.

### Local Postgres or a remote database

Local development can use the Postgres on this machine, with the URLs in `.env.example`. `pnpm dev` checks that Postgres is ready on `127.0.0.1:5432` when `DATABASE_URL` points at this machine.

Development can also use Neon. Production starts with self-hosted Postgres on the owner's cluster and may later move to Neon. The code stays standard Postgres and switches hosts through `DATABASE_URL`. Put the real connection strings only in `.env`, never in the repo.

- `DATABASE_URL` is the address the API, the AI proxy, and the cloud app use. On a remote host that offers a pooler, this is the pooled address. Harnesses check tokens through the API and do not use this address.
- `DATABASE_URL_DIRECT` is the direct address. Migrations and `pnpm create-admin` use it when it is set, and fall back to `DATABASE_URL`.
- Remote examples use `sslmode=verify-full`.
- The pooled address is PgBouncer in transaction mode. Do not use session advisory locks, session `SET`, temp tables, or `LISTEN`/`NOTIFY` on that connection. Use transaction-scoped locks.

When `DATABASE_URL` points at another host, `pnpm dev` skips the local Postgres check. Unit tests in CI stay on local Postgres.

## One command to start everything

```bash
pnpm dev
```

On Windows, from PowerShell in the repo root:

```powershell
pnpm setup:windows
pnpm dev
```

That installs dependencies, migrates Postgres, creates the first admin, writes MCP configs, and starts the mock CLIProxyAPI, API, proxy, cloud app, MCP gateway, and every registered harness.

Default admin (local only):

- email: `admin@devspace.local`
- password: `change-me-admin`

Open the OS desktop in a browser (no Tauri):

```bash
pnpm open
```

Then visit http://127.0.0.1:1421 and sign in as `admin@devspace.local`.

Native desktop apps:

```bash
pnpm admin:dev
pnpm dev-box:dev
```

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

The script signs in as the owner, creates a user with a setup link, sets allowances, signs in as that user, issues a token, streams mocked Claude and Codex, checks usage, exhausts the allowance, revokes the token, calls every registered harness tool, and checks that a disabled user is locked out.

## Harnesses

```bash
pnpm harness:create my-tool "My Tool"
pnpm harness:check
pnpm mcp:config
```

A registered harness is added to the generated Claude Code, Codex, Cursor, and OpenBot configs. Apps do not change.

## API endpoints

Session cookies come from the API. Both desktop apps keep the cookie in Rust through `crates/desktop-session`. CLI / proxy / MCP use a DevSpace bearer token.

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

`GET /v1/usage` matches T3 Code upstream `HttpQuotaResponse` v1. One account per provider. Several windows/meters per provider are allowed. Pooled account emails and ids are never included.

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

MCP configs for Claude Code, Codex, Cursor, and OpenBot come from `pnpm mcp:config`. See [docs/cli-mcp.md](docs/cli-mcp.md).

## Tests and CI

```bash
pnpm lint
pnpm typecheck
pnpm test
bash scripts/e2e.sh
```

CI checks TypeScript, Go, and Rust on Linux, including both desktop builds. Unit tests in CI stay on local Postgres. Area tests are discovered by `bash scripts/ci-areas.sh`. Windows and macOS bundles run only from the manual Desktop bundles workflow. Later parallel branches are listed in [docs/parallel-work.md](docs/parallel-work.md).

## Cursor proxy test

CLIProxyAPI has no Cursor account support. Findings from pointing `@cursor/sdk` 1.7.0 at a local stub are in [docs/cursor-proxy-test.md](docs/cursor-proxy-test.md).

## Layout

See the map in [AGENTS.md](AGENTS.md).
