# Data harness

MCP tools for DuckDB queries over CSV/XLSX/Parquet/JSON in /workspaces. Read-only, no network. Port 3111. Authenticates through `POST /internal/harness/token` and then calls `apps/api` studio routes with the caller's DevSpace token.

Does not import `@devspace/db` or hold `DATABASE_URL`. Engines live in `@devspace/studio-kit` and run in the shared job worker, not in this process.
