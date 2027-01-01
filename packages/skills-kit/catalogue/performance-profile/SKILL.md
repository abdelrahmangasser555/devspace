---
name: performance-profile
description: Profile a slow path, measure before and after, and fix the hottest real cost. Use when the user asks for performance work, profiling, FPS, latency, or why something is slow.
category: performance
tags:
  - performance
  - profiling
---

# Performance profiling

Do not guess. Measure, change one thing, measure again.

## Steps

1. Name the user-visible metric (p95 latency, FPS, heap, query time) and the environment (CPU throttle, data size).
2. Capture a baseline with the project's existing perf tools, `EXPLAIN`, a profiler, or a tight timed loop. Record numbers in the response.
3. Read the profile. The first fix is the hottest measured cost, not a tidy refactor.
4. Apply the smallest change that attacks that cost. Avoid work that looks faster but moves cost to GC, layout, or N+1 queries.
5. Re-measure the same metric on the same fixture. Keep the baseline in the notes.

## Done when

- Baseline and after numbers are both recorded.
- The change is justified by those numbers, not by taste.
