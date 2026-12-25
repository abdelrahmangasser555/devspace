# Database

`packages/db` holds Postgres access and SQL migrations. Only backend services import it: `apps/api`, and `packages/mcp-kit` for harness token checks.

Add a migration with `.agents/skills/add-database-migration/SKILL.md`. Use the range for your area in `packages/db/migrations/README.md`. The runner accepts gaps and a lower number that arrives after a higher number. Never edit an applied migration. Never store token secrets, only hashes.
