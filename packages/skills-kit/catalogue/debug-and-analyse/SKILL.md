---
name: debug-and-analyse
description: Run a structured debug and code analysis on a failing test, crash, or unexpected behaviour. Use when the user asks to debug, analyse a stack trace, or find why something fails.
category: quality
tags:
  - debug
  - analysis
---

# Run a debug and code analysis

Find the cause of a failure before changing behaviour. Prefer evidence over guesses.

## Steps

1. Reproduce. Capture the exact command, fixture, and error text. If it cannot be reproduced, say so and stop proposing patches.
2. Read the stack trace from the top frame that belongs to this repository. Open that file and the caller.
3. Form one hypothesis. Name the function, the unexpected value, and why that would produce the observed error.
4. Add the smallest probe that can falsify the hypothesis (a failing test, a log line, or a debugger break). Do not scatter logs.
5. Confirm or reject. If rejected, take the next hypothesis from the same evidence.
6. Fix the cause. Keep the probe as a regression test where it is cheap.

## Done when

- The original failure is reproduced and then gone.
- A test or documented check covers the cause.
- Unrelated behaviour is unchanged.
