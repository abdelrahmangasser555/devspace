# Cloud app

The user's files and cloud MCP tools. Sign-in and permissions stay in `apps/api`. Dashboards never talk to this app's storage.

The cloud app exposes Streamable HTTP MCP at `POST /mcp`. It checks the caller's DevSpace token through `apps/api` and stores files per user in Postgres. The MCP gateway connects this endpoint by default, so the main assistant and the coding CLIs see the same tools after they point at the gateway.

Start with `CLOUD_START=1` or `pnpm --filter @devspace/cloud start`. Default port is `3201`.
