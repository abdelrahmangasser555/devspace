---
name: upgrade-dependencies
description: Upgrade dependencies in a controlled way, run the existing test and lint gates, and record breaking changes. Use when the user asks to bump packages, update lockfiles, or apply a security patch.
category: maintenance
tags:
  - dependencies
  - upgrade
---

# Dependency upgrade

Change the smallest set of packages that achieves the goal. Keep the lockfile honest.

## Steps

1. Name the packages and why (CVE, unsupported major, required API). Do not bump everything "while we are here".
2. Read the upstream changelog for breaking changes that affect this repo's imports.
3. Update the manifest and regenerate the lockfile with the repo's package manager (`pnpm` here).
4. Fix compile and type errors caused by the bump. Do not silence them.
5. Run lint, typecheck, and the affected tests. If a major requires a code change, keep it in the same diff as the bump.

## Done when

- The lockfile matches the manifests.
- Lint and the relevant tests pass.
- Breaking changes are named in the notes.
