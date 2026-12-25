# Decisions — connections

Record choices for area (c) here.

## Gateway (2026-12-25)

Use a thin custom gateway in `apps/mcp-gateway`. The comparison with Obot and ContextForge is in `docs/decisions.md`.

- Connection rows stay in Postgres. Secrets are encrypted by `apps/api` and are never returned on `/v1/connections`.
- The gateway does not open Postgres. It checks the caller's DevSpace token and loads that user's decrypted connection credentials through internal API routes that also require `GATEWAY_INTERNAL_SECRET`.
- Internal backends (registered harnesses and the cloud app) receive the user's DevSpace token. External HTTP MCP servers receive only the stored connection credential.
- `apps/api/src/app.ts` gets a minimal additive registration for `connections-*` and `harness-*` route files so this branch does not rewrite the shared `connections.ts` registrar used as the area seam.
- Harness token checks move to `POST /internal/harness/token` so harnesses no longer hold `DATABASE_URL`.
