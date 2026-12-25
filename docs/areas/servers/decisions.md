# Decisions — servers and observability

- Node tokens use the `dsn_` prefix. Only the SHA-256 hash is stored.
- Removing a PC is a soft delete so historical metrics and logs stay queryable until a later retention job.
- Live log streaming polls `server_logs` because transaction-mode poolers cannot use `LISTEN`/`NOTIFY`.
- Admin server and analytics routes accept either the dashboard session cookie or a DevSpace bearer token so the MCP harness can call the API.
- Analytics `costUnits` are usage units. Currency conversion is out of scope.
- A user can be pinned to one PC in the same region so both on-demand pods land together.
- Server route handlers live in `apps/api/src/routes/servers-*.ts` and `analytics-*.ts`. `servers.ts` only registers them, so `app.ts` stays unchanged.
