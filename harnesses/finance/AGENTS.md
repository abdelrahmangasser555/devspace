# Finance harness

MCP tools for cash-basis models, scenarios, and XLSX export. Port 3108. Authenticates through `POST /internal/harness/token` and then calls `apps/api` studio routes with the caller's DevSpace token.

Does not import `@devspace/db` or hold `DATABASE_URL`. Reads brain finance actuals through `GET /v1/studio/finance/actuals` (`finance_read_brain`). Engines live in `@devspace/studio-kit` and run in the shared job worker, not in this process.
