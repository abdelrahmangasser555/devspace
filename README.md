# DevSpace

Self-hosted devbox: one identity, a Go AI proxy, MCP harnesses, an admin desktop shell, and a developer web shell.

T3 Code and OpenBot stay in their own repos. Dashboard screens wait for design approval. The shells only sign in and show an empty frame.

Read [AGENTS.md](AGENTS.md) before changing the repo. The plan is in [docs/roadmap.md](docs/roadmap.md).

## What runs locally

| Service | Port | Role |
|---|---|---|
| `apps/api` | 3001 | Sign-in, users, allowances, tokens |
| `apps/ai-proxy` | 8080 | Token check, allowance, Claude/Codex streaming, `GET /v1/usage` |
| `apps/developer-web` | 3003 | Developer sign-in shell |
| `deploy/mock-cliproxy` | 8317 | Stand-in for CLIProxyAPI |
| `harnesses/test-echo` | 3100 | Example MCP harness |
| Postgres | 5432 | Users, token hashes, allowances, usage |

The admin desktop app is started separately with `pnpm admin:dev`. It talks to a configurable API address.

## Setup

Requirements: Node 22, pnpm 10, Go 1.22, Rust stable, PostgreSQL 16, `curl`, `jq`. The admin app also needs the [Tauri Linux libraries](https://v2.tauri.app/start/prerequisites/).

```bash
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

## One command to start everything

```bash
pnpm dev
```

That installs dependencies, migrates Postgres, creates the first admin, writes MCP configs, and starts the mock CLIProxyAPI, API, proxy, developer web shell, and every registered harness.

Default admin (local only):

- email: `admin@devspace.local`
- password: `change-me-admin`

Developer shell: http://127.0.0.1:3003

Admin desktop:

```bash
pnpm admin:dev
```

## Prove the slice

With the stack running:

```bash
bash scripts/e2e.sh
```

## Harnesses

```bash
pnpm harness:create my-tool "My Tool"
pnpm harness:check
pnpm mcp:config
```

A registered harness is added to the generated Claude Code, Codex, Cursor, and OpenBot configs. Apps do not change.

## Tests and CI

```bash
pnpm lint
pnpm typecheck
pnpm test
bash scripts/e2e.sh
```

CI checks TypeScript, Go, and Rust on Linux, including a desktop build. Windows and macOS bundles run only from the manual Desktop bundles workflow.

## Layout

See the map in [AGENTS.md](AGENTS.md).
