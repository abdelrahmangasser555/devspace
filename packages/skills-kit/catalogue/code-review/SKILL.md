---
name: code-review
description: Review a diff or pull request for correctness, security, regressions, and clarity. Use when the user asks for a code review, PR review, or a second look at a change.
category: quality
tags:
  - review
  - pr
---

# Code review

Review the change that is actually in the diff, not the whole repository.

## Steps

1. Read the PR description or commit message, then the full diff. Note the claimed intent in one sentence.
2. Check correctness against that intent. Look for missed branches, off-by-one errors, broken invariants, and tests that assert the mock rather than the behaviour.
3. Check security and authz: untrusted input, extra data in errors, missing permission checks, path traversal, injection.
4. Check regressions: callers of renamed symbols, migrations that cannot run twice, UI states the diff does not exercise.
5. Comment in order of severity. Each comment names a file, a concrete risk, and a suggested fix. Do not nitpick style unless it hides a bug.
6. End with a verdict: approve, request changes, or needs more tests — and why.

## Done when

- Every blocking issue is written as a specific, actionable comment.
- The verdict matches the evidence in the diff.
