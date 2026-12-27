# Database

`packages/db` holds Postgres access and SQL migrations. Only backend services import it: `apps/api` and `apps/cloud`. Harnesses and `packages/mcp-kit` check tokens through the API and do not import this package.

Add a migration with `.agents/skills/add-database-migration/SKILL.md`. Use the range for your area in `packages/db/migrations/README.md`. The runner accepts gaps and a lower number that arrives after a higher number. Never edit an applied migration. Never store token secrets, only hashes.

`pnpm migrate` uses `DATABASE_URL_DIRECT` when it is set, and `DATABASE_URL` otherwise. Apps keep using `DATABASE_URL`. The pooled address is PgBouncer in transaction mode: no session advisory locks, session `SET`, temp tables, or `LISTEN`/`NOTIFY`. Use transaction-scoped locks. Stay on standard Postgres. Development may use Neon. Production starts with self-hosted Postgres on the owner's cluster and may later move to Neon, switched through `DATABASE_URL`.
