# Intensive Work — Phase 17: Shared MCP and skills marketplace UI + G3 Code wiring

Branch: `intensive-work-17-marketplace-ui` (off `intensive-work` with `intensive-work-15-marketplace` merged)
Language: en-GB
Date opened: 2027-01-01

## Goal

Build the unified Dev Box **Marketplace** app (Connectors + Skills + My connections + Add custom MCP + multi-account management), wire Admin Desktop catalogue management and org-publish skills, and implement the G3 Code (`t3code` fork) side of `docs/integrations/app-contract.md` so G3 Code loads its per-app scoped token and gateway MCP config on `t3 devspace start`.

## Pass criteria (defined before code)

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| C1 | Unified Marketplace app in Dev Box with Connectors, Skills, and My connections | Playwright E2E: browse 35+ catalogue entries, filter by search and category chips, verify verified/unverified badges, vendor icons, and detail sheets (description, tools, auth type, docs link) | Lazy-loaded; 0 idle requests before opening; registered in Ctrl+K palette |
| C2 | Multi-account connections per connector + per-app toggles | Playwright E2E: connect two accounts of the same stub connector ("Stub Prod" and "Stub Personal") with different keys, view both under the connector and in My connections, test health, rename, toggle G3 Code / Devsist, and disconnect | Distinct namespaces (`stub_prod__*`, `stub_personal__*`); per-app toggles persist |
| C3 | Auth flows: API key, AWS keys/role, None, and OAuth PKCE popup callback | Playwright E2E: mock OAuth authorise server redirects to `/v1/marketplace/oauth/callback`, popup posts result back to Dev Box and updates connection status to connected | Access token never rendered in DOM or API JSON |
| C4 | Custom MCP (URL + allow-listed stdio) with clear SSRF error | Playwright E2E: adding a private/loopback URL displays the server's clear SSRF rejection error; valid custom URL / allow-listed stdio command succeeds | HTTP 400 error surfaced clearly in UI |
| C5 | Skills tab + Admin Desktop catalogue & org-publish | Playwright E2E / API test: Skills tab shows browse, install/uninstall, and org-published badge; Admin Desktop can upsert a catalogue entry and org-publish a skill | Works in both Dev Box and Admin Desktop |
| C6 | Design system & modes | Screenshots in dark and light themes + axe-core a11y + high contrast, reduced motion, large text | 0 serious/critical axe violations; `perf:check` passes |
| C7 | G3 Code fork wiring + real E2E proof | `t3 devspace start` fetches `GET /v1/apps/g3-code/mcp-config`, configures Claude (`.claude.json`) and Codex (`~/.codex/config.toml`) to point only at the gateway with per-app token, exports `DEVSPACE_TOKEN`; real E2E launches G3 Code and verifies both namespaced toolsets (`*_prod__*`, `*_personal__*`) via MCP client | All 41+ t3code DevSpace tests + fork hooks green |
| C8 | All repo gates green | `pnpm lint`, `pnpm typecheck`, `pnpm test`, UI suites (`skills`, `brain`, `studio`, `extra-harnesses`, `marketplace`), `test:ui-a11y`, `test:ux`, `perf:check` | 0 failures |

## Results (2027-01-01)

| # | Gate / Check | Result | Numbers |
|---|---|---|---|
| 1 | `pnpm lint` | PASS | 0 errors (TS, dep rules, agent docs, version sync) |
| 2 | `pnpm typecheck` | PASS | All TS packages + Go `ai-proxy` + Rust `fmt` & `clippy` |
| 3 | Backend unit & integration tests | PASS | `@devspace/mcp-marketplace`, `@devspace/mcp-gateway`, `@devspace/db`, `@devspace/api` (151/151 pass) |
| 4 | `t3code` fork DevSpace tests & hooks | PASS | 44/44 pass, `vp fmt` + `lint-staged` + Effect lint green (commit `ae73da99f9`) |
| 5 | `test:marketplace-ui` (real E2E + real G3 Code) | PASS | 0 idle requests, 417 ms open, 37 catalogue cards, multi-account `stub_prod__*` & `stub_personal__*` verified via live gateway with isolated keys, mock OAuth PKCE popup connected, SSRF blocked in UI, 0 axe violations, Ctrl+K search pass, Admin Desktop 37 rows + org-publish |
| 6 | `test:skills-ui` | PASS | 0 failures |
| 7 | `test:ux` | PASS | 0 failures |
| 8 | `test:ui-a11y` | PASS | 0 axe violations, 0 small text, 0 horizontal overflow across Gaming, Sketchbook, Studio |
| 9 | `perf:check` | PASS | Dev Box 135.0 kB main / 431.3 kB total (`marketplace-app` 9.04 kB lazy), Admin 139.3 kB / 528.5 kB, 60.4 FPS across all 3 themes |

Media: `/workspace/devspace-intensive-media/phase17/` (9 dark/light PNGs + `walkthrough.webm`).
