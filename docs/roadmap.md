# Roadmap

Milestones are in order. No dates. The owner still has to approve dashboard design (M0) before screens are built.

## Done now

- Backend slice: sign-in, Postgres, hashed tokens, Go AI proxy, mock CLIProxyAPI, test harness. Landed on the identity branch history as PR #1.
- Identity, roles, and region-scoped permissions, including the later security fixes on `cursor/identity-permissions-618d`.
- This frame: repo map, dependency checks, harness registry, dashboard shells, agent guide, skills, and this plan.

## Next

1. Owner reviews this frame pull request and PR #2 when ready. Do not merge them from this work.
2. Keep the dashboard shells signing in against the current API.
3. After M0 design approval, start M3 screens. M2 real AI accounts can proceed on the proxy without waiting for screens.

## Waiting on the owner

- Approve dashboard design (M0).
- Confirm merge of PR #2 and this frame pull request.
- Confirm the reading that the first version has no image builds and no pods for users' containers.
- Provide real AI accounts when M2 starts.
- Confirm GitHub OAuth app credentials when GitHub sign-in is tested for real.

## M0 — Design approval

Goal: owner-approved designs for the admin desktop app and the dev-box desktop app.

Folders: none in code. Designs live outside this repo until approved.

First tasks:
- Collect the admin shell flows the owner wants to see first.
- Collect the developer shell flows.
- Record approval in `docs/decisions.md`.

Depends on: nothing.

Parallel: M1 backend work.

Finished when: the owner has approved both designs in writing.

## M1 — Foundation and identity

Goal: one identity, hashed tokens, permission checks, local stack, harness example.

Folders: `apps/api`, `packages/db`, `packages/mcp-kit`, `harnesses/test-echo`, `apps/admin-desktop`, `apps/dev-box`.

First tasks:
- Land PR #2 and this frame after review.
- Keep the dashboard shells signing in against the current API.
- Move harness token checks behind the API if that decision is taken.

Depends on: nothing else.

Parallel: M0 design work.

Finished when: a fresh clone starts with `pnpm dev`, e2e passes, and both shells can sign in.

## M2 — Real AI accounts

Goal: replace the mock upstream with real pooled accounts the user never sees.

Folders: `apps/ai-proxy`, `deploy`.

First tasks:
- Point `CLIPROXY_URL` at a real CLIProxyAPI with one Claude account.
- Repeat for Codex.
- Record Cursor pass-through gaps from `docs/cursor-proxy-test.md`.

Depends on: M1.

Parallel: M3 after M0.

Finished when: a DevSpace token can stream a real Claude and Codex reply, usage moves, and no pooled credential appears in the pod or the client.

## M3 — Dashboards

Goal: admin and developer screens on the approved designs.

Folders: `apps/admin-desktop`, `apps/dev-box`, `packages/ui`, `packages/api-client`, `packages/dashboard-core`.

First tasks:
- Add the first approved admin screen with `.agents/skills/add-admin-screen/SKILL.md`.
- Add the first approved developer screen.
- Keep permission checks on the server.

Depends on: M0 and M1.

Parallel: M2, M4.

Finished when: the approved screens work against the API and a user without permission cannot use them.

## M4 — T3 Code fork

Goal: T3 Code works as today, plus one DevSpace machine that is always listed.

Folders: this repo only for contracts and env docs. The fork stays in its own repo. `main` mirrors upstream. DevSpace changes live on `devspace`.

First tasks:
- Create the fork and record the upstream version.
- Point the DevSpace machine at the AI proxy and generated MCP config.
- Keep bring-your-own subscriptions on the user's own devices.

Depends on: M1, M2 for real usage.

Parallel: M5.

Finished when: a test user can open T3 Code, see the DevSpace machine, and use a pooled provider as one account with percentages only.

## M5 — OpenBot fork

Goal: one default bot on the DevSpace machine.

Folders: this repo for MCP config and env docs. The fork stays in its own repo. `main` mirrors upstream. DevSpace changes live on `devspace`.

First tasks:
- Create the fork and record the upstream version.
- Load `tmp/mcp-config/openbot.json` or the later gateway address.
- Keep the user's own OpenBot machines unchanged.

Depends on: M1.

Parallel: M4.

Finished when: a test user opens OpenBot, sees one bot, and can call a registered harness tool.

## M6 — Connections

Goal: connect Google Drive or a public MCP once and use it in T3 Code and OpenBot.

Folders: `apps/mcp-gateway`, `apps/cloud`, `apps/api`, `packages/db`.

First tasks:
- Replace the gateway README with a token-authenticated gateway that lists registered harnesses.
- Store one connection per user on the server.
- Point both forks at the gateway address.

Depends on: M4 and M5.

Parallel: M7 planning.

Finished when: connecting Drive once shows the tools in both apps, and disconnecting once removes them.

## M7 — One Linux PC

Goal: one user's T3 Code pod and OpenBot pod on one Linux PC.

Folders: `deploy/cluster`, `apps/api`.

First tasks:
- Write the first k3s manifests for one PC.
- Start a T3 Code pod on demand with only a DevSpace token inside.
- Start an OpenBot pod on demand.

Depends on: M4, M5.

Parallel: M6 if the gateway is not required for the first pod.

Finished when: a test user can open each app on that PC, and the pod has no pooled credential.

## M8 — Cluster, installer, live servers, region moves

Goal: five PCs, installer, live health and logs, move a user between regions.

Folders: `crates/installer`, `apps/admin-desktop`, `deploy/cluster`.

First tasks:
- Turn `crates/installer` from a README into a crate with a command-line entry and tests that do not need a window.
- SSH to one PC from that crate.
- Show live device health in the admin app after design approval.

Depends on: M7, M3.

Parallel: M9.

Finished when: the owner can install the cluster from the laptop app, see health, and move a test user to another region.

## M9 — Phone sign-in and mobile app

Goal: sign in on a phone and use the DevSpace machine.

Folders: fork repos, `apps/api`.

First tasks:
- Confirm the T3 Code mobile path for the DevSpace brand.
- Add phone sign-in against the same identity.
- Keep one account across devices.

Depends on: M1, M4.

Parallel: M8.

Finished when: a test user signs in on a phone and reaches the DevSpace machine.

## M10 — First real harness

Goal: one real tool harness, released through the harness system.

Folders: `harnesses`, `packages/mcp-kit`.

First tasks:
- Pick the first real harness with the owner.
- Create it with `pnpm harness:create`.
- Release it with version, notes, MCP tools, and the connect test.

Depends on: M1, M5.

Parallel: M6.

Finished when: the harness is registered, connected, tested, and listed for rollback.

## M11 — Test users, analytics, load and restore

Goal: trial users, usage analytics, load test, restore test.

Folders: `apps/api`, `apps/admin-desktop`, `deploy`.

First tasks:
- Create test users with setup links.
- Record usage the analytics screen can read.
- Run a load test and a restore test.

Depends on: M8, M3.

Parallel: none required.

Finished when: test users can work, analytics show their usage, and a restore brings a box back.

## Out of the first version

No image build service. No separate pods for users' containers.
