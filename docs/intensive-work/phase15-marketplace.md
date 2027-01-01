# Intensive Work — Phase 15: Shared MCP and skills marketplace backend

Branch: `intensive-work-15-marketplace` (off `intensive-work`)
Language: en-GB
Date opened: 2027-01-01

No marketplace UI. No visual design. No changes to the `t3code` or `openbot` forks. One shared MCP catalogue and multi-account connection store per user, plus a unified skills marketplace, so G3 Code and Devsist can consume the same gateway and the same installed skills. The box worker implements the fork side against `docs/integrations/app-contract.md`.

## Goal

A user installs an MCP once (or several times, with different accounts and labels) and both per-user apps see it through the DevSpace MCP gateway. Skills already have a catalogue; this phase unifies org-wide publish with those installs and exposes a per-app MCP config the forks can load unchanged. Custom MCP URLs and pinned stdio packages are first-class. Credentials are envelope-encrypted. OAuth is PKCE.

---

## Pass criteria (defined before code)

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| C1 | Catalogue has 30+ entries, each with a verification source or `status: "unverified"` | `packages/mcp-marketplace` unit test loads `catalogue/registry.json`, asserts `entries.length >= 30`, and that every entry has `verification.docsUrl` **or** `status === "unverified"` | No invented endpoints marked verified |
| C2 | Two connections of the same catalogue server with different credentials both work, with distinct tool namespaces | API + gateway test: fake OAuth / API-key stub MCP; create `aws_prod` and `aws_personal`; `tools/list` contains `{ns}__{tool}` for both; each `tools/call` sends that connection’s credential only | Namespaces never collide; wrong credential is never forwarded |
| C3 | OAuth PKCE end-to-end, including refresh | API test against a mock authorisation server: start → callback with `code_verifier` S256 → encrypted tokens stored → refresh grant rotates the access token | Access token never appears in JSON responses or logs; refresh succeeds |
| C4 | Generated mcp-config for both app formats is valid, and the official TypeScript MCP SDK can list and call tools through the gateway using it | `GET /v1/apps/g3-code/mcp-config` and `GET /v1/apps/openbot/mcp-config`; schema asserts Claude/Codex vs OpenBot shapes; SDK `Client` lists and calls a local stub | Config URLs point at the gateway; token is per-app scoped |
| C5 | SSRF and cross-user isolation | API tests: custom URL to loopback/RFC1918 is rejected unless an admin allow-list is on; user B cannot read, test, or call user A’s connection | HTTP 400 on SSRF; HTTP 404 on cross-user; gateway does not list the other user’s tools |
| C6 | Gateway latency overhead p95 &lt; 30 ms for a tool call to a local stub | Gateway test: 40 warm `tools/call` round-trips to an in-process stub; record p95 of gateway overhead (call time minus stub time) | **p95 &lt; 30 ms** |
| C7 | Stdio servers run confined | Unit test: command allow-list rejects `/bin/sh -c`; spawned stub sees only the caller’s workspace cwd and no other user’s secret env | No host FS outside the workspace; secrets of other users absent from `process.env` of the child |
| C8 | Skills marketplace: shared catalogue + per-user installs + admin org-wide publish | API tests: install/uninstall still work; admin org-publish appears in the company’s installed set and is written to the skills dir | Org skill is not visible to a user in another company |
| C9 | Idempotency keys on mutating marketplace routes | Repeat POST with the same `Idempotency-Key` returns the original result without a second row | Unique `(user_id, key)` |
| C10 | CI gates still pass | `pnpm lint`, `pnpm typecheck`, `pnpm test` (workspace tests including this phase) | Additive migrations `100`/`101` only; never edit applied files |
| C11 | Secrets never logged; connection changes are audited | Create/update/delete/oauth/enable write `mcp_connection_audit` rows whose `detail` JSON has no token/secret fields; API responses never include ciphertext or plaintext secrets | Audit row present; grep of response bodies for the fixture secret is empty |

Criteria C1–C11 must all be green before this phase is considered done. Measured results are appended in [Measured results](#measured-results) after the implementation rounds.

---

## Architecture decisions

### Catalogue

- Git source of truth: `packages/mcp-marketplace/catalogue/registry.json` (`version` integer, `entries[]`).
- Postgres table `mcp_catalogue_entries` holds the same curated rows plus admin-added entries (`origin = admin`). Seed on API start, same pattern as curated skills.
- A custom MCP is a connection with `catalogue_id` null and a user-supplied URL or stdio command.

### Multi-account connections

- New table `mcp_marketplace_connections`. Existing `/v1/connections` rows keep working and still appear on the gateway as `conn:{id}:{tool}`.
- Marketplace connections use `{slug}__{tool}` (for example `aws_prod__list_buckets`). Slug is unique per user among active rows.
- `enabled_apps` JSON `{ "g3-code": true, "openbot": true }` gates which per-app token sees the connection.
- Envelope encryption: DEK generated per secret blob, wrapped with the KEK from `CONNECTIONS_ENCRYPTION_KEY`. Legacy AES-GCM blobs from phase-c still decrypt.

### Gateway

- `POST /mcp` remains the aggregated streamable-HTTP endpoint.
- `POST /mcp/conn/:id` is the optional per-connection endpoint (tools unprefixed).
- Per-app scoped DevSpace tokens carry `app_id`. The gateway session filters connections and exposes the peer app as `bridge:{g3-code\|openbot}:*`.
- Stdio backends are spawned by the gateway in a confined worker (`packages/mcp-marketplace` allow-listed command, workspace cwd, env allow-list, timeout, memory/cpu best-effort `prlimit`).

### Skills

- Existing catalogue/install/upload/approve APIs stay. Additive: `visibility = org`, `POST /v1/admin/skills/:id/org-publish`, and org skills auto-appear in that company’s installed set / skills dir.

### App contract

Documented in `docs/integrations/app-contract.md`. Forks are not changed on this branch.

---

## Measured results

Recorded 2027-01-01 on branch `intensive-work-15-marketplace`. Catalogue: **35** entries (30 verified, 5 unverified Google Workspace stubs). Gateway C6 p95 **2.73 ms** isolated and **12.54 ms** under full `pnpm -r test` load (n=40 both times) after a 2 s per-gateway session cache and overlapping body read.

| # | Result | Evidence |
|---|---|---|
| C1 | **pass** | `packages/mcp-marketplace` `catalogue has 30+ entries…` — 35 rows; every verified row has `verification.docsUrl`; Google Drive/Docs/Sheets/Calendar/Gmail are `status: "unverified"`. API `C1 catalogue lists 30+ seeded entries`. |
| C2 | **pass** | API `C2 two connections of the same server keep distinct namespaces and credentials` (slugs `aws_prod` / `aws_personal`, idempotent POST, cross-user 404). Gateway `two slug connections expose distinct tool namespaces and credentials` — `tools/list` is `aws_personal__list_buckets` and `aws_prod__list_buckets`; each `tools/call` forwards only that connection’s `Authorization`. |
| C3 | **pass** | API `C3 OAuth PKCE start, callback, and refresh` against an in-process mock authorisation server (S256 `code_challenge`, encrypted tokens, refresh grant rotates the access token; secret absent from JSON). |
| C4 | **pass** | API `C4 mcp-config for both app formats includes a per-app token` — Claude/Codex vs OpenBot shapes, distinct `dsp_` tokens, gateway session `appId`. Gateway `official TypeScript SDK lists and calls tools through the gateway` (`@modelcontextprotocol/sdk` `Client.listTools` / `callTool` on `sdk_stub__ping`). |
| C5 | **pass** | API `C5 SSRF rejects private URLs when the allow-list is off` (HTTP 400). C2 outsider GET/test is 404. Gateway user B `tools/list` omits user A’s slug tools. |
| C6 | **pass** | Gateway `gateway overhead p95 for a local stub tool call is under 30ms` — **p95 = 2.73 ms** isolated, **12.54 ms** during `pnpm -r test` (n=40, 15 warm-up calls). Session lookups are cached 2 s per gateway instance so a tool call is one hop to the stub after warm-up. |
| C7 | **pass** | `packages/mcp-marketplace` `stdio planner rejects non-allowlisted commands` (`/bin/sh -c`) and `stdio worker uses the workspace cwd and does not inherit other users' secrets`. |
| C8 | **pass** | API `C8 admin org-publish installs a skill for the company` — org skill written to the company’s skills dir; a user in another company does not see it. |
| C9 | **pass** | C2 repeats `POST /v1/marketplace/connections` with the same `Idempotency-Key` and gets the original row; no second connection. |
| C10 | **pass** | `pnpm lint` (deps, agent-docs, version 0.1.0). `pnpm -r typecheck` + Go `ai-proxy` tests. `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `pnpm -r test`, `cargo test --workspace`. Migrations `100_mcp_marketplace.sql` and `101_skills_org.sql` only. |
| C11 | **pass** | API `C11 connection audit never stores secrets` — `mcp_connection_audit` rows on create/enable; fixture secret and ciphertext absent from responses and `detail`. |

Unverified catalogue ids: `google-drive`, `google-docs`, `google-sheets`, `google-calendar`, `gmail` (no official remote MCP URL confirmed at seed time).
