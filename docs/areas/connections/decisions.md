# Decisions — connections

Record choices for area (c) here.

## Gateway (2026-12-25)

Use a thin custom gateway in `apps/mcp-gateway`. The comparison with Obot and ContextForge is in `docs/decisions.md`.

- Connection rows stay in Postgres. Secrets are encrypted by `apps/api` and are never returned on `/v1/connections`.
- The gateway does not open Postgres. It checks the caller's DevSpace token and loads that user's decrypted connection credentials through internal API routes that also require `GATEWAY_INTERNAL_SECRET`.
- Internal backends (registered harnesses and the cloud app) receive the user's DevSpace token. External HTTP MCP servers receive only the stored connection credential.
- `apps/api/src/app.ts` gets a minimal additive registration for `connections-*` and `harness-*` route files so this branch does not rewrite the shared `connections.ts` registrar used as the area seam.
- Harness token checks move to `POST /internal/harness/token` so harnesses no longer hold `DATABASE_URL`.

## Marketplace catalogue (2027-01-01)

- New tables in migrations `100`/`101`. Do not reuse `mcp_connections` uniqueness (`user_id, name`); marketplace rows are unique on `(user_id, slug)` while active so two AWS accounts can coexist.
- Envelope encryption v2 wraps a random DEK with the KEK from `CONNECTIONS_ENCRYPTION_KEY`. Legacy AES-GCM blobs from `/v1/connections` still decrypt.
- Tool namespaces are `{slug}__{tool}` on `POST /mcp`. `POST /mcp/conn/:id` is unprefixed. Bridges from a ready launcher session are `bridge:{g3-code|openbot}:*`.
- The gateway caches each token’s session for 2 s (coalesced in-flight) so a warm `tools/call` does not pay an extra API hop. Enable/disable can take up to that TTL to show on the next list.
- Custom URLs still use `checkConnectionUrl`. Stdio is allow-listed (`npx`, `uvx`, `node`, `python`, `python3`, `docker`) and confined to the user workspace.
