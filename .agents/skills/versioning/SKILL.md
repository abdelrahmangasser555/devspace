---
name: versioning
description: Prepare, publish, pin, and roll back DevSpace releases using Semantic Versioning, a changelog, and compatible G3 Code and Devsist versions. Use for user-visible changes and every platform release.
---

# DevSpace versioning and releases

DevSpace releases the whole monorepo as **one platform version**: OS Dev Box (`apps/dev-box`), Admin Desktop (`apps/admin-desktop`), the API (`apps/api`), the AI proxy, the MCP gateway, cloud, shared packages, Rust crates, and deployment files. Use [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html).

- Git tag and GitHub Release: `vMAJOR.MINOR.PATCH`, for example `v0.1.0`.
- Optional release candidate: `vMAJOR.MINOR.PATCH-rc.N`, where `N` starts at `1`. Example: `v0.2.0-rc.1`.
- Files and APIs store the version **without** the leading `v`.
- Do not use leading zeroes, build metadata (`+...`), or floating names such as `latest` for releases.
- The root `package.json` is the source of truth. `scripts/version.mjs` keeps the other files in sync.
- Never move, delete, or reuse a published tag, version, image, or artifact. Fix a bad release with a new version.
- Existing `checkpoint/gaming-shell-v*` tags are development checkpoints. Leave them unchanged.

As of 2026-12-27, the development version is `0.1.0` and no platform release has been published.

## Choose the version

The public contract includes the HTTP API, `packages/contracts`, authentication, MCP tools and configuration, environment variables, the G3 Code and Devsist launch and status contracts, and stored user data.

| Change | Stable release (1.x and later) | Before 1.0 (current) |
| --- | --- | --- |
| Incompatible change: remove or rename an endpoint, field, tool, or required environment variable; require a migration that breaks existing clients | **MAJOR**: `1.4.2 → 2.0.0` | **MINOR**: `0.1.2 → 0.2.0`, and mark the entry **BREAKING** |
| Backward-compatible feature | **MINOR**: `1.4.2 → 1.5.0` | **MINOR**: `0.1.2 → 0.2.0` |
| Backward-compatible bug fix, security fix, or internal change that ships | **PATCH**: `1.4.2 → 1.4.3` | **PATCH**: `0.1.2 → 0.1.3` |

- Use the highest bump required by all changes since the last release.
- Bumping MAJOR resets MINOR and PATCH to zero. Bumping MINOR resets PATCH to zero.
- The first release is `v0.1.0`. Keep `0.1.0` until that first release is published.
- Move to `v1.0.0` only when the owner declares the platform stable.
- Documentation-only changes do not need their own release. Include notable documentation changes in the next release notes.
- Deprecate a feature in at least one release before removing it, and name the replacement.
- Use Conventional Commits as a guide: `fix:` → patch, `feat:` → minor, `feat!:` or a `BREAKING CHANGE:` footer → breaking. The actual effect on users decides the bump.

### Prereleases

1. Prepare an optional candidate with `pnpm version:bump 0.2.0-rc.1`.
2. For another candidate, use `0.2.0-rc.2`.
3. Publish the final version by setting the explicit version: `pnpm version:bump 0.2.0`. Do not run `pnpm version:bump minor` on a candidate, because that advances to the following minor version.
4. A candidate comes before its final version: `0.2.0-rc.1 < 0.2.0-rc.2 < 0.2.0`.
5. Use candidates for `canary` or `beta` testing only. Never deploy a platform candidate to the stable channel.
6. Harness manifests require plain `X.Y.Z` for their own version and `minPlatformVersion`. Keep those fields plain.

## Files that must stay in sync

Run `pnpm version:bump <major|minor|patch|X.Y.Z|X.Y.Z-rc.N>`. It updates all of the following in one operation:

| Files | Field |
| --- | --- |
| `package.json` (root, source of truth) | `version` |
| `apps/admin-desktop/package.json` | `version` |
| `apps/api/package.json` | `version` |
| `apps/cloud/package.json` | `version` |
| `apps/dev-box/package.json` | `version` |
| `apps/mcp-gateway/package.json` | `version` |
| `apps/dev-box/src-tauri/tauri.conf.json` | `version` |
| `apps/admin-desktop/src-tauri/tauri.conf.json` | `version` |
| `apps/dev-box/src-tauri/Cargo.toml` | `[package] version` |
| `apps/admin-desktop/src-tauri/Cargo.toml` | `[package] version` |
| `crates/admin-core/Cargo.toml`, `crates/desktop-session/Cargo.toml`, `crates/dev-box-core/Cargo.toml`, `crates/installer/Cargo.toml`, `crates/node-agent/Cargo.toml` | `[package] version` |
| `Cargo.lock` | Version of each of those seven local crates only |
| `packages/admin-core/package.json`, `packages/api-client/package.json`, `packages/contracts/package.json`, `packages/dashboard-core/package.json`, `packages/db/package.json`, `packages/mcp-kit/package.json`, `packages/ui/package.json` | `version` |
| `deploy/cluster/package.json`, `deploy/mock-cliproxy/package.json` | `version` |
| `packages/contracts/src/identity.ts` | `PLATFORM_VERSION` |
| `harnesses/registry.json` | `platformVersion` only |
| `apps/cloud/src/index.ts` | `devspace-cloud` MCP server version |
| `apps/mcp-gateway/src/index.ts` | `devspace-gateway` `serverInfo.version` |
| `apps/mcp-gateway/src/mcp-http.ts` | `devspace-gateway` `clientInfo.version` |
| `docs/releases/compatibility.json` | `devspaceVersion` |

The script discovers tracked app, package, deployment, and crate manifests, so a newly added workspace is included after it is tracked by git. If you add another place that reports the platform version, add it to `scripts/version.mjs` and to this table.

Do **not** change these as part of a platform bump:

- `pnpm-lock.yaml`: it does not record workspace versions. Internal dependencies use `workspace:*`.
- `apps/ai-proxy`: the Go module has no separate version file. Build and tag its artifacts from the same platform release commit.
- Independent harness versions, described below.
- Sample Explorer project files in `apps/api/src/routes/devbox-fs.ts`, test fixtures, and historical release notes.
- Upstream versions in the two forks.

### Independent harness versions

Each harness has its own SemVer. When a harness changes, follow `.agents/skills/update-harness/SKILL.md`: update `harnesses/<id>/manifest.json`, `harnesses/<id>/package.json`, and that harness's `currentVersion`, `previousVersion`, and `versions` in `harnesses/registry.json`, and add `harnesses/<id>/releases/<version>.md`. Keep old release notes for rollback. Raise `minPlatformVersion` only when the harness needs a newer platform. `harnesses/_template` starts new harnesses at `0.1.0`. Summarize shipped harness changes in the root changelog.

## Changelog

Maintain root `CHANGELOG.md` in [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format, newest first. Every pull request with a user-visible, operational, security, or compatibility change adds an entry under `## [Unreleased]`. Do not bump the platform version in ordinary feature pull requests.

```markdown
## [0.2.0] - YYYY-MM-DD

### Added

### Changed

### Deprecated

### Removed

### Fixed

### Security

### Upgrade / Rollback Notes
```

- Write short, user-facing bullets and link the pull request.
- Mark incompatible changes **BREAKING** and describe the migration.
- **Upgrade / Rollback Notes** lists database migrations, required environment changes, compatible G3 Code and Devsist versions, and the previous safe release. Write `None.` for an empty section in a published release.
- Use the publication date in Africa/Cairo (`YYYY-MM-DD`).
- Do not rewrite a published release. Correct it in a later release.
- Never put secrets, tokens, or private business details in release notes.

## G3 Code and Devsist

The forks release independently from their `devspace` branches using **Upstream-Anchored SemVer**: `<upstream>-devspace.<N>`, with git tag `v<upstream>-devspace.<N>`.

| App | Repository | Current development version (2026-12-27) | Admin Releases app ID |
| --- | --- | --- | --- |
| G3 Code | `abdelrahmangasser555/t3code` | `0.1.18-devspace.1` | `t3code` (desktop alias `g3-code`) |
| Devsist | `abdelrahmangasser555/openbot` | `0.96.5-devspace.2` | `openbot` |

- The upstream part is the upstream version. `N` starts at 1 and increases for each DevSpace fork release on that upstream version. A new upstream version resets `N` to 1.
- A fork release does not require a DevSpace release unless the platform itself changes. Record a changed pin in the compatibility matrix and ship that pin with the next DevSpace release.
- SemVer syntax treats `-devspace.<N>` as a prerelease suffix. For DevSpace, the fork's separate channel determines whether it is stable. Compare fork versions numerically: upstream major, minor, patch, then `N`.
- If a fork changes an incompatible launch, status, or MCP contract, it increments that contract version. Update DevSpace and the other fork as needed, and list the exact merge order across the pull requests.
- Use `sync` in each fork to bring in upstream changes, and `versioning` in each fork to release it. Both forks keep these skills at `.cursor/skills/sync/SKILL.md` and `.cursor/skills/versioning/SKILL.md`. Their DevSpace release notes are in `docs/devspace/RELEASE_NOTES.md`.

## Compatibility matrix and Admin Releases

`docs/releases/compatibility.json` is the reviewed matrix for the current DevSpace version. It records, for each fork:

- repository, branch, exact fork version, upstream version, and upstream commit;
- fork release tag and full 40-character fork commit;
- channel (`stable`, `beta`, or `canary`);
- container image and immutable `sha256:` digest;
- previous version for rollback;
- launch, status, and MCP contract versions, which must match the platform's `contracts`.

`status: "development"` means the entry is a source snapshot or still needs testing. `status: "verified"` means the fork release is published, its artifacts exist, and the combination passed the joint test. The initial entries are development snapshots. Bumping the platform resets entries to `development`.

### Pin a compatible set

1. Release the forks first with their own `versioning` skills. Generate the G3 Code manifest with its `t3 devspace manifest` command and the Devsist manifest with `scripts/devspace/release.ts`.
2. Reject a manifest from a dirty working tree. Verify the tag, commit, artifact SHA-256 checksums, and image digest.
3. Run the joint test: both apps share `/workspaces`, Devsist edits files, Devsist dispatches single and parallel G3 Code threads, and pooled and personal modes start correctly.
4. Update `docs/releases/compatibility.json`. Set `previousVersion` to the last known-good published version of that app. Mark the entry `verified` only after verification.
5. Register each fork release through `POST /v1/admin/apps/:appId/releases` with `version`, `notes`, and `channel`. Use `t3code` for G3 Code and `openbot` for Devsist. Send the exact version without `v`. The API accepts both existing numeric versions and `<upstream>-devspace.<N>`.
6. Test on `canary`, then `beta`, before `stable`. Registering a release makes it current for that channel and saves the previous current release. A version can be registered only once per app, across all channels. Promote an existing release to stable with `POST /v1/admin/releases/:app/promote` and a body containing `channel` and `version`.
7. OS Dev Box launches the pinned version, never a branch or `latest`. Use the image digest for remote pods and the checksummed artifact for local sidecars. Start G3 Code with `--expect-version <version>` and verify the running version and health.

The current installer (`crates/installer/src/plan.rs`) and cluster pods (`deploy/cluster/pods/t3code.yaml`, `deploy/cluster/pods/openbot.yaml`) still use the development image tag `devspace`. The compatibility file is checked by CI and attached to GitHub Releases, but the desktop launcher does not yet read it automatically. Connecting it is part of the pending launcher work in `docs/HANDOFF.md`.

**Existing alias limitation:** the registration API stores G3 Code under `t3code`. The desktop promotion and rollback routes in `apps/api/src/routes/desktop.ts` normalize G3 Code to `g3-code`. Until those paths are unified, use the `/v1/admin/apps/t3code/...` endpoints for releases registered under `t3code`, and verify the resulting state after every change.

### Roll back

1. Stop promoting the bad release. Record the current and target versions.
2. Confirm the target set is compatible with the platform and with the current database and workspace data.
3. Wait until running work is idle, back up data, and stop the affected app gracefully.
4. Roll back with `POST /v1/admin/apps/:appId/rollback` and `{ "channel": "stable" }` (or the affected channel). This swaps current and previous releases, so calling it twice undoes the rollback.
5. Start the previous immutable image or artifact, verify its version and health, and check shared files and MCP dispatch.
6. If a database migration cannot be read by the older version, restore the backup taken before the upgrade. Never edit or delete an applied migration.
7. For a platform rollback, redeploy the previous complete DevSpace release together with its compatibility matrix.
8. Keep all tags and artifacts. Publish the eventual fix as a new, higher version.

Use expand-and-contract database changes: add compatible schema first, deploy code that works with both forms, and remove old schema only in a later release.

## Release procedure

1. Fetch `origin` and create a release branch from the latest `origin/main`, for example `release/v0.1.0`.
2. Review all changes since the previous release tag and choose the version.
3. Bump the version if this is not the initial `0.1.0` release:

   ```bash
   pnpm version:bump minor
   # or: pnpm version:bump patch
   # or: pnpm version:bump 0.2.0-rc.1
   ```

4. Update and verify the compatibility matrix as described above.
5. Move the `[Unreleased]` entries into a new dated release section in `CHANGELOG.md`, and leave a fresh empty `[Unreleased]` section above it.
6. Run the checks:

   ```bash
   pnpm version:check
   pnpm lint
   pnpm typecheck
   pnpm test
   HARNESS_CHECK_SKIP_LIVE=1 pnpm harness:check
   ```

7. Commit as `chore(release): vX.Y.Z`, push, and open a pull request into `main`. The owner merges it after the required `lint-types-test` check is green.
8. After the merge, update local `main` and wait for `lint-types-test` to pass on that exact `main` commit:

   ```bash
   git switch main
   git pull --ff-only origin main
   git status --short
   gh run list --repo abdelrahmangasser555/devspace --workflow ci.yml --commit "$(git rev-parse HEAD)"
   ```

   Confirm the `lint-types-test` job succeeded. If CI is missing, pending, or failed, do not tag.

9. Only when the owner has authorized publishing, create and push one annotated tag:

   ```bash
   VERSION=0.1.0
   pnpm version:check --tag "v$VERSION"
   git tag -a "v$VERSION" -m "DevSpace v$VERSION"
   git push origin "refs/tags/v$VERSION"
   ```

10. Verify the annotated tag and create a draft GitHub Release with the changelog notes and compatibility matrix:

    ```bash
    set -euo pipefail
    test "$(git cat-file -t "refs/tags/v$VERSION")" = tag
    git merge-base --is-ancestor "v$VERSION^{commit}" origin/main
    node scripts/version.mjs check --tag "v$VERSION"
    node scripts/version.mjs notes "v$VERSION" > /tmp/devspace-release-notes.md
    gh release create "v$VERSION" docs/releases/compatibility.json \
      --repo abdelrahmangasser555/devspace --verify-tag --draft \
      --title "DevSpace v$VERSION" --notes-file /tmp/devspace-release-notes.md
    ```

    Add --prerelease for a release candidate.

11. Pushing the annotated tag starts `.github/workflows/release.yml` (Windows NSIS/MSI, Linux AppImage/deb, SBOM, licence report, signed platform manifest). Secrets (names only): `DEVSPACE_RELEASE_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Attach `docs/releases/compatibility.json`, the signed manifest, checksums, and desktop artefacts to the GitHub Release. macOS is optional and unsigned. Review the draft, confirm compatibility pins, and publish it with the owner's approval. Clients read `GET /v1/releases/latest` and refuse unsigned or tampered manifests. Packaged apps check GitHub Releases over HTTPS, or `DEVSPACE_UPDATER_ENDPOINT` when set (HTTPS only; HTTP disables the updater).
12. Deploy to testers first, then promote. Update `docs/HANDOFF.md` if the release changes the project status.

If release creation fails, fix the cause and retry creating the draft from the same tag. If the tagged commit itself must change and the tag has already been pushed, ask the owner before replacing an unpublished tag; never replace a published one.

### Hotfixes

Branch from the affected release tag when the fix must not include newer work, or from `main` when `main` is safe to release. Use a patch bump, open a pull request, and follow the same CI gate. Because release tags must be on `main`, land the hotfix on `main` before tagging. If an older release line needs a separate hotfix, agree on that process with the owner first.

## Done when

`pnpm version:check` passes, the changelog describes the change, the compatibility matrix is accurate, and any published release passed CI and can be rolled back to a recorded previous version.
