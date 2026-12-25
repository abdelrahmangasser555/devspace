# Decisions

Where the task and the architecture notes differed, the task won. These are the choices made without stopping to ask.

## Dashboards held for design approval

The owner asked to approve dashboard design before any UI is built. `apps/admin` and `apps/developer` are not in this pull request. Started Next.js placeholders live on branch `cursor/dashboards-hold-4a91`. The API in this slice is the contract those dashboards will use.

## Languages and libraries

- **API:** TypeScript + Fastify. Sign-in and dashboards can change without restarting the AI proxy.
- **AI proxy:** Go, as proposed. Streaming SSE is straightforward with `net/http` reverse proxy and `FlushInterval = -1`.
- **Auth:** Better Auth still stores sessions and password hashes. DevSpace owns sign-in policy: several emails, per-user password/GitHub switches, and 2FA after every method. Public sign-up is off. Admins create users and receive a one-time setup link. `pnpm create-admin` creates the first owner.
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

A `local` region row exists for the first slice. Migration 002 also adds `roushdy`. Identities are written only in the central database. The regional check proposal is in [regions-identity.md](regions-identity.md).

## Identity and permissions

Choices made without stopping to ask:

- User ids stay permanent when the current region changes. Region move itself is a later feature.
- One `regionId` is both the user's current region for admin scoping and the devbox region.
- Users with no region are visible only to callers who hold the relevant permission for every region.
- Existing users keep password sign-in and devbox access so the first-slice data still works. New users get devbox only when an admin turns it on.
- The first existing admin becomes the owner. Other existing admins receive the built-in Administrator role, which is every permission in every region.
- GitHub is a DevSpace OAuth flow, not Better Auth social sign-up, so a GitHub login can never create a user.
- Better Auth's 2FA plugin is not used. It challenges password sign-in only. DevSpace challenges TOTP after password and GitHub, and blocks the rest of the API until enforced 2FA is set up.
- `/internal/token-hash-check` was used only by `scripts/e2e.sh`. It is removed. The e2e script now checks hashes in Postgres.
- Setup mail is not sent. `sendSetupEmail` is the empty hook for a later sender.
- Server permissions exist now. Server management endpoints do not.
- Allowances are unchanged. App, release, and quota controls stay for the next stage.
- Role names are global. A region-scoped admin can see role definitions if they have `roles.view`, but they still cannot see users or usage outside their regions, and they cannot grant a permission or region they do not hold.

See [api-permissions.md](api-permissions.md) for the dashboard contract.

## MCP

Harnesses authenticate with the same DevSpace token as the proxy. A user will later store Google Drive or public MCP connections in `mcp_connections` once, for every app.
