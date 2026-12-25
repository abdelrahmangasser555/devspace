# Parallel work

Shared pieces land in PR #4. After that, four branches start from those pieces. Each branch has one pull request. Work that depends on other work stays on the same branch and is committed in order, so nothing has to be merged midway.

## Merge order

1. PR #2 (`cursor/identity-permissions-618d`)
2. PR #4 (this frame)
3. The four branches below, in any order

Stacked pull requests must be merged with a **merge commit**, not a squash. A squash rewrites the commits the next branch is based on, so the later pull request no longer shares history with `main`.

If a stacked pull request was squashed:

1. Do not rebase or force-push the later branch.
2. Merge the new `main` into that later branch.
3. Resolve conflicts on that branch, push, and then merge it with a merge commit.

## The four branches

| Branch | Order on that branch | Areas |
|---|---|---|
| admin | 1 then 2 | (a) devbox control, then (d) admin desktop frontend |
| servers | 1 then 2 then 3 | (b) servers and observability, then (f) installer, then (g) cluster |
| connections | 1 then 2 | (c) gateway first, then the cloud app |
| dev-box | 1 | (e) dev-box desktop frontend |

Each of those branches writes only its own commits, in the order above. Do not open a second pull request for a later area on the same branch.

## Ownership

| Area | Owns | Migrations |
|---|---|---|
| (a) devbox control | `apps/api/src/routes/devbox.ts`, `apps/api/src/devbox.test.ts`, `packages/contracts/src/devbox.ts`, `packages/api-client/src/devbox.ts`, `docs/areas/devbox-control/` | 010-019 |
| (b) servers and observability | `apps/api/src/routes/servers.ts`, `apps/api/src/servers.test.ts`, `packages/contracts/src/servers.ts`, `packages/api-client/src/servers.ts`, `crates/node-agent/`, `docs/areas/servers/` | 020-029 |
| (c) connections | `apps/mcp-gateway/`, `apps/cloud/`, `apps/api/src/routes/connections.ts`, `apps/api/src/connections.test.ts`, `packages/contracts/src/connections.ts`, `packages/api-client/src/connections.ts`, `docs/areas/connections/` | 030-039 |
| (d) admin desktop frontend | `apps/admin-desktop/`, `docs/areas/admin-desktop/` | none |
| (e) dev-box desktop frontend | `apps/dev-box/`, `docs/areas/dev-box/` | none |
| (f) installer | `crates/installer/`, `docs/areas/installer/` | none |
| (g) cluster | `deploy/cluster/`, `docs/areas/cluster/` | none |

Migrations 004-009 stay reserved for PR #2. Foundation migrations 001-003 stay unchanged.

## Shared files

These files are already complete for the four branches. Do not edit them unless the change cannot live in an owned file:

- `AGENTS.md`, `CLAUDE.md`, `.agents/skills/`, `.claude/skills/`
- `apps/api/src/app.ts` (area routes are already registered)
- `packages/contracts/src/index.ts`, `packages/api-client/src/index.ts`
- `packages/dashboard-core/`, `packages/ui/`, `crates/desktop-session/`
- `packages/db/src/migrate.ts`, `packages/db/migrations/README.md`
- `pnpm-workspace.yaml`, `Cargo.toml`, `.github/workflows/`
- `docs/parallel-work.md`, `docs/architecture.md`, `docs/roadmap.md`, `docs/decisions.md`

How to change a shared file if you must:

1. Keep the edit to the smallest possible seam.
2. Record the reason in your area `decisions.md`.
3. Do not rename or reorder another area's files.

`pnpm-lock.yaml` and `Cargo.lock` change only when a dependency is added. The skeletons already declare the dependencies those areas are expected to need. Prefer using those packages before adding a new one.

## What each branch may assume

- Sign-in, 2FA, permissions, and `/v1/me` already work.
- Both desktop shells already sign in through `crates/desktop-session` and `@devspace/dashboard-core`.
- Area route files, contract files, and client files already exist and are wired.
- The migration runner accepts gaps and a lower number that lands after a higher number.
- CI runs every workspace `test` script and `cargo test --workspace`.

Frontends on the admin branch start after that branch's own area (a) commits. The installer and cluster start after that branch's own area (b) commits. The cloud app starts after the gateway commits on the connections branch.

## Forks

T3 Code and OpenBot are not part of these four branches. They stay in `abdelrahmangasser555/t3code` and `abdelrahmangasser555/openbot`. In both forks, `main` is an exact mirror of the original project and only fast-forwards to it. DevSpace changes live on `devspace`, and pull requests in the forks target `devspace`. Update a fork with `.agents/skills/sync-upstream-fork/SKILL.md`. Never rebase or force-push `devspace`. The forks are public, so no secrets or private DevSpace details go into them.
