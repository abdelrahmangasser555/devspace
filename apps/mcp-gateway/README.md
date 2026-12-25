# MCP gateway

Purpose: one address for every tool a user has connected — DevSpace harnesses, the cloud app, Google Drive, and public MCP servers. T3 Code, OpenBot, Claude Code, Codex, and Cursor connect here with the user's DevSpace token.

Boundaries: this app does not sign users in, store pooled AI credentials, or talk to Postgres from a dashboard. Connection secrets stay on the server, encrypted under the user's account.

Milestone: M6. A package skeleton is here so the connections branch can start without reshaping the workspace. Until the gateway is real, local development talks to each registered harness directly. Generated client configs live in `tmp/mcp-config` after `pnpm mcp:config`.
