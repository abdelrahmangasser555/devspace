---
name: add-database-migration
description: Add a numbered Postgres migration and keep schema tests current. Use when tables or columns change.
---

# Add a database migration

`packages/db` is owned carefully. If another change is in progress there, describe the needed migration instead of editing it.

## Steps

1. Look at `packages/db/migrations/` and pick the next number, for example `003_harness_releases.sql`.
2. Write forward SQL only. Do not edit a migration that has already been applied.
3. Store secrets only as hashes. Never add a column for a raw token or pooled credential.
4. Update schema tests in `packages/db`.
5. Run `pnpm migrate` against the local database and `pnpm --filter @devspace/db test`.
6. Update `packages/db/AGENTS.md` if the migration rules changed.

## Done when

A fresh database migrates cleanly and the schema tests pass.
