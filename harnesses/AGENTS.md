# Harnesses

Each harness is a versioned MCP server. Register it in `harnesses/registry.json`. Do not change any app when adding or updating a harness.

`harnesses/admin-control` calls the admin control APIs with the caller's DevSpace token. The API still enforces permissions.

Required files: `manifest.json`, `src/`, `tests/`, and `releases/<version>.md`.

- Create: `pnpm harness:create <id> [name]` and `.agents/skills/create-harness/SKILL.md`
- Update: treat every change as a release. See `.agents/skills/update-harness/SKILL.md`
- Check: `pnpm harness:check`

`harnesses/_template` is the generator source, not a running harness.

Harness token checks go through `POST /internal/harness/token` on `apps/api`. Harnesses need `API_URL` and must not hold `DATABASE_URL`.
