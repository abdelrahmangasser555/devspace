# AI proxy

`apps/ai-proxy` is the Go service in front of CLIProxyAPI. It checks the DevSpace token, meters allowances, and streams Claude and Codex.

It must never return pooled account credentials. User pods only ever see a DevSpace token.

Do not add sign-in or dashboard routes here.
