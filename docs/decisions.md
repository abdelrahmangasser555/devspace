# Decisions

Where the task and the architecture notes differed, the task won. These are the choices made without stopping to ask.

## Dashboards held for design approval

The owner asked to approve dashboard design before any UI is built. This frame adds sign-in shells only: `apps/admin-desktop` and `apps/dev-box`. Started Next.js placeholders live on branch `cursor/dashboards-hold-4a91` and were not reused. The API is the contract those dashboards will use.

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
- Before forwarding, the proxy locks the user's meters and reserves every remaining unit on those meters. A second request for the same user and provider cannot start until the first settles, so concurrent large requests cannot overshoot the limit. After the stream, the reservation is replaced with actual usage.
- Reservations last 10 minutes and are refreshed every 2 seconds while the stream is open. If a reservation row is already gone at settle time, usage is still added to the meters.
- Usage is parsed as the stream passes, so a long response is not capped by a 2 MB capture buffer. If the client disconnects, the deferred handler still settles from the usage seen so far.
- If usage cannot be parsed, a successful request still counts 1 unit so a silent stream cannot be free.
- Only `POST /anthropic/v1/messages` and `POST /codex/v1/responses` are forwarded. The model name must match the provider being charged.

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
- Role names are global. A caller can list, edit, delete, assign, or unassign a role only when every grant on that role is within the caller's own permissions and regions.
- A non-owner admin cannot change the owner or anyone who holds a permission or region the caller does not hold. That check lives in `apps/api/src/manage.ts` and is used by every route that acts on another user.
- `/api/auth/*` forwards only password sign-in and get-session. Other Better Auth routes stay closed so they cannot skip 2FA, disabled accounts, or DevSpace history.
- GitHub OAuth state is bound to an HttpOnly cookie set when sign-in starts.
- Replacing confirmed 2FA requires the current factor. The live secret stays in place until the new secret is confirmed.
- Password and 2FA failures are limited per user as well as per IP. The per-user limits are higher so one address cannot lock a real user out as easily as the per-IP limit locks that address.
- Ownership transfer updates both users in one database transaction.
- `apps/api/src/app.ts` only builds the Fastify app and registers route modules. Shared owner, region, and scope checks stay in `manage.ts` and `access.ts`.

See [api-permissions.md](api-permissions.md) for the dashboard contract.

## MCP

Harnesses authenticate with the same DevSpace token as the proxy. A user will later store Google Drive or public MCP connections in `mcp_connections` once, for every app.

## Codebase frame (2026-12-25)

The owner asked for this layout. Choices made while building it:

- Admin dashboard is a Tauri 2 desktop app. Rust owns the session. The webview never stores the API cookie.
- The developer app is now `apps/dev-box`, also a Tauri 2 desktop app. Both apps share `crates/desktop-session` and keep separate keychain services: `devspace-admin` and `devspace-dev-box`.
- Changing the API address clears the stored session cookie. A cookie is sent only when its stored origin matches the current API address.
- Dashboard logic lives in `@devspace/dashboard-core` with no DOM, React DOM, or Tauri imports, so a later mobile app can reuse it. The API client takes a pluggable transport.
- The API CORS list still names the old developer origin and does not allow the Tauri origin. Changing CORS would be an API edit, which this change does not make. Both desktop apps call the API from Rust.
- Session cookies are `SameSite=Lax` and `HttpOnly`. Rust keeps the cookie and writes it to the OS keychain when a keychain is available. If the keychain is missing, the process keeps the cookie in memory for that run.
- A later API change could add a desktop token or allow the Tauri origin. That is not required for the shells.
- Dashboards use Vite and React, not the unused Next.js placeholders from `cursor/dashboards-hold-4a91`. Those placeholders had no screens.
- `crates/installer`, `crates/node-agent`, `apps/mcp-gateway`, and `apps/cloud` are skeletons so later branches do not need to reshape the lockfiles first.
- Area routes, contracts, and client methods are already split and registered. Later branches edit those owned files. See `docs/parallel-work.md`.
- After this frame, four branches share one pull request each. Dependent areas stay on the same branch and are committed in order.
- T3 Code and OpenBot forks keep `main` as an exact upstream mirror. DevSpace changes live on `devspace`. A sync fast-forwards `main`, merges `main` into a new branch from `devspace`, and opens a pull request into `devspace`. Never rebase or force-push `devspace`. The forks are public, so they hold no secrets or private DevSpace details.
- Harness token checks still open Postgres through `packages/mcp-kit`. That keeps the current harness working. It should move behind an API token-check endpoint later, so harnesses do not need `DATABASE_URL`. Until then, only `apps/api`, `packages/db`, `packages/mcp-kit`, and harnesses may touch the database.
- Development may use local Postgres or a remote Postgres such as Neon. Production is not chosen yet, so access stays standard Postgres. Apps use `DATABASE_URL`. Migrations and create-admin use `DATABASE_URL_DIRECT` when it is set. The pooled address is transaction-mode PgBouncer. Unit tests in CI stay on local Postgres. Test databases belong to the connecting role.
- Harness rollback records every version and its release notes in `harnesses/registry.json`. The previous version stays in git and in `releases/`. The later admin rollback screen reads that history.
- OpenBot does not read a shared MCP file. The generator still writes `tmp/mcp-config/openbot.json` so the OpenBot fork can load the same registry.
- Claude Code reads `.claude/skills/`. Each skill there is a symlink to `.agents/skills/`, which stays the only source.
- `CLAUDE.md` only imports `AGENTS.md`, so Claude Code sessions that prefer `CLAUDE.md` still see the same guide.
- Company dashboard is later and is not a folder yet.
