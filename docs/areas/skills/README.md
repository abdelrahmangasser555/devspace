# Skills library

One canonical skills folder per user, shared by G3 Code and Devsist, plus a curated marketplace backend. There is no marketplace UI on this branch.

- Canonical path: `/workspaces/.devspace/skills/<slug>/SKILL.md`
- Conversion: `packages/skills-kit`
- Schema: `packages/db/migrations/050_skills.sql`
- API: `apps/api/src/routes/skills.ts`
- Client: `packages/api-client/src/skills.ts`
- MCP: `harnesses/skills` (port 3104) and admin tools on `harnesses/admin-control`

Pass criteria and measured results: `docs/intensive-work/phase2-skills.md`. Org-wide publish (`visibility = org`, `POST /v1/admin/skills/:id/org-publish`) is on `docs/intensive-work/phase15-marketplace.md`.
