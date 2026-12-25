---
name: sync-upstream-fork
description: Sync the T3 Code or OpenBot fork with upstream and record the version this repo expects. Use when updating either fork.
---

# Sync an upstream fork

T3 Code and OpenBot are not vendored in this repo.

## Repos

- T3 Code upstream: `https://github.com/pingdotgg/t3code`
- OpenBot upstream: `https://github.com/openbot-hub/openbot`

## Steps

1. Work in the fork repository, not in this monorepo.
2. Fetch upstream and merge or rebase onto the fork's main branch. Keep DevSpace branding and the DevSpace machine changes.
3. Record the upstream commit or tag in the fork and in this repo's `docs/decisions.md`.
4. Check the contracts this repo owns:
   - AI proxy `GET /v1/usage` still matches T3 Code `HttpQuotaResponse` v1
   - MCP configs from `pnpm mcp:config` still match what the fork loads
   - Environment variables: DevSpace token, AI proxy URL, MCP gateway or harness URLs
5. Do not copy the fork into this repo.
6. If a contract changed, update `docs/architecture.md`, `AGENTS.md`, and `docs/decisions.md` in the same change.

## Done when

The fork builds, the recorded upstream version is current, and this repo's contracts still match.
