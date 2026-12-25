# Connect Codex and Claude Code to the test harness

The harness listens at `http://127.0.0.1:3100/mcp` and requires a DevSpace token.

```bash
export DEVSPACE_TOKEN=dsp_your_token_here
```

## Claude Code

```bash
claude mcp add --transport http devspace-test http://127.0.0.1:3100/mcp \
  --header "Authorization: Bearer $DEVSPACE_TOKEN"
```

Or in Claude Code MCP JSON:

```json
{
  "mcpServers": {
    "devspace-test": {
      "type": "http",
      "url": "http://127.0.0.1:3100/mcp",
      "headers": {
        "Authorization": "Bearer ${DEVSPACE_TOKEN}"
      }
    }
  }
}
```

## Codex

Add to `~/.codex/config.toml`:

```toml
[mcp_servers.devspace-test]
url = "http://127.0.0.1:3100/mcp"
bearer_token_env_var = "DEVSPACE_TOKEN"
```

Then:

```bash
codex mcp list
```

If the real CLIs are not installed, `scripts/e2e.sh` talks to the same HTTP MCP endpoint with a DevSpace token.
