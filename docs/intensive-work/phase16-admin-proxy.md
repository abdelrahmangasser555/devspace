# Phase 16 — Admin Users, Database Connection & Proxy Subscriptions

Branch: `intensive-work-16-admin-proxy`
Owner: Abdelrahman Gasser

## Pass Criteria (Defined Before Implementation)

### 1. Admin Users (Real End-to-End)
- **Full CRUD & lifecycle:** An authenticated admin can create a user (email, name, role preset, region, Dev Box toggle, optional initial password or invite/setup link), edit name/email/region/role/allowed providers, disable and re-enable, reset password (or issue a setup link), and delete with an explicit confirmation step.
- **Per-user controls:** Admin can set per-user provider quotas (`claude`, `codex`, `grok` — synced to both `provider_quotas` and `allowances` so `ai-proxy` enforces them), set allowed providers, inspect the user's workspace state, usage, launcher sessions, and run the Workspace Doctor (`POST /v1/admin/users/:id/workspace/doctor`).
- **Immediate Dev Box login:** A user created by an admin with an initial password signs straight into the Dev Box UI and launches an app, proven end to end in Playwright.
- **Security & scale:** Server-side validation on all inputs (email format, password min length 8, valid role/providers, non-negative quotas), RBAC enforcement (non-admins receive 401/403), audit log entries written for every mutating action, and server-side pagination (`page`, `pageSize`, `total`) plus search (`q`) on the users list.

### 2. Database Connection & Admin System Page
- **Neon dev DB:** Additive migrations (`090_*`, `091_*`, `092_proxy_subscriptions.sql`) apply cleanly to Neon `devspace-dev` without touching existing data (never `pnpm seed`).
- **Admin System page:** New `System` app in `admin-desktop` backed by `GET /v1/admin/system/db` showing live database status: connected boolean, Postgres server version, latest applied migration & migration count, connection pool stats (`total`, `idle`, `inUse`, `waiting`, `max`), and live query latency in ms.
- **Documentation:** `docs/deploy/database.md` documents connecting via `psql`, TablePlus, and the Neon Console (placeholders only, no secrets), migrating to self-hosted Postgres later, and backup/restore (`pg_dump` / `pg_restore`).
- **Verification:** All destructive/E2E tests run against an isolated local Postgres database. One final non-destructive smoke test creates and immediately deletes a clearly named test user (`phase16-smoke-*@devspace.invalid`) on Neon to prove live Neon read/write connectivity.

### 3. Proxy Subscriptions & Per-User DevSpace API Keys
- **Admin Subscriptions page:** New `Subscriptions` app in `admin-desktop` to add, edit, enable/disable, test, and remove pooled provider accounts for `claude` (Anthropic), `codex` (OpenAI/ChatGPT), and `grok` (xAI).
- **Account fields:** Label, provider, auth type (`api_key`, `oauth_token`, `subscription_token`), weight / capacity (`weight`, `maxConcurrency`), optional custom upstream URL (for testing / self-hosted gateways; defaults to official provider endpoint or `CLIPROXY_URL`), and `enabled` flag.
- **Encryption at rest:** Credentials are encrypted with AES-256-GCM using a Key Encryption Key from `DEVSPACE_PROXY_KEK` (falling back to `CONNECTIONS_ENCRYPTION_KEY` / dev secret in non-production, required in production). Plaintext credentials are never returned after saving; only `credentialLast4` is returned.
- **Proxy routing & resilience:** `apps/ai-proxy` loads enabled pooled accounts from Postgres, decrypts credentials using the same KEK, selects among healthy enabled accounts using least-loaded / weighted selection, respects 429 / `Retry-After` cooldowns per account, records per-account request/error/429/unit counters, and respects per-user `allowed_providers`. Official provider mechanisms only — no IP rotation, header spoofing, or limit evasion.
- **Test button:** `POST /v1/admin/proxy/subscriptions/:id/test` sends a minimal request through `ai-proxy` (or directly against the configured upstream with the decrypted credential) and records `lastTestedAt`, `lastTestOk`, `lastStatusCode`, and `lastError`.
- **Per-user DevSpace API keys (`dsp_…`):** Admins can issue and revoke `dsp_…` API keys for any user from the Users inspector (and Subscriptions/Keys panel); the plaintext `dsp_…` secret is shown once on creation and hashed with SHA-256 at rest.
- **Mock upstream testing:** Tested end to end with mock upstream HTTP servers (no real provider credentials exist on the box), covering multi-account routing, 429 cooldown failover, encrypted storage, test button, and per-user `dsp_…` key auth + quota enforcement.

### 4. Gates & Media
- All gates pass: `pnpm lint`, `pnpm typecheck`, `pnpm test`, existing UI suites, `pnpm test:ui-a11y`, `pnpm perf:check`, plus new Playwright E2E suite `scripts/admin-phase16-test.mjs` covering Admin Users (including created user signing into Dev Box), Subscriptions, and System pages.
- Screenshots of every admin page in dark and light themes plus a walkthrough video saved to `/workspace/devspace-intensive-media/phase16/`.
- One visual polish pass completed after inspecting screenshots.
- Merged `--no-ff` into `intensive-work` and pushed (never touching `main`, never opening a PR).

## Results

All pass criteria met on 2027-01-01 (UTC+2).

| Gate / Check | Result | Numbers / Details |
|---|---|---|
| `pnpm lint` | PASS | Exit 0 (all workspaces, deps, agent docs, versions) |
| `pnpm typecheck` | PASS | Exit 0 (TS workspace, Go `ai-proxy`, Cargo fmt & clippy) |
| `pnpm test` | PASS | Exit 0 (all CI areas, DB schema, API, Go proxy, MCP gateway, Rust) |
| `admin-phase16.test.ts` | PASS | 3/3 suites in 3.4 s (Admin Users CRUD, System DB & Subscriptions, Per-user BYOK + launcher env) |
| Go `subscriptions_test.go` | PASS | AES-256-GCM decrypt round-trip, `/internal/test-account`, 403 `allowed_providers`, 429 cooldown failover |
| `pnpm test:ui-a11y` | PASS | Exit 0 (0 WCAG AA violations across Admin & Dev Box) |
| `pnpm perf:check` | PASS | Sign-in 455 ms, Settings 101 ms, 60.4 FPS (Gaming/Sketchbook), 60.0 FPS (Studio); Dev Box 423.3 KB / Admin 531.4 KB JS gzip |
| `pnpm test:admin-phase16` | PASS | Real Admin create user → Dev Box login → BYOK save & test → Admin sees `own key` (no secret) → delete with confirm |
| Neon `devspace-dev` live smoke | PASS | PostgreSQL 17.12 (`eu-central-1`), 30/30 additive migrations (`093_user_subscriptions.sql`), cold ping 700.3 ms, smoke user created & deleted |
| Media | PASS | 18 dark/light PNGs + `walkthrough.webm` in `/workspace/devspace-intensive-media/phase16/` |

### New & Updated API Endpoints
- `GET /v1/admin/system/db` — live DB health, version, migrations, pool stats, latency
- `GET / POST /v1/admin/proxy/subscriptions`, `PATCH / DELETE /v1/admin/proxy/subscriptions/:id`, `POST /v1/admin/proxy/subscriptions/:id/test`
- `GET / POST /v1/admin/users/:id/tokens`, `POST /v1/admin/users/:id/tokens/:tokenId/revoke`
- `POST /v1/admin/users/:id/reset-password`, `DELETE /v1/admin/users/:id` (requires confirm)
- Enhanced `GET /v1/admin/users` & `GET /v1/admin/rbac/users` (server-side `q`, `page`, `pageSize`, `total`, `totalPages`, `allowedProviders`)
- Enhanced `POST /v1/admin/users` (optional initial password or setup link, `allowedProviders`, auto-provisioned default allowances) & `GET /v1/admin/users/:id` (`workspace`, `launcherSessions`, `providerModes`)
- `GET /v1/user/subscriptions`, `PUT / DELETE /v1/user/subscriptions/:provider`, `POST /v1/user/subscriptions/:provider/test` (per-user BYOK)
- `POST /internal/test-account` on `apps/ai-proxy` (authenticated with `X-Internal-Secret`)

