# Area (c) — connections

Owns `apps/mcp-gateway` and `apps/cloud`. On the connections branch, finish the gateway before the cloud app.

Edit only the paths listed for this area in `docs/parallel-work.md`. Use migrations 030-039.

The gateway is the one MCP address for a user. Connect Google Drive or a public MCP once through `/v1/connections`. T3 Code, OpenBot, and the coding CLIs then see those tools, plus registered harnesses and the cloud app, when they call the gateway with that user's DevSpace token.

Connection secrets stay encrypted in the API database. The gateway never forwards a DevSpace token to a third-party HTTP MCP server.
