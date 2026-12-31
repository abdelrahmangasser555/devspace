---
name: write-tests
description: Add or extend tests for a change, a bug, or an untested module. Use when the user asks to write tests, increase coverage, or lock a behaviour with a regression test.
category: quality
tags:
  - tests
  - coverage
---

# Write tests

Cover behaviour the user can observe. Prefer the repository's existing test runner and layout.

## Steps

1. Find how this area is already tested (file names, helpers, fixtures). Match that style.
2. Write the failing case first when fixing a bug. For new behaviour, name the cases: happy path, one empty/zero path, one error path, and any authz boundary.
3. Assert results, not implementation details. Do not snapshot entire trees if a single field matters.
4. Keep tests deterministic. No wall-clock sleeps, no leftover files, no shared ports or databases without the project's isolation helper.
5. Run the smallest command that executes the new tests, then the area suite.

## Done when

- The new tests fail on the unfixed code and pass on the fix.
- The existing suite still passes.
