---
name: review-pull-request
description: Review a DevSpace pull request carefully, including security. Use when reviewing or before finishing a change.
---

# Review a pull request

## Steps

1. Read the pull request description and the full diff.
2. Check that each change sits in the folder named by `AGENTS.md`.
3. Check dependency rules: apps do not import apps; dashboards use the API client; only backend code touches Postgres.
4. Security:
   - no secrets, tokens, or pooled credentials in the diff
   - tokens stored only as hashes
   - permissions checked on the server
   - admin desktop still keeps the session in Rust
   - harnesses still require a DevSpace token
5. Check tests for the changed area. For harnesses, `pnpm harness:check` must pass.
6. Check that architecture, command, contract, or convention changes updated `AGENTS.md` and `docs/decisions.md`.
7. Run `pnpm lint`, `pnpm typecheck`, and `pnpm test`. Run `bash scripts/e2e.sh` when the stack is up.
8. Write findings as concrete problems, not style nits. Fix what you introduced.

## Done when

The review names remaining risks, and the checks above have been run or the skipped ones are listed.
