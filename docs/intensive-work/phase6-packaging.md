# Intensive Work — Phase 6: Production-grade release and packaging

Branch: `intensive-work-06-packaging` (off `intensive-work` @ `deb4919`)
Language: en-GB
Date opened: 2026-12-31

Signed, versioned platform release manifests; Windows and Linux Tauri bundles for OS Dev Box and Admin Desktop; container images for the laptop and later the Roushdy cluster; GitHub Actions on tag. G3 Code and Devsist launch **outside** the Dev Box as their own native windows. No changes to the `t3code` or `openbot` forks. Avoid restyling `apps/dev-box/src` UI files (another worker owns UX); only the launch wiring that opens a native window.

---

## Pass criteria (defined before code)

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| C1 | Manifest generation | `pnpm release:manifest --channel stable` writes a versioned JSON whose `platformVersion` matches `package.json` / `PLATFORM_VERSION`, includes Dev Box, Admin, API/gateway/harness/studio-worker images, and G3 Code + Devsist pins from `docs/releases/compatibility.json` | File exists; `version:check` still green |
| C2 | Signature + tamper detection | Generate an ephemeral Ed25519 keypair, sign, verify. Flip one byte of the body, verify must fail. Empty / missing signature must fail | **Refuse** unsigned and tampered. Recorded in tests |
| C3 | API clients can read the manifest | `GET /v1/releases/latest?channel=stable` returns `{ manifest, signature, algorithm }`. Tauri updater shape at `GET /v1/releases/tauri/:target/:arch/:current_version`. Admin publish is `POST /v1/admin/platform-releases` (`releases.manage`, all regions) | 200 signed; **401** without session on admin; **403** without permission; **404** when none published |
| C4 | Version sync | Manifest `platformVersion`, image tags, and Tauri `version` equal the platform version. Fork versions come from the compatibility matrix | `pnpm version:check` |
| C5 | Updater refuses unsigned / tampered | Rust unit tests: empty signature, flipped body, wrong public key → `Err`. Valid Ed25519 → `Ok` | cargo test green |
| C6 | Tauri packaging | Dev Box and Admin: NSIS/MSI (Windows job), AppImage/deb (Linux). Deep link `devspace://`. Single-instance. CSP hardened. Capabilities named and minimal. Multi-window labels `g3-code` and `openbot` | `cargo check` + clippy clean. `tauri build` on Linux when WebKit is present. Windows job defined |
| C7 | G3 Code / Devsist launch outside | Native Tauri opens a **separate OS window**, not an overlay on the Dev Box desktop. Browser preview keeps the overlay so Playwright launcher-ui tests stay valid | Dock `kind: "external"`; `externalOpensOutside` in Tauri |
| C8 | Tag workflow | `.github/workflows/release.yml` on `v*` tags: matrix `windows-latest` / `ubuntu-latest`, pnpm + Rust cache, SBOM (CycloneDX), licence report that flags unknown licences (`buffers@0.1.1` and any `UNKNOWN`) | Workflow file present; licence script exit 1 on unknown |
| C9 | Container images | Multi-stage, non-root Dockerfiles for `api`, `ai-proxy`, `mcp-gateway`, `cloud`, generic `harness`, `studio-worker`. Compose for single-laptop mode. Tags referenced by the manifest and `deploy/cluster` | Images build when Docker is available. Size numbers recorded below |
| C10 | Idle RSS | Sample packaged Dev Box RSS after launch if a display / binary exists | Recorded or marked **not measured** with reason |
| C11 | Docs | This file (criteria first, results after) plus `docs/install/windows.md` and `docs/install/linux.md` | Install from a laptop now, Roushdy cluster later |
| C12 | Existing gates | `pnpm lint`, `typecheck`, `test`, `test:skills-ui`, `test:brain-ui`, `test:studio-ui`, `test:launcher-ui`, `test:ui-a11y`, `perf:check` | Same commands CI already runs |

Criteria C1–C12 must all be green before this phase is considered done. Measured results are appended in [Measured results](#measured-results) after the implementation rounds.

---

## Architecture decisions

### What this phase builds (and what it does not)

**Builds:** `@devspace/release` (canonical JSON, Ed25519 sign/verify, Tauri updater payload), generate/verify/licence scripts, public + admin HTTP for the signed manifest, Tauri updater / deep-link / single-instance / native external windows, tag-triggered packaging workflow, Dockerfiles + laptop compose, install guides.

**Does not build:** a new styled Releases UI, macOS notarisation, production signing keys (secrets live in CI), fork packaging, or a merge to `main`.

**Does not modify forks.** G3 Code and Devsist remain their own native apps; Dev Box only opens a managed window or the installed binary, never embeds them inside the OS desktop in the packaged Tauri shell.

### Signing

Two signatures, two secrets, neither committed:

| What | Algorithm | Private secret (name only) | Public |
|---|---|---|---|
| Platform release manifest | Ed25519 over canonical JSON | `DEVSPACE_RELEASE_PRIVATE_KEY` | `docs/releases/ed25519.pub` |
| Tauri updater artefacts | minisign (Tauri signer) | `TAURI_SIGNING_PRIVATE_KEY` (+ optional `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) | `pubkey` in each `tauri.conf.json` |

Clients verify the platform manifest **before** trusting updater URLs. The updater plugin still verifies each artefact with the minisign public key.

Development and tests generate ephemeral keys. A committed development public key is for local verify only; production must replace both keypairs.

### Channels

Platform channels on this endpoint are `stable` and `beta`. Fork pins still use `stable` / `beta` / `canary` in `compatibility.json` and Admin Releases. A platform **release candidate** (`0.x.y-rc.N`) may only be published to `beta`.

### Launch outside the Dev Box

Locked decision #1 and the desktop UI rules: G3 Code and Devsist are external apps. In the packaged Tauri Dev Box they open as additional OS windows (`WebviewWindow` labels `g3-code` and `openbot`, or the installed sidecar). The live Dev Box desktop stays visible underneath; those apps are not iframes on it. Browser preview (`pnpm open`) still uses the overlay + iframe so `pnpm test:launcher-ui` can run headless.

Deep links:

```
devspace://open/g3-code?path=/workspaces/foo
devspace://open/openbot?chatId=cht_…
devspace://focus
```

Single-instance: a second process focuses the first and forwards the URL.

### Native windows on this branch (merge vs `intensive-work-05c-external-windows`)

Phase 6 keeps **one** Tauri window module so the 05c worker's implementation can replace it wholesale. Do not add a second window helper.

| Path | What it is |
|---|---|
| `apps/dev-box/src-tauri/src/launcher_window.rs` | **Reconciled module (from 05c).** Commands `open_launcher_external_window`, `focus_launcher_external_window`, `close_launcher_external_window`. Labels `launcher-g3-code` / `launcher-openbot`, persisted bounds, native binary fallback, bootstrap init script, loopback HTTP(S) only. (`windows.rs` removed on merge.) |
| `apps/dev-box/src-tauri/src/lib.rs` | `mod launcher_window;` and those three commands in `generate_handler!`, alongside `verify_release_signature`, `attach_updater`, single-instance, and `devspace://` deep links. |
| `apps/dev-box/src-tauri/build.rs` | Registers the three window commands plus `verify_release_signature`. |
| `apps/dev-box/src-tauri/capabilities/default.json` | Window labels `main`, `launcher-g3-code`, `launcher-openbot`; `core:webview:allow-create-webview-window`. |
| `apps/dev-box/src/transport.ts` | Thin invoke wrappers (`verifyReleaseSignature`, `onDeepLink`, core/API commands). |
| `apps/dev-box/src/launcher-bridge.ts` | `syncNativeWindow` / `closeExternalAppWindow` when `runningInTauri()`. Prefer 05c's bridge if that branch lands a fuller one. |
| `apps/dev-box/src/App.tsx` | `externalOpensOutside={runningInTauri()}` and `devspace://` parsing. |
| `packages/ui/src/shell/DesktopShell.tsx` | `externalOpensOutside?: boolean` — skip overlay when true. |

Admin Desktop has **no** G3/Devsist window module; only `verify_release_signature` and `attach_updater`.

### Updater endpoint (HTTPS)

`DEVSPACE_UPDATER_ENDPOINT` overrides the packaged GitHub Releases URL (`latest.json` / `latest-admin.json`). The URL **must be HTTPS**: a certificate from the local CA on a Roushdy LAN, or GitHub. The Tauri plugin panics in release builds if an endpoint is `http://`. This branch rewrites config at startup (`prepare_updater_config` in `crates/desktop-session/src/release.rs`) and **does not register the plugin** when the resolved URL is HTTP, logging `devspace: updater disabled: endpoint must be HTTPS…` instead of crashing.

### Image tags

`ghcr.io/abdelrahmangasser555/devspace-<name>:<platformVersion>` with an optional immutable digest in the manifest. Cluster templates keep a `devspace` tag for local development and read the pin from the manifest when deploying a release.

### Image size budgets (uncompressed `docker image inspect` / `docker save` is not required; we record `docker images` size)

| Image | Budget |
|---|---|
| `devspace-api` | ≤ 350 MiB |
| `devspace-mcp-gateway` | ≤ 280 MiB |
| `devspace-cloud` | ≤ 300 MiB |
| `devspace-ai-proxy` | ≤ 40 MiB |
| `devspace-harness` (one harness) | ≤ 250 MiB |
| `devspace-studio-worker` | ≤ 1.4 GiB (FFmpeg + LibreOffice + Chromium) |

---

## Secrets needed (names only)

- `DEVSPACE_RELEASE_PRIVATE_KEY` — Ed25519 PKCS8 (base64) for the platform manifest
- `TAURI_SIGNING_PRIVATE_KEY` — Tauri minisign key
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — optional passphrase
- `GITHUB_TOKEN` — workflow default, for release uploads
- `GHCR_TOKEN` or `GITHUB_TOKEN` with `packages:write` — container push (optional until GHCR is enabled)

Never commit private keys or `.key` files.

---

## Measured results

Recorded on `intensive-work-06-packaging` after implementation (2026-12-31). Toolchain: Node 22 / pnpm 10.15.0, rustc 1.101.0, Postgres 16 local. Docker was **not** installed in this environment.

| # | Result | Numbers |
|---|---|---|
| C1 | `pnpm release:manifest --channel stable` writes an unsigned envelope whose `platformVersion` is `0.1.0` | Matches `package.json` / `PLATFORM_VERSION`. Includes Dev Box, Admin, 13 image ids (api, ai-proxy, mcp-gateway, cloud, studio-worker, 8 harnesses), G3 Code + Devsist pins from `docs/releases/compatibility.json`. |
| C2 | `@devspace/release` tests sign, verify, refuse empty signature (`unsigned`), and refuse a flipped body (`tampered`) | 8 tests, 0 failed. |
| C3 | `GET /v1/releases/latest` is public; admin publish verifies Ed25519 | 404 when empty; unsigned/tampered **400**; valid publish **200**; public GET **200**; duplicate **409**; no session **401**; member without `releases.manage` **403**. |
| C4 | `pnpm version:check` | **0.1.0**, 40 synchronized values. Image tags and desktop `version` fields use the same platform version. |
| C5 | `cargo test -p devspace-desktop-session` | **19 passed**, including empty signature, tampered body, wrong key, unsigned Tauri updater JSON, and HTTP updater disable. |
| C6 | `cargo check` + `clippy --workspace --all-targets -- -D warnings` clean. Linux `tauri build --bundles deb,appimage` produced bundles then exited 1 (no `TAURI_SIGNING_PRIVATE_KEY`) | Deb **6.91 MiB** (`7.0M` on disk), sha256 `6db709ff4b6eff073c63059db1e60020a45c1d866c9637c0de29fa3867066095`. AppImage **81.49 MiB**, sha256 `8a6e8b9f077c553d638c4f63b9f2faa12a2bfb6f04b6a9e7fea1ff6b7a0642bc`. Release ELF **22 MiB**. Updater default is GitHub HTTPS; `DEVSPACE_UPDATER_ENDPOINT` may replace it with another HTTPS URL. HTTP disables the plugin with a log (no panic). Windows job is in `.github/workflows/release.yml`. |
| C7 | Packaged Tauri: `externalOpensOutside` + native windows `g3-code` / `openbot` (loopback-only). Browser preview still uses the overlay | Deep link scheme `devspace://`. Single-instance plugin installed. |
| C8 | `.github/workflows/release.yml` on `v*` tags, matrix `ubuntu-latest` / `windows-latest`, pnpm + Rust cache, SBOM, licence `--strict` | Root pnpm override `unzipper@0.12.5` drops `buffers@0.1.1` (was exceljs → unzipper 0.10). `pnpm release:licenses --strict` exits **0** (`release: no unknown licences`). macOS job is `continue-on-error`. |
| C9 | Dockerfiles + `deploy/compose.yml` present, non-root, ai-proxy distroless | **Image sizes not measured** (Docker not installed). Budgets remain as in the table above. |
| C10 | Packaged Dev Box idle RSS under Xvfb (software EGL, no GPU) | **164468 KiB (161 MiB)** RSS after ~9 s. VSZ 74623632 KiB (WebKit mapping). |
| C11 | This file plus `docs/install/linux.md` and `docs/install/windows.md` | Laptop compose now; Roushdy cluster later. |
| C12 | Existing gates | `pnpm lint` green. `pnpm typecheck` green (Go proxy tests + clippy). `pnpm test` green (workspace + `cargo test --workspace`). UI/perf gates: see below. |

### UI / perf gates

Follow-up pass (2026-12-31), same VM. Playwright Chromium 1260, API `:3001`, Vite `:1420` / `:1421`.

| Command | Result | Numbers |
|---|---|---|
| `pnpm test:launcher-ui` | **PASS** | U8 idle: 0 `/v1/launcher/*` in 4 s. G3 Code cold open **318 ms** (budget < 3000). Warm reopen **309 ms** (budget < 500). Single instance under 8 clicks (`pid=43855`). U4 supervisor auto-restarted (`state=unhealthy`). Explorer `/workspaces` and Brain `Chat: brain-today` deep links. Post-stop idle: 0 launcher requests. |
| `pnpm test:ui-a11y` | **1 fail** (pre-existing, not this branch) | 33 screens: 32 with axe=0 / smallText=0 / overflow=0. Fail: `gaming-1440-brain-money` axe `color-contrast` on `.is-out.ds-brain-kpi-value` (`apps/dev-box/src/brain-app.css`, `--ds-danger` on Gaming). Sketchbook/Studio Money screens passed. Not restyled here (05b owns Brain UI). |
| `pnpm perf:check` | **PASS** | Dev Box JS gzip **386180** ≤ 450000; main **123243** ≤ 185000; motion **62474** ≤ 72000; recharts **145322** ≤ 155000; no ECharts chunk. Admin JS gzip **515674** ≤ 615000; main **132803** ≤ 205000; echarts **291160** ≤ 310000. Sign-in **389 ms** ≤ 15000. Open Settings median **80.5 ms** ≤ 3000. FPS median **60.4** (gaming / sketchbook / studio) ≥ 24. |

### How to build / install

```bash
# Manifest (unsigned unless DEVSPACE_RELEASE_PRIVATE_KEY is set)
pnpm release:manifest --channel stable
pnpm release:verify   # needs a signature + DEVSPACE_RELEASE_PUBLIC_KEY or docs/releases/ed25519.pub

# Linux desktop packages (from a machine with WebKit)
pnpm --filter @devspace/dev-box exec tauri build --bundles deb,appimage
pnpm --filter @devspace/admin-desktop exec tauri build --bundles deb,appimage

# Laptop API
docker compose -f deploy/compose.yml up --build
```

Install guides: `docs/install/linux.md`, `docs/install/windows.md`.

### Secrets needed (names only)

- `DEVSPACE_RELEASE_PRIVATE_KEY`
- `DEVSPACE_RELEASE_PUBLIC_KEY` (API publish/verify; public half may also live in `docs/releases/ed25519.pub`)
- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (optional)
- `GITHUB_TOKEN` / `GHCR_TOKEN`

The committed `docs/releases/ed25519.pub` and Tauri `plugins.updater.pubkey` values are **placeholders**. Production must generate new pairs in CI. Never commit private keys.

### Not met / follow-ups

- Docker image size numbers (no Docker daemon here).
- Windows NSIS/MSI artefacts (job defined; not built on this Linux host).
- Updater `.sig` artefacts (need `TAURI_SIGNING_PRIVATE_KEY`).
- macOS unsigned bundle (optional job).
- `pnpm test:ui-a11y`: one pre-existing Gaming Brain Money contrast fail (`.ds-brain-kpi-value.is-out`); not restyled on this branch.
- `buffers@0.1.1` removed via `pnpm.overrides.unzipper = 0.12.5` (exceljs still 4.4.0). `pnpm release:licenses --strict` is green.
