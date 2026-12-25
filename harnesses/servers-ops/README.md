# Servers Ops

MCP harness for the main agent. Lists region-scoped PCs, reads live health and metrics, traces logs, and summarises usage analytics.

The server authenticates with a DevSpace token and forwards that token to `apps/api`. Permissions stay on the API.
