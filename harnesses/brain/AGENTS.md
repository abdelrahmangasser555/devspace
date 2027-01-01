# Brain harness

MCP tools for the per-user personal brain. Port 3105. Authenticates through `POST /internal/harness/token` and then calls `apps/api` brain routes with the caller's DevSpace token.

Does not import `@devspace/db` or hold `DATABASE_URL`.
