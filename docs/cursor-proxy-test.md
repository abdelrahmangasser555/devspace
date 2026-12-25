# Cursor proxy test

Time-boxed check, 2026-12-25. No real Cursor credentials were used or requested.

**Verdict: partly.** `@cursor/sdk` 1.7.0 can be pointed at a local stub with `CURSOR_BACKEND_URL`. A proxy on that URL can see and swap the bearer credential. T3 Code usage and API-key exchange still use a fixed `https://api2.cursor.sh`, and a full successful agent turn needs a real Cursor account plus a stub that speaks Connect protobuf.

## What was run

- Installed `@cursor/sdk@1.7.0`.
- Started a local HTTP stub on `http://127.0.0.1:8787` that logs method, path, and headers, and returns JSON.
- Dummy key: `grok_dummy_test_key_not_real` (not a real credential).
- Called `Cursor.me`, `Cursor.models.list`, `Cursor.auth.status`, `Agent.create`, and `Agent.prompt`.
- Repeated with `CURSOR_BACKEND_URL`, with `CURSOR_API_BASE_URL`, and with both.
- Read T3 Code upstream `packages/provider-cursor/src/server/apiKey.ts`, `CursorSdkCatalog.ts`, and `usageLimits.ts` on `pingdotgg/t3code`.

## Which requests honour the override

### Honoured: `CURSOR_BACKEND_URL`

With only `CURSOR_BACKEND_URL=http://127.0.0.1:8787`, every SDK call below hit the stub:

| Call | Stub requests |
|---|---|
| `Cursor.me` | `POST /auth/exchange_user_api_key`, `POST /aiserver.v1.DashboardService/GetUserPrivacyMode`, `GET /v1/me` |
| `Cursor.models.list` | `GET /v1/models`, then exchange + `POST /aiserver.v1.AiService/AvailableModels` |
| `Agent.create` (local) | exchange + `AvailableModels` |
| `Agent.prompt` | exchange, `AvailableModels`, `GetServerConfig`, `BootstrapStatsig`, team dashboard RPCs, `POST /agent.v1.AgentService/RunSSE`, `POST /aiserver.v1.BidiService/BidiAppend`, analytics |

`Cursor.me` and `Cursor.models.list` succeeded against the stub JSON. `Agent.create` returned a local agent id. `Agent.prompt` reached the stub and then failed with `unsupported content type application/json` because the stub is not a Connect protobuf server.

T3 Code catalog discovery also reads `CURSOR_BACKEND_URL` (default `https://api.cursor.com`) for `GET /v1/me` and `GET /v1/models`.

### Not honoured: `CURSOR_API_BASE_URL` alone

With only `CURSOR_API_BASE_URL=http://127.0.0.1:8787`, the stub logged **zero** requests. `Cursor.me`, `Cursor.models.list`, and `Agent.create` failed with `Invalid Service Token`. That is the live Cursor API rejecting the dummy key, so those calls left the machine for Cursor's default host.

In the SDK bundle, `CURSOR_API_BASE_URL` defaults to `https://api.cursor.com` and is a separate setting from `CURSOR_BACKEND_URL` (default `https://api2.cursor.sh` in the agent runtime path). Setting both still sent the SDK calls above to the stub, because `CURSOR_BACKEND_URL` was set.

### Still hardcoded in T3 Code

These T3 Code paths do **not** read `CURSOR_BACKEND_URL`:

- `exchangeCursorApiKey` posts to `https://api2.cursor.sh/auth/exchange_user_api_key`.
- Account usage reads `https://api2.cursor.sh/aiserver.v1.DashboardService/GetFilteredUsageEvents` after that exchange.
- `readCursorUsageLimits` uses `CURSOR_API_ENDPOINT` or the same `https://api2.cursor.sh` default. If the endpoint is not the default, an API key is refused with: usage for an API key requires the default Cursor endpoint.

So a DevSpace proxy can intercept SDK traffic that follows `CURSOR_BACKEND_URL`, and still miss T3 Code's own usage polls unless the fork also overrides those `api2.cursor.sh` URLs.

## Protocol

Two protocols showed up on the stub:

1. **JSON REST** for `POST /auth/exchange_user_api_key`, `GET /v1/me`, `GET /v1/models`.
2. **Connect RPC** for `aiserver.v1.*` and `agent.v1.AgentService/RunSSE`:
   - `content-type: application/proto` or `application/connect+proto`
   - `connect-protocol-version: 1`
   - `RunSSE` is server-streaming.

A useful Cursor proxy has to forward Connect protobuf, including streaming, and keep HTTP/1.1 or HTTP/2 behaviour the SDK expects. JSON reverse-proxying is not enough for a turn.

## Where the credential sits

- The dummy API key was sent as `Authorization: Bearer grok_dummy_…` on `/auth/exchange_user_api_key`, `/v1/me`, and `/v1/models`.
- After exchange, Connect RPCs used `Authorization: Bearer stub-access-token` (the stub's fake `accessToken`).
- No cookie was required for these SDK calls.
- The key is not in the URL.

A proxy can swap credentials: replace the pod's DevSpace token with a pooled Cursor API key on the exchange and REST calls, then replace or pass through the short-lived access token on Connect RPCs. The proxy would also see usage RPCs if they are steered to it (`GetCurrentPeriodUsage`, `GetFilteredUsageEvents`).

## Can a proxy read usage?

**Partly.** The SDK and T3 Code usage readers talk Connect JSON/protobuf to DashboardService. If that traffic is forced through DevSpace, the proxy can read the responses. Today T3 Code usage does not follow `CURSOR_BACKEND_URL`, and the usage reader refuses a non-default endpoint when only an API key is present. Reading pooled Cursor usage therefore needs T3 Code (or env) changes, not only `CURSOR_BACKEND_URL`.

## What still needs a real account

- A successful `Agent.prompt` turn. The stub received `RunSSE` / `BidiAppend` but cannot answer Connect protobuf.
- Confirming streamed token usage fields on a real Cursor response.
- Confirming CLIProxyAPI still has no Cursor account support (this test did not add Cursor to CLIProxyAPI).

## Verdict

**Partly.**

- Works: SDK auth exchange, catalog, local agent create, and prompt traffic follow `CURSOR_BACKEND_URL`. Credential is a Bearer token a proxy can swap.
- Does not work yet: `CURSOR_API_BASE_URL` alone does not redirect those SDK calls. T3 Code usage and key exchange stay on `https://api2.cursor.sh`. A JSON stub cannot complete a turn.
- Needs a real account to finish: live streaming, usage payloads, and whether a pooled Cursor login can sit behind CLIProxyAPI or a DevSpace Connect proxy.
