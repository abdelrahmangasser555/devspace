# Intensive work — final checklist

Recorded 1 January 2027 (Africa/Cairo) on `intensive-work-18-final`, based on `origin/intensive-work` at `6d57bd6`.

That base already contains Devsist real OpenBot (`ef5cbe2`), admin users, proxy and BYOK (`0a50ee1`), the marketplace UI and G3 Code wiring (`9675e10`), and K3s with the real launcher images, WebSocket and reconcile (`8972a8a`, `6d57bd6`).

Final fixes on this branch:

- The compiled API can load the studio packages it leaves external (`exceljs`, `pdf-lib`, `pptxgenjs`, `@marp-team/marp-core`, `sharp`, `@napi-rs/canvas`) and copies `fixture-app.mjs` into `dist`.
- The Dev Box Vite config imports the splash helpers by relative TypeScript path, so the config bundle no longer fails on `@devspace/contracts`.
- The skills and MCP marketplace catalogues are found when the API runs from the bundle.
- G3 Code is given only one token source. It later writes its MCP token into `DEVSPACE_TOKEN`; if `DEVSPACE_TOKEN_FILE` is still set, the next config read fails and `POST /open` returns 500. Local and K3s launches now pass the ticket as `DEVSPACE_TOKEN` for G3 Code only. Devsist still uses the token file.

All database work used the local Postgres databases `devspace_phase18` and `devspace_phase18_test`. `pnpm seed` was not run, and Neon was not touched.

## Definition of done

| Item | Status | Evidence |
|---|---|---|
| The app working | Met locally | API `/health` 200. Dev Box and Admin served on the isolated ports used for the gates. `pnpm test:ux`, `test:ui-a11y` and `perf:check` signed in and used the desktop. |
| Proxies ready so the owner can add subscriptions | Met, with mock upstreams only | Phase 16 (`0a50ee1`). `pnpm test:admin-phase16` passed in both green runs: “Phase 16 E2E PASS! Mock upstream hits: 2.” Media: `/workspace/devspace-intensive-media/phase18/admin/03-admin-subscriptions-dark.png`, `03-admin-subscriptions-light.png`. No real provider subscription was exercised, because none is configured here. |
| The admin dashboard adding real users | Met | Phase 16 admin users CRUD, and a created user signing into Dev Box, covered by `test:admin-phase16`. Media: `/workspace/devspace-intensive-media/phase18/admin/01-admin-users-dark.png`, `02-admin-user-inspector-dark.png`, `walkthrough.webm`. |
| A DB the owner can connect to | Met for local Postgres; Neon not rechecked in this step | Admin System page reads live DB status (`GET /v1/admin/system/db`). Connection notes: `docs/deploy/database.md`. Media: `/workspace/devspace-intensive-media/phase18/admin/04-admin-system-dark.png`. Phase 16 recorded a non-destructive Neon smoke test earlier; this final step stayed on local Postgres. |
| K3s ready with a one-command deploy, plus `pnpm dev:all` for dev | Met in the earlier K3s phases; not re-run on a live cluster here | `sudo bash deploy/k3s/install-k3s.sh`, then `cp .env.k3s.example .env.k3s`, then `pnpm deploy:k3s up`. See `docs/intensive-work/phase14-k3s.md` and `phase14b-k3s-real.md`. Static K3s checks are inside `pnpm test` (`deploy/k3s`: 8 tests, and `deploy/cluster`: 9 tests). K3s, kubectl and Docker are not installed on this host, so the cluster was not started again. |
| Devsist opening OpenBot, with OpenBot working | Met for launch, window and Brain deep link | Real launcher test: Devsist cold 2018 ms / warm 543 ms, then 1961 ms / 551 ms; `open=brain-today`. Media: `/workspace/devspace-intensive-media/phase18/launcher-real/devsist-brain-chat.png`, `devsist-briefing.png`. |
| OpenBot talking to G3 Code | Met with a stubbed model; no live model turn | Phase 13 (`ef5cbe2`): an OpenBot chat called G3 Code over MCP with `create_thread` and `list_threads`, using a stubbed model. Media: `/workspace/devspace-intensive-media/phase13/devsist-real/devsist-g3-code-tool-call.png`. Real G3 Code opened `/workspaces`. Fixture launcher also checks the Explorer deep link `/workspaces` and the Brain deep link. Earlier cluster evidence in `phase14b-k3s-real.md` includes `devsist-chat-g3-threads.png`. A live model conversation was not run, because no model credentials are configured. |
| The common skills and MCP marketplace with custom MCPs | Met | `test:skills-ui` and `test:marketplace-ui`. Marketplace: 37 catalogue cards, custom MCP SSRF check, admin catalogue 37 rows, org publish. Media: `/workspace/devspace-intensive-media/phase18/marketplace/01-connectors-dark.png`, `04-custom-mcp-ssrf-dark.png`, `06-skills-tab-dark.png`, `09-admin-marketplace-dark.png`. |
| Canva and common integrations in both apps | Partly met | Marketplace command palette found Canva (`cmdkFoundCanva`). G3 Code received the gateway URL and called stub tools. Canva and the other OAuth connectors still need `MCP_OAUTH_<SLUG>_CLIENT_ID`. Google Drive, Docs, Sheets, Calendar and Gmail remain `unverified` in the catalogue (`phase15-marketplace.md`). |
| Multiple accounts of the same MCP | Met | Marketplace test: production and personal stub accounts, `prodWho=auth=Bearer key-prod-111`, `persWho=auth=Bearer key-personal-222`. Media: `/workspace/devspace-intensive-media/phase18/marketplace/03-multi-account-tested-dark.png`, `05-my-connections-dark.png`. |
| Everything tested | Met for the gates below, with the gaps listed after the table | Two consecutive full green runs. |

## Two consecutive green gate runs

Both runs used the same tree, after the fixes above.

| Gate | Run 1 | Run 2 |
|---|---|---|
| `pnpm lint` | Pass. Version check 0.1.0 (43 synchronized values) | Pass. Same version check |
| `pnpm typecheck` (TypeScript, Go `ai-proxy`, `cargo fmt`, `cargo clippy`) | Pass | Pass |
| `pnpm test` | 336 Node tests passed, 0 failed, 0 skipped; 80 Rust tests passed, 0 failed | Same: 336 Node passed, 80 Rust passed |
| `pnpm test:ui-a11y` | Pass. 0 axe violations, 0 small text, 0 horizontal overflow, all 3 themes | Pass. Same |
| `pnpm test:ux` | Pass | Pass |
| `pnpm test:skills-ui` | Pass. Open 445 ms | Pass. Open 440 ms |
| `pnpm test:brain-ui` | Pass | Pass |
| `pnpm test:studio-ui` | Pass | Pass |
| `pnpm test:marketplace-ui` | Pass. Open 471 ms, 37 cards | Pass. Open 440 ms, 37 cards |
| `pnpm test:admin-phase16` | Pass. Mock upstream hits: 2 | Pass. Mock upstream hits: 2 |
| `pnpm test:launcher-ui` fixture | Pass. Cold external open 489 ms | Pass. Cold external open 461 ms |
| `pnpm test:launcher-ui` real | Pass. G3 Code cold 3434 ms, warm 424 ms, RSS 421 MB, `open=/workspaces`. Devsist cold 2018 ms, warm 543 ms, RSS 66 MB, `open=brain-today` | Pass. G3 Code cold 3530 ms, warm 437 ms, RSS 416 MB. Devsist cold 1961 ms, warm 551 ms, RSS 66 MB |
| `pnpm perf:check` | Pass. Dev Box main 142476 B gzip (budget 185000), total JS 440435 B (budget 450000). Admin main 142023 B (budget 205000), total JS 535317 B (budget 615000). Sign-in 395 ms, Settings median 98 ms, FPS 60.4 on gaming, sketchbook and studio | Pass. Same bundles. Sign-in 389 ms, Settings median 97.5 ms, FPS 60.4 on all 3 themes |
| Dependency audit (`pnpm audit --prod`) | Exit 1. 29 advisories: 3 low, 14 moderate, 12 high. No audit script is defined in the repo, and CI does not run one. The high findings are transitive (`lodash-es` via mermaid, `sharp`/libvips, `extract-zip`, `image-size`, `markdown-it`). `sharp` was already a studio-kit dependency at 0.33.5; this branch also lists it on the API so the compiled server can load it. Not treated as a new regression, and not fixed here. |
| Secret scan | The repo has no secret-scan script. A search of tracked files for private-key headers, AWS access key ids and GitHub tokens found none. `.env` is not tracked. |
| DB query and server performance | The skills, brain, studio and launcher performance tests are part of `pnpm test` and passed in both runs. A separate run of those files passed: launcher flood left the other user at p95 2.62 ms, `waitingCount=0`, `totalCount=10`; studio flood left the other user at p95 3.38 ms, `waitingCount=0`. Gateway overhead p95 was 6.27 ms (budget under 30 ms). API `GET /health` p95 was 2.18 ms. |

Earlier attempts are not counted as the two green runs. One skills UI run failed the 800 ms open budget at 853 ms and passed on retry at 430 ms. One `perf:check` failed because the Playwright page closed mid-run, and a later retry passed. One marketplace run failed with gateway 401 while the API was in fixture mode and had no real G3 Code directory, so it read a stale revoked token; with the real launcher the same test passed.

## Honest gaps

- No live model turn was run. There are no provider credentials on this machine, so chat with a real model is unproven.
- The Google connectors (Drive, Docs, Sheets, Calendar, Gmail) are unverified in the catalogue.
- OAuth client IDs are still needed: `MCP_OAUTH_<SLUG>_CLIENT_ID`, redirect `{BETTER_AUTH_URL}/v1/marketplace/oauth/callback`.
- In-cluster, Devsist takes about 1.7 s to open and uses 12 MiB of server memory per user (`phase14b-k3s-real.md`).
- The G3 Code image is 1.39 GiB (`1394392326` B), with a cold start of 5342 ms and a warm start of 5313 ms in-cluster (`phase14b-k3s-real.md`).
- `pnpm audit --prod` reports 29 known advisories, including 12 high, in dependencies. There is no repo audit gate.
- K3s was not started again in this final step.

## CI follow-ups after the green runs

The two green runs above were recorded on the tree committed as `330be01`. Later commits only change CI and the harness release metadata, except the Marp launch fix:

- `b987da3`: bundle the Marp deck-resource engine as JavaScript so Marp CLI can load it outside tsx.
- `1bfabea`: set `CHROME_NO_SANDBOX` so Marp can launch Chrome on GitHub Ubuntu runners.
- `deb0bb9`: bump test-echo to 0.1.1 and set admin-control `previousVersion` to 0.1.1, which the structural harness check requires against `main`.
- `9950c23`: start each harness on its registry port. CI sets `MCP_HARNESS_PORT=3100`, which previously made every harness bind 3100 and broke end-to-end MCP initialize.
- `8064323`: create `/tmp/ci-skills-ws` and export `DEVSPACE_WORKSPACE_ROOT` before the desktop performance API starts.
- `565be8f`: stop the API left on port 3001 by the end-to-end step, so the desktop performance step starts a fresh API with that workspace root. Without this, the skills UI disk check looked under `/tmp/ci-skills-ws` while the old API wrote skills under the default temp root.

`pnpm test` on the later head still passed: 336 Node tests and 80 Rust tests, 0 failures. The pull request CI result is reported separately and is not a substitute for the two local green runs.
- Launcher UI CI fix: the launcher test used its local defaults (Dev Box on 1451 and API on 3205). CI now runs the same test against its existing Dev Box preview on 1421 and API on 3001, waits for both, and enables the launcher fixture for that job's desktop test API. A separate preview on 1451 also served the page locally, but sign-in timed out there; the API's default allowed origins include 1421, not 1451.
  - Reproduced the original `ERR_CONNECTION_REFUSED` in a fresh worktree of `e39a154`.
  - With the fix and an isolated local Postgres database, the full launcher fixture test, accessibility test and UX test passed. Launcher cold open was 227 ms and warm reopen was 117 ms. The skills, brain and studio UI tests also passed with the fixture enabled.

## Owner setup

1. Merge the fork pull requests first: [t3code #2](https://github.com/abdelrahmangasser555/t3code/pull/2) and [openbot #4](https://github.com/abdelrahmangasser555/openbot/pull/4).
2. Create the GitHub secrets `DEVSPACE_RELEASE_PRIVATE_KEY`, `DEVSPACE_RELEASE_PUBLIC_KEY` and `TAURI_SIGNING_PRIVATE_KEY`, plus the optional `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
3. Set `DEVSPACE_PROXY_KEK` and `BETTER_AUTH_SECRET`.
4. Set `MCP_OAUTH_<SLUG>_CLIENT_ID` for each vendor, with the redirect `{BETTER_AUTH_URL}/v1/marketplace/oauth/callback`.
5. Add real subscriptions in Admin → Subscriptions.

## How to run

Development:

```bash
pnpm dev:all
```

K3s:

```bash
sudo bash deploy/k3s/install-k3s.sh
cp .env.k3s.example .env.k3s
pnpm deploy:k3s up
```
