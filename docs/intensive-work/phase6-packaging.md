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

_Filled after implementation._
