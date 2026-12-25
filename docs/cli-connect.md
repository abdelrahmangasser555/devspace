# Point Claude Code and Codex at the DevSpace proxy

```bash
export DEVSPACE_TOKEN=dsp_your_token_here
```

## Claude Code

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:8080/anthropic
export ANTHROPIC_AUTH_TOKEN="$DEVSPACE_TOKEN"
```

## Codex

```toml
model_provider = "devspace"

[model_providers.devspace]
name = "DevSpace"
base_url = "http://127.0.0.1:8080/codex"
wire_api = "responses"
env_key = "DEVSPACE_TOKEN"
```

The pod or laptop holds only the DevSpace token. CLIProxyAPI credentials stay on the proxy side.
