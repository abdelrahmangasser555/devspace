# Diagrams harness

MCP tools for Mermaid (and optional D2) diagrams, stored under /workspaces. Port 3110. Authenticates through `POST /internal/harness/token` and then calls `apps/api` studio routes with the caller's DevSpace token.

Does not import `@devspace/db` or hold `DATABASE_URL`. Engines live in `@devspace/studio-kit` and run in the shared job worker, not in this process.
