# Decisions for the first slice

Where the task and the architecture notes differed, the task won. These are the choices made without stopping to ask.

## Dashboards held for design approval

The owner asked to approve dashboard design before any UI is built. `apps/admin` and `apps/developer` are not in this pull request. Started Next.js placeholders live on branch `cursor/dashboards-hold-4a91`. The API in this slice is the contract those dashboards will use.

## Languages and libraries

- **API:** TypeScript + Fastify. Sign-in and dashboards can change without restarting the AI proxy.
- **AI proxy:** Go, as proposed. Streaming SSE is straightforward with `net/http` reverse proxy and `FlushInterval = -1`.
- **Auth:** Better Auth with email and password. Identity links live in `identity_links` so another IdP can join later. Public sign-up is off; admins create users; `pnpm create-admin` creates the first admin.
- **Database access:** SQL migrations in `packages/db`, `pg` in Node, `pgx` in Go.

## Tokens

- Format `dsp_` plus random bytes.
- Only SHA-256 hashes are stored. The secret is returned once at issue time.
- List shows a prefix. Revocation is immediate.

## Allowances and concurrency

- A user has one visible account per provider and one or more meters (`session`, `weekly`, `monthly`, `other`).
- Units are input tokens plus output tokens from the upstream usage fields.
- Before forwarding, the proxy locks the user's meters and reserves 50 units. Concurrent requests near the limit cannot both pass if the reservation would exhaust the meter. After the stream, the reservation is replaced with actual usage.
- If usage cannot be parsed, a successful request still counts 1 unit so a silent stream cannot be free.

## Local upstream

- The slice talks to CLIProxyAPI's HTTP shape (`/v1/messages`, `/v1/responses`).
- Local start uses `deploy/mock-cliproxy` so no real Claude or Codex account is required.
- Production points `CLIPROXY_URL` at a real CLIProxyAPI. User pods still only know the DevSpace proxy.

## Company later

`companies`, nullable `company_id` on users, allowances, and usage records, and `plans` / `plan_allowances` exist now. No company dashboard is built.

## Regions

A `local` region row exists. One cluster per region and one admin for all regions stay a later installer concern.

## MCP

Harnesses authenticate with the same DevSpace token as the proxy. A user will later store Google Drive or public MCP connections in `mcp_connections` once, for every app.
