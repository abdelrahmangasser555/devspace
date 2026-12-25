# Connect Codex, Claude Code, Cursor, and OpenBot

Harnesses are registered in `harnesses/registry.json`. Generate the client configs with:

```bash
pnpm mcp:config
```

That writes `tmp/mcp-config/claude-code.json`, `codex.toml`, `cursor.json`, and `openbot.json`. Each entry uses a DevSpace token from `DEVSPACE_TOKEN`. Never put a pooled AI credential in those files.

The example harness listens at `http://127.0.0.1:3100/mcp`. The admin-control harness listens at `http://127.0.0.1:3101/mcp`. Admin-control accepts a valid DevSpace token even when the caller's own `devboxEnabled` flag is off.

## Claude Code

Use the generated JSON, or:

```bash
claude mcp add --transport http devspace-test-echo http://127.0.0.1:3100/mcp \
  --header "Authorization: Bearer $DEVSPACE_TOKEN"
```

## Codex

Copy the generated TOML into `~/.codex/config.toml`.

## Cursor

Copy the generated JSON into `.cursor/mcp.json`. Cursor interpolates `${env:DEVSPACE_TOKEN}`.

## OpenBot

OpenBot stores MCP servers in its own database, not in a shared file. The OpenBot fork should load `tmp/mcp-config/openbot.json` (or the later gateway address) and register each Streamable HTTP server with the user's DevSpace token.

If the real CLIs are not installed, `scripts/e2e.sh` talks to the same HTTP MCP endpoints with a DevSpace token.
