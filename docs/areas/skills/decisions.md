# Skills decisions

- Canonical format is Agent Skills `SKILL.md`. Cursor `.mdc` is generated because it needs different frontmatter.
- Consumers see the canonical folder through install-time relative symlinks. No watcher and no per-user polling loop.
- Uploaded skills stay private until an admin with `skills.moderate` (all regions) approves them.
- Catalogue list/search is served from Postgres indexes plus a 30s in-process TTL cache (max 64 entries). Redis is not required.
- Org skills (`visibility = org`, `origin = org`) are visible only to users whose `companyId` matches. `org-publish` can auto-install for that company. Migration `101_skills_org.sql`.
