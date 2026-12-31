# Intensive Work — Phase 5c: External Windows & Real App Resolution

Branch: `intensive-work-05c-external-windows` (off `origin/intensive-work` @ `deb4919`)
Language: en-GB
Date opened: 2026-12-31

Owner decision: G3 Code (`g3-code`) and Devsist (`openbot`) must launch **outside** the Dev Box, each in its own native top-level window (like opening a separate application from a dock), never embedded in an iframe inside the Dev Box desktop. In dev/local mode, the launcher resolves the real sibling repositories (`../t3code`, `../openbot`) or configured binaries by default — the stand-in fixture is used **only** when `DEVSPACE_LAUNCHER_FIXTURE=1` (or automated tests). If an app is not installed, Dev Box shows a clear `"G3 Code isn't installed — set path"` / `"Devsist isn't installed — set path"` state instead of silently launching the fixture.

---

## Pass criteria (defined before code)

| # | Criterion | Measured result | Gate | Status |
|---|---|---|---|---|
| E1 | External window launch (Web & Tauri) | Clicking G3 Code / Devsist dock icon, Explorer "Open in G3 Code", or Brain "Open Devsist chat" opens a separate top-level external Playwright `Page` outside Dev Box; **0** embedded iframes in Dev Box; cold external open **295 ms** | Separate window, 0 iframes, < 3,000 ms | **PASS** |
| E2 | Single-instance focus | 8 rapid dock clicks kept **1** external window, **1** backend `sessionId`, and **1** `pid` (deduplicated `inFlightLaunches` + focus-only on open window) | 1 window, 1 session/pid | **PASS** |
| E3 | Zero-token-in-URL hand-off | Transient `POST /devspace/bootstrap` form → `303 See Other` to `/` + `HttpOnly; SameSite=Lax` cookie; external page verified `data-devspace-auth="verified"`, **0** tokens/tickets in URL, query, hash, or history; replay returns `401` | 0 URL tokens, single-use ≤ 60 s | **PASS** |
| E4 | Real app resolution & "not installed" UX | Resolves `DEVSPACE_*_BIN` → `DEVSPACE_*_DIR` (default `../t3code`, `../openbot`); fixture enabled **only** when `DEVSPACE_LAUNCHER_FIXTURE=1` (or `NODE_ENV=test`); missing app returns `503 not_installed` and UI displays `"G3 Code isn't installed — set path"` | No silent fixture fallback; clear UI state | **PASS** |
| E5 | Tauri native window & native binary support | `open_launcher_external_window`, `focus_launcher_external_window`, `close_launcher_external_window` in `apps/dev-box/src-tauri/src/launcher_window.rs`: per-app `WebviewWindow`, persisted bounds, focus keep-alive event, optional native binary fallback; **5/5** Rust unit tests, `cargo fmt`, `cargo clippy -D warnings` green | Rust tests + clippy clean | **PASS** |
| E6 | Window lifecycle & keep-alive semantics | Closing external window keeps backend `ready` (dock stays green); warm reopen **100 ms**; explicit **Stop** shuts down process (`stopped`) and closes external window; 60 s keep-alive while open | Close ≠ Stop; Stop → `stopped` | **PASS** |
| E7 | Dock, Running apps panel & compact status card | Dock keeps state dots & all 5 context-menu actions; Running apps panel shows `External window` state, RAM, uptime, PID, Focus/Open, Restart, Stop & logs drawer; compact status/recovery/logs card opens only for logs, crash, or not-installed | All controls & logs work | **PASS** |
| E8 | Crash recovery & zero idle requests | Crash → compact recovery card → **Retry** launches fresh external window; **0** `/v1/launcher/*` requests during 4 s pre-launch and post-stop idle windows | Crash → Retry works; 0 idle requests | **PASS** |
| E9 | Polish, themes, a11y, bundle & FPS | 2 visual polish rounds across Gaming, Sketchbook (Comfy), and Studio at 1440×900 & 1024×768 with screenshots + MP4 videos (`/workspace/devspace-intensive-media/phase5c/round1/`, `round2/`); **0** axe WCAG 2 A/AA violations; main bundle **125.28 kB** gzip (≤ 185 kB); `launcher-app` **2.56 kB** gzip; `running-apps-panel` **1.63 kB** gzip; **60.3 fps** across all 3 themes | 0 axe, ≤ 185 kB, ~60 fps | **PASS** |
| E10 | Full CI gate green | `pnpm lint`, `pnpm typecheck` (TS + Go + `cargo fmt` + `cargo clippy`), `pnpm test` (17/17 API launcher tests + all workspace tests), `test:launcher-ui`, `test:skills-ui`, `test:brain-ui`, `test:studio-ui`, `test:ui-a11y`, bundle budgets & FPS all pass | 100% green | **PASS** |
---

## Hand-off Design & Threat Model

### Chosen mechanism

1. **Web (browser preview / non-Tauri):**
   - **Named popup + transient POST bootstrap form + `303 See Other`:**
     1. Inside the user's click gesture, Dev Box opens (or reuses) a named external browser window (`devspace-launcher-g3-code` / `devspace-launcher-openbot`) via `window.open("", windowName, "popup=yes,width=1280,height=840")` and renders a lightweight branded starting splash inside `about:blank` (avoids popup blockers and blank flashes).
     2. Dev Box calls `POST /v1/launcher/apps/:appId/start` (single-instance deduplicated) and receives `{ app, handoff }` where `handoff.ticket` is a single-use `dsh_*` token (TTL 60 s, bound to `userId`, `appId`, `sessionId`, `origin`).
     3. Dev Box verifies `assertSafeEmbedUrl(handoff.origin)` and submits a transient `<form method="POST" action="<origin>/bootstrap" target="<windowName>">` containing a hidden `ticket` field (and optional `open` JSON), then immediately removes the `<form>` from the DOM.
     4. The target app's `POST /devspace/bootstrap` handler verifies `Origin` / `Referer` against the Dev Box allowlist, consumes the ticket via `POST <api>/internal/launcher/handoff/consume` (single-use atomic DB update), sets an `HttpOnly; SameSite=Lax; Path=/` session cookie on the app origin, and responds `303 See Other` to `/`.
     5. The external window lands on `http://127.0.0.1:<port>/` with **zero** tokens in the URL, query string, hash fragment, or `window.history`.
   - **Keep-alive (Web):** Dev Box tracks the popup `Window` handle; while `!win.closed` and the app is `ready`, a 60 s interval touches `POST /v1/launcher/apps/:appId/touch` (and pauses if the popup closes, relying on the 5-minute idle reaper without stopping on close). Zero polling occurs when stopped or idle before launch.

2. **Tauri (native desktop Dev Box):**
   - **Dedicated `WebviewWindow` + initialization-script hand-off (or native desktop binary):**
     1. If a local native desktop binary path is configured (`DEVSPACE_G3_CODE_DESKTOP_BIN` / `DEVSPACE_DEVSIST_DESKTOP_BIN` or local desktop preference validated as an existing file), Rust spawns it with `DEVSPACE_LAUNCHER_ORIGIN` and a `0600` temp `DEVSPACE_TOKEN_FILE` (never on the command line or in a URL).
     2. Otherwise, Tauri command `open_launcher_external_window` checks for an existing `WebviewWindow` labelled `launcher-g3-code` or `launcher-openbot`. If found, it unminimises, shows, and focuses it (single instance).
     3. If not found, Rust loads persisted window geometry (`width`, `height`, `x`, `y`) from the app config directory, opens a top-level `WebviewWindow` at `http://127.0.0.1:<port>/` with its own title and icon, and passes the one-time ticket via a scoped `initialization_script` that POSTs `Authorization: Bearer <ticket>` to `/devspace/bootstrap` / `/handoff` on the app's own origin and immediately discards the variable.
     4. Window `Moved`/`Resized` events persist bounds; `Focused(true)` emits `launcher-window-focused` so Dev Box calls `touchLauncherAppAction(appId)`; `Destroyed` emits `launcher-window-closed` without stopping the backend process.

### Threat model

| Threat | Mitigation |
|---|---|
| Token leakage in browser history, Referer, bookmarks, server access logs, or crash dumps | Ticket is **never** placed in URL path, query, or hash; `assertSafeEmbedUrl` rejects any URL containing `token`, `ticket`, `secret`, `auth`, `dsh_`, or `dsp_`; fixture & forks reject `?token=` / `?ticket=` with HTTP 400. |
| Token replay or eavesdropping | Tickets are cryptographically random (`dsh_` + 24 random bytes), stored only as SHA-256 hashes in `launcher_handoff_tokens`, expire in ≤ 60 s, are bound to `(userId, appId, sessionId, origin)`, and are atomically marked `consumed_at = now()` on first use. |
| Cross-site POST to `/devspace/bootstrap` | `POST /devspace/bootstrap` checks `Origin` (and falls back to `Referer`) against the configured Dev Box ancestor allowlist (`127.0.0.1:1421`, `localhost:1421`, `127.0.0.1:1451`, `DEVELOPER_ORIGIN`, `ADMIN_ORIGIN`). |
| Remote code execution via API-supplied binary path | The HTTP API **never** accepts executable paths from clients. Real app paths are resolved strictly from server-side environment variables (`DEVSPACE_G3_CODE_BIN`, `DEVSPACE_G3_CODE_DIR`, etc.) or fixed sibling repo locations (`../t3code`, `../openbot`). |
| Clickjacking / unwanted framing | Apps retain `frame-ancestors 'self' <devbox-origins>` and `Cache-Control: no-store`; external windows run top-level without iframe nesting. |
| Process / memory leaks | Single-instance locking per `(userId, appId)`, closing external window preserves warm process for instant reopen, explicit Stop sends `SIGTERM` → `SIGKILL` and cleans token temp dir, and idle reaper reaps unused runtimes after `LAUNCHER_IDLE_MS`. |

---

## Real App Resolution & Start Commands

Resolution order in local/dev mode (when `DEVSPACE_LAUNCHER_FIXTURE !== "1"`):

1. **Explicit binary:** `DEVSPACE_G3_CODE_BIN` / `DEVSPACE_DEVSIST_BIN` (if set and file exists).
2. **Repo directory:** `DEVSPACE_G3_CODE_DIR` (default `<devspace-repo>/../t3code`) / `DEVSPACE_DEVSIST_DIR` (default `<devspace-repo>/../openbot`), matching `/downloads/devspace/codebases/{devspace,t3code,openbot}`:
   - **G3 Code (`t3code`):**
     - Built: `apps/server/dist/index.mjs` or `apps/server/dist/index.js` → `node <entry>`
     - Dev: `package.json` present → `pnpm --dir <dir> dev:server` (or `pnpm --dir <dir> dev` if `dev:server` script is absent)
   - **Devsist (`openbot`):**
     - Built: `dist/devspace/serve.js` or `out/main/devspace-serve.js` → `node <entry>`
     - Dev: `scripts/devspace/serve.ts` present → `bun run <dir>/scripts/devspace/serve.ts` (falls back to `pnpm --dir <dir> exec tsx scripts/devspace/serve.ts` if `bun` is not on `PATH`)
3. **Not installed:** Returns `installed: false`, `installMode: "missing"`, and `POST /start` responds `503` with `code: "not_installed"` and message `"<App> isn't installed — set path"`. Never silently runs the fixture.
4. **Fixture mode:** Enabled **only** when `DEVSPACE_LAUNCHER_FIXTURE=1` (used in automated tests and explicit local mock runs).

---

## Fork Integration Notes (`t3code` & `openbot`)

Both forks (`abdelrahmangasser555/t3code` and `abdelrahmangasser555/openbot`, branch `devspace-launcher-integration`, openbot PR #4) remain 100% compatible with the existing `/health`, `/open`, `DEVSPACE_TOKEN_FILE`, and `POST /internal/launcher/handoff/consume` contract. To support **external-window bootstrap** cleanly in both Web and Tauri:

1. **Add `POST /devspace/bootstrap` on the app's local HTTP server:**
   - Accept `application/x-www-form-urlencoded` (from Web popup POST form) and `application/json` / `Authorization: Bearer <ticket>` (from Tauri initialization script).
   - Validate `Origin` (or `Referer` origin) against `frameAncestors()` (including Dev Box preview origins `http://127.0.0.1:1421`, `http://localhost:1421`, `http://127.0.0.1:1451`, `DEVELOPER_ORIGIN`, `ADMIN_ORIGIN`). Reject unknown origins with `403`.
   - Extract `ticket` from form body `ticket=...`, JSON `{ ticket }`, or `Authorization: Bearer ...` header. **Never** accept `ticket` or `token` in query string or hash (continue returning `400` if present).
   - Consume the ticket once via `POST <DEVSPACE_API_URL>/internal/launcher/handoff/consume` with `{ ticket }`.
   - Issue an app-origin session cookie: `Set-Cookie: devspace_app_session=<session>; HttpOnly; SameSite=Lax; Path=/`.
   - If an optional `open` JSON payload was included in the form body, apply it identically to `POST /open` (folder/file/project for G3 Code; chatId for Devsist).
   - For form POSTs, respond `303 See Other` with `Location: /` and `Cache-Control: no-store` so browser history only records `http://127.0.0.1:<port>/`. For `fetch`/JSON POSTs (Tauri), respond `200 OK` with `{ ok: true, sessionId }`.
2. **Keep existing `GET /health` and `POST /open` unchanged:**
   - `GET /health` returns `200 { ok: true, ready: true }` once the HTTP server is listening.
   - `POST /open` accepts `{ kind: "folder" | "file" | "project", path }` (G3 Code) or `{ kind: "chat", chatId }` (Devsist) so focusing an already-open external window from Explorer or Brain switches target without reloading.
3. **Top-level window ergonomics:**
   - Set a clear `<title>` (`"G3 Code — DevSpace"` / `"Devsist — DevSpace"`) and favicon so external browser/Tauri windows are immediately recognisable in the OS taskbar/switcher.
   - Listen for `visibilitychange` / `focus` only if the app wants to report activity locally; Dev Box handles keep-alive touches externally via Tauri window focus events and Web popup lifecycle tracking.
