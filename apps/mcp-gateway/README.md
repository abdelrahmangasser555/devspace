# MCP gateway

One address for every tool a user has connected: DevSpace harnesses, the cloud app, Google Drive, and public MCP servers. T3 Code, OpenBot, Claude Code, Codex, and Cursor connect here with the user's DevSpace token.

The gateway checks that token through `apps/api`. It loads the user's stored connections from the API with `GATEWAY_INTERNAL_SECRET`. Internal harnesses and the cloud app receive the DevSpace token. Third-party HTTP MCP servers receive only the credential stored on that connection.

This app does not sign users in, store pooled AI credentials, or open Postgres. Connection secrets stay encrypted in the API database.

Start with `MCP_GATEWAY_START=1` or `pnpm --filter @devspace/mcp-gateway start`. Default port is `3200`. The MCP endpoint is `POST /mcp`.
