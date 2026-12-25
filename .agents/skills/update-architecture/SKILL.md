---
name: update-architecture
description: Update architecture docs, AGENTS.md, and decisions when the product architecture changes. Use when a design or boundary changes.
---

# Update architecture

Later dated notes override earlier text. Do not copy business prices or customer plans into this repo.

## Steps

1. Write the change in `docs/architecture.md` with the date and what it replaces.
2. Update the root `AGENTS.md` map, dependency rules, or commands if those changed.
3. Update the nested `AGENTS.md` in every area whose boundary changed.
4. Add a short entry to `docs/decisions.md`.
5. If a milestone moved, update `docs/roadmap.md`. Do not invent dates.
6. If a repeated procedure changed, update the matching skill.
7. Run `pnpm lint` so the agent-doc check sees the new paths and commands.

## Done when

A new reader can follow the docs without opening the old architecture notes, and the agent-doc check passes.
