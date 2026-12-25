---
name: add-database-migration
description: Add a numbered Postgres migration and keep schema tests current. Use when tables or columns change.
---

# Add a database migration

`packages/db` is owned carefully. If another change is in progress there, describe the needed migration instead of editing it.

## Steps

1. Use the range for your area in `packages/db/migrations/README.md`. Pick the next free number in that range, for example `010_devbox_flags.sql`. Do not use 004-009; those are reserved for PR #2.
2. Write forward SQL only. Do not edit a migration that has already been applied.
3. Store DevSpace tokens only as hashes. Connection credentials may be stored only as ciphertext. Never add a column for a raw token or pooled credential.
4. Update schema tests in `packages/db`.
5. Run `pnpm migrate` and `pnpm --filter @devspace/db test`. Migrations use `DATABASE_URL_DIRECT` when it is set, and `DATABASE_URL` otherwise. Keep the SQL valid on standard Postgres. Do not use session advisory locks, session `SET`, temp tables, or `LISTEN`/`NOTIFY` on the pooled address.
6. Update `packages/db/AGENTS.md` if the migration rules changed.

## Done when

A fresh database migrates cleanly and the schema tests pass.
