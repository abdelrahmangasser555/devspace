# Skills harness

MCP tools for the shared skills library and marketplace. Port 3104. Authenticates through `POST /internal/harness/token` and then calls `apps/api` skill routes with the caller's DevSpace token.

Does not import `@devspace/db` or hold `DATABASE_URL`.
