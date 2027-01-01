---
name: write-readme
description: Write or refresh a README and related docs from the real commands, ports, and layout of this repository. Use when the user asks for a README, docs, or onboarding notes.
category: documentation
tags:
  - docs
  - readme
---

# Write a README and docs

Document what a new contributor actually runs. Do not invent commands.

## Steps

1. Read the existing README, AGENTS.md, and package scripts. Prefer those names over new ones.
2. Open the real entrypoints (ports, env files, migrate/start commands) and copy the commands that work.
3. Structure: what it is, how to run it locally, how to test, where to read more. No wall of marketing.
4. Use en-GB. Put extra detail behind a short link to an existing doc rather than duplicating it.
5. If a command in the old README is wrong, fix it. Do not keep both.

## Done when

- A reader can install, run, and test by following the README only.
- Every command was checked against the repo, not memory.
