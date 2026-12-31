---
name: git-pr-hygiene
description: Prepare commits and a pull request with a readable history, a precise description, and no secrets. Use when the user asks to tidy git, write a PR, split commits, or clean a branch.
category: git
tags:
  - git
  - pr
---

# Git and pull-request hygiene

Small, meaningful commits. No force-push of shared history unless the user asked.

## Steps

1. Read `git status` and `git log` on this branch. Do not rewrite published commits unless explicitly requested.
2. Stage related changes together. Keep docs with the behaviour they describe. Leave unrelated dirty files out.
3. Write commit messages that say why, in the project's existing voice. Subject line in the imperative.
4. For a PR description: what changed, how to test, anything the reviewer must not miss. No filler.
5. Check the diff for secrets, generated noise, and leftover debug. Never commit `.env` or credentials.

## Done when

- The history is readable without the chat.
- The PR body is enough to review without opening the task.
