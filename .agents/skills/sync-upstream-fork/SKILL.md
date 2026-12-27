---
name: sync-upstream-fork
description: Sync the T3 Code or OpenBot fork with upstream and record the version this repo expects. Use when updating either fork.
---

# Sync an upstream fork

T3 Code and OpenBot are not vendored in this repo. The forks are public. Do not put secrets, tokens, pooled credentials, or private DevSpace details in either fork.

## Repos

- T3 Code fork: `https://github.com/abdelrahmangasser555/t3code`
- T3 Code upstream: `https://github.com/pingdotgg/t3code`
- OpenBot fork: `https://github.com/abdelrahmangasser555/openbot`
- OpenBot upstream: `https://github.com/openbot-hub/openbot`

## Branch rules

- In both forks, `main` is an exact mirror of the original project. It only fast-forwards to upstream.
- All DevSpace changes live on `devspace`.
- Pull requests in the forks target `devspace`.
- Never rebase or force-push `devspace`.
- Never merge DevSpace changes into `main`.

## Fork-local skills

Both forks have `.cursor/skills/sync/SKILL.md` and `.cursor/skills/versioning/SKILL.md`. Follow the fork's own `sync` skill first: preserve DevSpace changes, resolve conflicts before opening the pull request, and add release notes when upstream brings major updates. After the fork release is prepared, update `docs/releases/compatibility.json` in this repo according to `.agents/skills/versioning/SKILL.md`.

## Steps

1. Work in the fork repository, not in this monorepo.
2. Fetch upstream. Fast-forward the fork's `main` to upstream `main` and push that fast-forward:

   ```bash
   git fetch upstream
   git checkout main
   git merge --ff-only upstream/main
   git push origin main
   ```

3. A token without GitHub's workflow permission cannot push upstream changes to workflow files. If that push fails for this reason, stop. The owner presses **Sync fork** on GitHub. After `main` matches upstream, continue.
4. Create a new branch from `devspace`, then merge `main` into that branch:

   ```bash
   git checkout devspace
   git pull --ff-only origin devspace
   git checkout -b sync-upstream-YYYYMMDD
   git merge main
   ```

5. Fix conflicts on that new branch. Do not rebase or force-push `devspace`.
6. Run the fork's tests.
7. Push the new branch and open a pull request into `devspace`.
8. Record the upstream commit or tag in this repo's `docs/decisions.md`.
9. Check the contracts this repo owns:
   - AI proxy `GET /v1/usage` still matches T3 Code `HttpQuotaResponse` v1
   - MCP configs from `pnpm mcp:config` still match what the fork loads
   - Environment variables: DevSpace token, AI proxy URL, MCP gateway or harness URLs
10. Do not copy the fork into this repo.
11. If a contract changed, update `docs/architecture.md`, `AGENTS.md`, and `docs/decisions.md` in the same change.

## Done when

The fork's `main` matches upstream, the update pull request into `devspace` has the fork tests passing, and this repo's contracts still match.
