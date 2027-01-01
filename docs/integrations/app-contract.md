# App contract — G3 Code and Devsist

Language: en-GB

This is the contract the **box worker** implements in the `t3code` and `openbot` forks. This branch does not change those forks. Both apps consume one shared MCP gateway and one shared skills folder owned by DevSpace.

## Identity

- The user is already signed in to DevSpace. The app never stores a pooled AI credential.
- Each app loads a **per-app scoped** DevSpace token from `GET /v1/apps/:appId/mcp-config`.
- `appId` is `g3-code` or `openbot`. Aliases `g3code` / `t3code` and `devsist` are accepted.
- The token is a `dsp_…` secret, returned **once** in that response. It is hashed in Postgres with `app_id` set. Calling the endpoint again rotates the previous app token.
- Send it as `Authorization: Bearer dsp_…` to the gateway only. Never send it to a third-party MCP URL.

## Load MCP config

```
GET /v1/apps/{g3-code|openbot}/mcp-config
```

Session cookie **or** an existing DevSpace bearer token. Requires `devboxEnabled`.

Response shape (`AppMcpConfigResponse`):

| Field | G3 Code | Devsist / OpenBot |
|---|---|---|
| `appId` | `"g3-code"` | `"openbot"` |
| `gatewayUrl` | `http://127.0.0.1:3200/mcp` (or `MCP_GATEWAY_URL`) | same |
| `token` | per-app `dsp_…` | different per-app `dsp_…` |
| `tokenEnv` | `DEVSPACE_TOKEN` | `DEVSPACE_TOKEN` |
| `claudeCode` | `{ mcpServers: { devspace: { type: "http", url, headers } } }` | omitted |
| `codex` | `{ toml, url, bearerTokenEnvVar }` | omitted |
| `cursor` | `{ mcpServers: { devspace: { url, headers } } }` | omitted |
| `openbot` | omitted | `{ servers: [{ name: "devspace", transport: "streamable-http", url, headers }] }` |
| `skillsDir` | virtual path `/workspaces/.devspace/skills` | same |

G3 Code must:

1. Call `GET /v1/apps/g3-code/mcp-config` after launcher start (and whenever connections change if the UI worker asks).
2. Write `claudeCode` into Claude MCP settings (`.claude.json` / `claude mcp add --transport http`).
3. Merge `codex.toml` into Codex `~/.codex/config.toml` as `[mcp_servers.devspace]`.
4. Optionally write `cursor.mcpServers` into `.cursor/mcp.json`.
5. Export `DEVSPACE_TOKEN` to the value of `token` for that process only.
6. Point every MCP client at `gatewayUrl`, not at individual vendor URLs.

Devsist / OpenBot must:

1. Call `GET /v1/apps/openbot/mcp-config` after start.
2. Register `openbot.servers` as Streamable HTTP MCP servers (this is the shape already consumed by `OPENBOT_DEVSPACE_MCP_GATEWAY` / `OPENBOT_DEVSPACE_MCP_CONFIG`).
3. Attach the DevSpace token **only** for the gateway origin. Third-party connection URLs are never called from the fork; the gateway holds those secrets.
4. Keep using `OPENBOT_DEVSPACE_MCP_GATEWAY` as an override of `gatewayUrl` when the launcher sets it.

Optional per-connection URLs are included as `devspace-<slug>` entries (`/mcp/conn/:id`). Tools on those endpoints are **unprefixed**. The aggregated `/mcp` endpoint is enough for both apps; per-connection URLs are for clients that cannot handle namespaced tools.

## Gateway MCP

`POST {gatewayUrl}` with `Authorization: Bearer {token}` and JSON-RPC.

Supported methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`.

Tool name prefixes on the aggregated endpoint:

| Prefix | Backend |
|---|---|
| `{slug}__{tool}` | Marketplace connection, for example `aws_prod__list_buckets` |
| `harness:{id}:{tool}` | Registered DevSpace harness |
| `cloud:cloud:{tool}` | Cloud app |
| `conn:{id}:{tool}` | Legacy `/v1/connections` row |
| `bridge:g3-code:{tool}` | Live G3 Code MCP (Devsist token only, when G3 Code is `ready`) |
| `bridge:openbot:{tool}` | Live Devsist MCP (G3 Code token only, when Devsist is `ready`) |

Two connections of the same catalogue entry never share a slug. Labels such as `AWS prod` and `AWS personal` become `aws_prod` and `aws_personal`.

`POST {gatewayOrigin}/mcp/conn/{connectionId}` lists and calls that connection’s tools **without** the slug prefix. Cross-user ids return no tools.

Malformed JSON is HTTP 400 / `-32700`. Non-object bodies are HTTP 400 / `-32600`. If the API is down the gateway answers 503.

## Marketplace REST (optional UI / box worker)

All of these need a session or bearer token and `devboxEnabled`. Mutating POSTs accept `Idempotency-Key` (or `idempotencyKey` in the JSON body). Repeating the same key returns the original result.

| Method | Path | Purpose |
|---|---|---|
| GET | `/v1/marketplace/catalogue` | List/search/filter. Query: `q`, `category`, `status`, `cursor`, `limit` |
| GET | `/v1/marketplace/catalogue/:id` | Entry detail (`id` or `slug`) |
| GET | `/v1/marketplace/connections` | The caller’s connections (no secrets) |
| GET | `/v1/marketplace/connections/:id` | One connection |
| POST | `/v1/marketplace/connections` | Create. Body: `catalogueId` and/or custom `url` / `command`+`args`, `label`, optional `slug`, `secret`/`apiKey`/`aws`/`extra`, `enabledApps` |
| PATCH | `/v1/marketplace/connections/:id` | Label, enabled, secrets, `enabledApps` |
| POST | `/v1/marketplace/connections/:id/enable` | `{ enabledApps: { "g3-code": true, openbot: false } }` |
| DELETE | `/v1/marketplace/connections/:id` | Soft-disconnect and wipe ciphertext |
| POST | `/v1/marketplace/connections/:id/test` | Health + `tools/list` against the remote |
| POST | `/v1/marketplace/connections/:id/oauth/start` | PKCE S256; returns `{ authorizeUrl, state, connectionId }` |
| GET | `/v1/marketplace/oauth/callback` | Provider redirect; stores envelope-encrypted tokens |
| POST | `/v1/marketplace/connections/:id/oauth/refresh` | Refresh grant |

Admin:

| Method | Path | Permission |
|---|---|---|
| POST | `/v1/admin/marketplace/catalogue` | `marketplace.manage` (all regions) |
| POST | `/v1/admin/skills/:id/org-publish` | `skills.moderate` |

Responses never include plaintext or ciphertext secrets. `oauthConnected` is a boolean.

## Skills

Unchanged routes from phase 2, plus org publish.

- Canonical on-disk folder: `/workspaces/.devspace/skills/<slug>/SKILL.md`
- Claude / Codex / Cursor / OpenBot already read that tree. The box worker does **not** copy skills into the fork repo.
- `GET /v1/skills/installed` is the source of truth for what is on disk.
- `POST /v1/admin/skills/:id/org-publish` `{ companyId?, autoInstall? }` sets `visibility=org` and, when `autoInstall` is true (default), installs the skill for every user in that company. A user in another company does not see it.
- The skills MCP harness (`harness:skills:`, port 3104) remains available through the gateway.

## G3 Code ↔ Devsist bridge

The OpenBot fork already has `src/main/devspace/g3code.ts`. The box worker should:

1. When G3 Code is `ready`, serve a streamable-HTTP MCP at `{launcher origin}/mcp` (tools such as `create_thread`, `send_prompt`, `get_thread_status`, `list_threads` as that file already defines).
2. When Devsist is `ready`, serve the symmetric MCP at its origin `/mcp` if feasible (handoff into an existing chat).
3. Do **not** call the peer app directly from the other fork. The DevSpace gateway injects the live peer as `bridge:{g3-code|openbot}:*` for the **other** app’s per-app token only, using `launcher_sessions.origin`.
4. Auth on those origin MCP endpoints must accept the DevSpace token (or the launcher handoff). The gateway forwards the stored `authorization` from the session payload; today that is empty and the peer should accept loopback calls from the gateway on the user’s box. If the fork adds a token, the launcher should persist it so the API can put it on `bridges[].authorization`.

## What the forks must not do

- Do not call vendor MCP URLs with user secrets.
- Do not store `CONNECTIONS_ENCRYPTION_KEY` or connection ciphertext.
- Do not skip SSRF checks by talking to `127.0.0.1` MCP URLs from the fork; only the gateway may, and only when an admin allow-list or `ALLOW_PRIVATE_MCP_URLS` (tests) is on.
- Do not share one `dsp_` token between G3 Code and Devsist. Per-app tokens let `enabledApps` hide a connection from one app.

## Typed client

`@devspace/api-client` methods: `listMcpCatalogue`, `getMcpCatalogueEntry`, `listMarketplaceConnections`, `getMarketplaceConnection`, `createMarketplaceConnection`, `updateMarketplaceConnection`, `enableMarketplaceConnection`, `deleteMarketplaceConnection`, `testMarketplaceConnection`, `startMarketplaceOAuth`, `refreshMarketplaceOAuth`, `getAppMcpConfig`, `upsertAdminMcpCatalogue`, `orgPublishSkill`.
