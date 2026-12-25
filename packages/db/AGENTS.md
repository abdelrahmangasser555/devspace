# Database

`packages/db` holds Postgres access and SQL migrations. Only backend services import it: `apps/api`, and `packages/mcp-kit` for harness token checks.

Add a migration with `.agents/skills/add-database-migration/SKILL.md`. Never edit an applied migration. Never store token secrets, only hashes.
