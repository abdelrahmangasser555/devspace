# Connect Codex, Claude Code, Cursor, and OpenBot

Harnesses are registered in `harnesses/registry.json`. Generate the client configs with:

```bash
pnpm mcp:config
```

That writes `tmp/mcp-config/claude-code.json`, `codex.toml`, `cursor.json`, and `openbot.json`. Each file points at the MCP gateway, `http://127.0.0.1:3200/mcp` by default. The gateway lists registered harnesses, the cloud app, and the connections stored for that user. Each entry uses a DevSpace token from `DEVSPACE_TOKEN`. Never put a pooled AI credential in those files.

The example harness still listens at `http://127.0.0.1:3100/mcp` for direct checks. The admin-control harness listens at `http://127.0.0.1:3101/mcp`, and servers-ops listens at `http://127.0.0.1:3102/mcp`. Admin-control accepts a valid DevSpace token even when the caller's own `devboxEnabled` flag is off. Clients should use the gateway.

G3 Code and Devsist should prefer `GET /v1/apps/g3-code/mcp-config` and `GET /v1/apps/openbot/mcp-config`, which return the same shapes with a **per-app** token. That is the marketplace contract in `docs/integrations/app-contract.md`. Marketplace tools appear as `{slug}__{tool}` (for example `aws_prod__list_buckets`).

## Claude Code

Use the generated JSON, or:

```bash
claude mcp add --transport http devspace http://127.0.0.1:3200/mcp \
  --header "Authorization: Bearer $DEVSPACE_TOKEN"
```

## Codex

Copy the generated TOML into `~/.codex/config.toml`.

## Cursor

Copy the generated JSON into `.cursor/mcp.json`. Cursor interpolates `${env:DEVSPACE_TOKEN}`.

## OpenBot

OpenBot stores MCP servers in its own database, not in a shared file. The OpenBot fork should load `tmp/mcp-config/openbot.json` and register the gateway Streamable HTTP server with the user's DevSpace token.

If the real CLIs are not installed, `scripts/e2e.sh` talks to the harness HTTP MCP endpoints with a DevSpace token. Gateway tests cover the aggregated address.
