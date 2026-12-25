# Area (b) — servers and observability

Owns server registration, health, live resource use, logs, analytics, and `crates/node-agent`.

Edit only the paths listed for this area in `docs/parallel-work.md`. Use migrations 020-029.

## Runtime

- Register a PC with `POST /v1/admin/servers`. The response includes a node token once. Only the hash is stored.
- The node agent on that PC posts heartbeats, metrics, and logs to `/v1/nodes/:id/*`. Heartbeats return `lastLogSeq` so a restarted agent can continue the sequence.
- Admins read health, metrics, historical logs, and a short live log stream. Live streams poll Postgres; the pooled address cannot use `LISTEN`/`NOTIFY`.
- Analytics read `usage_records` with filters for user, region, provider, and time. Cost is reported as usage units.
- A region-scoped admin sees only PCs and usage in the granted regions. The owner sees every region.
- `harnesses/servers-ops` exposes the same health, log, and analytics reads as MCP tools for the main agent.
