---
name: database-query-optimise
description: Speed up Postgres queries with EXPLAIN, the right indexes, and no N+1. Use when the user asks to optimise SQL, add indexes, or fix a slow list/search endpoint.
category: database
tags:
  - postgres
  - sql
---

# Database query optimisation

Stay on standard Postgres. Do not use session advisory locks, session `SET`, temp tables, or `LISTEN`/`NOTIFY` on a transaction-mode pooler.

## Steps

1. Capture the slow query text and its parameters. Run `EXPLAIN (ANALYZE, BUFFERS)` on a realistic fixture.
2. Confirm whether the plan is a sequential scan that an index should replace, a nested loop over a missing lookup, or a sort that a keyset could avoid.
3. Add or adjust indexes that match the `WHERE` / `ORDER BY`. Prefer partial indexes when a status filter is selective. Do not index every column.
4. Kill N+1: one query with a join or `= ANY($1)` rather than a query per row. Return related rows in JSON aggregates if that avoids a second round-trip.
5. Re-run `EXPLAIN` and time the same fixture. Record before/after.

## Done when

- The new plan uses the intended index (`Index Scan`, `Index Only Scan`, or `Bitmap Index Scan`).
- List/search no longer issues one query per item.
- p95 on the fixture is recorded.
