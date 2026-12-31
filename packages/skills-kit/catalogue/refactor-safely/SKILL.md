---
name: refactor-safely
description: Refactor behaviour-preserving structure with tests as the net. Use when the user asks to refactor, clean up, extract a module, or rename without changing behaviour.
category: quality
tags:
  - refactor
---

# Refactor safely

Behaviour stays the same. Structure changes only with coverage.

## Steps

1. Identify the behaviour that must not change. If tests do not cover it, add characterisation tests first and stop if they cannot be written.
2. Make one structural change at a time (extract function, move file, rename). Do not mix a refactor with a feature.
3. Run the relevant tests after each step. If they fail, revert the step, do not pile on fixes.
4. Keep public APIs stable unless the user asked to change them. Update call sites in the same change when a rename is required.
5. Delete code that became dead. Do not leave the old path "just in case".

## Done when

- Tests that existed before still pass, plus any characterisation tests added.
- The diff is structural, not a silent behaviour change.
