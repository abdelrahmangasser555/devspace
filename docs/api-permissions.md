# API and permissions reference

This is the contract for the dashboards. Every admin route checks the signed-in session and the caller's effective permissions on the server. A missing session is `401`. A signed-in user without the needed permission is `403`. A region-scoped admin who asks for a user or a PC outside their regions gets `404`, so they cannot tell whether that record exists.

Dashboards should call `GET /v1/me/permissions` after sign-in and hide actions the user does not hold. Hiding a button is not enough; the API still enforces the same rules.

## Permissions

Each permission is granted for one region or for every region (`regionId: null`).

| Permission | What it allows |
|---|---|
| `users.view` | List, search, and open users in the granted regions |
| `users.create` | Create users in the granted regions |
| `users.edit` | Edit name, emails, and allowed sign-in methods |
| `users.disable` | Disable or enable a user |
| `users.2fa` | Set 2FA enforcement and reset 2FA |
| `users.setup_links` | Issue a one-time password setup link |
| `roles.view` | List roles and their grants |
| `roles.manage` | Create, edit, and delete custom roles |
| `roles.assign` | Assign or remove roles on a user |
| `devbox.view` | See a user's tokens and devbox flag |
| `devbox.manage` | Turn devbox access on or off and set the user's current region |
| `allowances.view` | See allowance meters |
| `allowances.manage` | Set allowance meters |
| `usage.view` | See usage records |
| `history.view` | Read the admin action history |
| `servers.view` | List PCs in the granted regions |
| `servers.add` | Register a PC in a granted region and pin a user to a PC |
| `servers.remove` | Remove a PC in a granted region |
| `servers.health` | Read live health, device metrics, and logs |
| `features.view` | List global feature switches and their reservations |
| `features.manage` | Enable or disable a feature for every user. Requires an all-region grant. Disabling releases reserved resources. |
| `releases.view` | List app releases, including the previous version |
| `releases.manage` | Register a release or roll back. Requires an all-region grant. |
| `defaults.view` | Read default devbox setup |
| `defaults.manage` | Change default setup. Global defaults need an all-region grant. A region admin may change that region's defaults. |
| `quotas.view` | See provider quota scaffolding |
| `quotas.manage` | Set provider quota scaffolding |
| `skills.moderate` | Approve or reject uploaded skills for the public catalogue, and org-publish a skill to a company. Requires an all-region grant. |
| `marketplace.manage` | Add or update admin MCP catalogue entries, and allow private/custom MCP URLs. Requires an all-region grant. |

The owner holds every permission in every region. Nobody except the owner can change the owner. A caller cannot put a permission or region on a role, or assign a role, unless they already hold that same grant.

A non-owner admin may change another user only when that user is not the owner and every permission and region the target holds is also held by the caller. The same rule covers emails, sign-in methods, 2FA, setup links, disable, devbox access, allowances, and role assignment. A caller who asks to change the owner or a wider admin gets `403`.

Roles are visible and editable only when every grant on the role is within the caller's own permissions and regions. A role with no permissions is visible only to the owner. A region-scoped role manager who asks for another region's role, an empty role, or the built-in Administrator role, gets `404`. User records only list roles the caller can already see.

A user can have admin roles, devbox access, both, or neither.

## Auth

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/sign-in/email` | none | Email and password. Any registered email works. Failure is always `Sign-in failed.` |
| GET | `/v1/auth/github/start` | none | Start GitHub sign-in |
| GET | `/v1/auth/github/callback` | none | Finish GitHub sign-in. Never creates a user. |
| POST | `/v1/auth/2fa/verify` | challenge | Finish sign-in with a TOTP code or a recovery code |
| POST | `/v1/auth/sign-out` | session | End the session |
| GET | `/api/auth/get-session` | session | Better Auth session, if one exists |
| POST | `/v1/setup/:token` | none | Set the password from a one-time setup link |
| GET | `/v1/me` | session | Signed-in user. Allowed during required 2FA setup. |
| GET | `/v1/me/permissions` | session | Effective permissions for the dashboards |
| POST | `/v1/2fa/setup` | session | Start TOTP setup. Returns the secret once. Replacing confirmed 2FA needs the current TOTP code or a recovery code. |
| POST | `/v1/2fa/confirm` | session | Confirm TOTP and receive recovery codes once |

If 2FA is enabled, password and GitHub sign-in return `{ twoFactorRequired: true, challengeToken }` and do **not** set a session cookie. If 2FA is enforced and not set up yet, sign-in creates a session that can only call `/v1/me` and the 2FA setup routes.

Replacing confirmed 2FA keeps the current secret until the new one is confirmed, so an unfinished replacement cannot lock the user out. A recovery code used to prove the current factor is spent.

`/api/auth/*` exposes only `POST /api/auth/sign-in/email` and `GET /api/auth/get-session`. Other Better Auth routes, including sign-up, password change, and session listing, return `403`. Paths are decoded and normalised before that check.

Password failures are limited per email and IP, per email, and per user. 2FA guesses are limited per challenge and IP, and per user across new challenges. Setup-link guesses are limited per token and IP, and per token. The per-user limits are higher than the per-IP limits so a single address cannot lock a real user out as easily as it can lock itself. Each guess reserves its attempt with one atomic upsert in a short transaction before the secret is checked, and a correct secret clears that reservation, so a burst cannot pass those limits and a correct password is not counted as a failure. That transaction does not stay open while the password is hashed or GitHub is called, and it works through a transaction-mode pooler. At most 2 attempts for the same key, and 8 sign-in attempts in total, hash at once. Up to 24 attempts for one key may wait for a slot. Extra attempts get `503` with `Too many sign-in attempts are already in progress. Try again shortly.`

Public sign-up is disabled.

## Users and access

| Method | Path | Permission |
|---|---|---|
| GET | `/v1/admin/users?q=` | `users.view` |
| POST | `/v1/admin/users` | `users.create` |
| GET | `/v1/admin/users/:id` | `users.view` (includes sessions, emails, workspaces, apps, pins, audit, tokens, and quotas the caller may see) |
| PATCH | `/v1/admin/users/:id` | `users.edit` |
| POST | `/v1/admin/users/:id/disable` | `users.disable` |
| POST | `/v1/admin/users/:id/enable` | `users.disable` |
| POST | `/v1/admin/users/:id/emails` | `users.edit` |
| DELETE | `/v1/admin/users/:id/emails/:emailId` | `users.edit` |
| PUT | `/v1/admin/users/:id/sign-in-methods` | `users.edit` |
| PUT | `/v1/admin/users/:id/2fa-policy` | `users.2fa` |
| POST | `/v1/admin/users/:id/2fa-reset` | `users.2fa` |
| POST | `/v1/admin/users/:id/setup-link` | `users.setup_links` |
| PUT | `/v1/admin/users/:id/devbox` | `devbox.manage` |
| GET | `/v1/admin/users/:id/devbox-access` | `devbox.view` |
| PUT | `/v1/admin/users/:id/apps` | `devbox.manage` |
| PUT | `/v1/admin/users/:id/channels` | `devbox.manage` |
| PUT | `/v1/admin/users/:id/devbox-region` | `devbox.manage` |
| PUT | `/v1/admin/users/:id/quotas` | `quotas.manage` |
| GET | `/v1/admin/features` | `features.view` |
| PUT | `/v1/admin/features/:id` | `features.manage`, all regions |
| GET | `/v1/admin/apps/:appId/releases` | `releases.view` |
| POST | `/v1/admin/apps/:appId/releases` | `releases.manage`, all regions |
| POST | `/v1/admin/apps/:appId/rollback` | `releases.manage`, all regions |
| GET | `/v1/releases/latest?channel=` | none (signed body; clients verify Ed25519) |
| GET | `/v1/releases/tauri/:target/:arch/:currentVersion` | none (Tauri updater JSON) |
| GET | `/v1/admin/platform-releases` | `releases.view` |
| POST | `/v1/admin/platform-releases` | `releases.manage`, all regions |
| GET | `/v1/admin/devbox-defaults` | `defaults.view` |
| PUT | `/v1/admin/devbox-defaults` | `defaults.manage` |
| GET | `/v1/admin/users/:id/region-migrations` | `devbox.view` |
| POST | `/v1/admin/users/:id/region-migrations` | `devbox.manage` on both regions |
| PUT | `/v1/admin/users/:id/allowances` | `allowances.manage` |
| POST | `/v1/admin/users/:id/roles` | `roles.assign` |
| DELETE | `/v1/admin/users/:id/roles/:roleId` | `roles.assign` |

Assigning or removing a role writes the membership change and the history row in one transaction. If the history row cannot be written, the membership change is rolled back.
| GET | `/v1/admin/roles` | `roles.view` |
| POST | `/v1/admin/roles` | `roles.manage` |
| GET | `/v1/admin/roles/:id` | `roles.view` |
| PATCH | `/v1/admin/roles/:id` | `roles.manage` |
| PUT | `/v1/admin/roles/:id/permissions` | `roles.manage` |
| DELETE | `/v1/admin/roles/:id` | `roles.manage` |
| GET | `/v1/admin/usage` | `usage.view` |
| GET | `/v1/admin/analytics/usage` | `usage.view` |
| GET | `/v1/admin/analytics/users/:id` | `usage.view` |
| GET | `/v1/admin/servers` | `servers.view` |
| POST | `/v1/admin/servers` | `servers.add` |
| DELETE | `/v1/admin/servers/:id` | `servers.remove` |
| PUT | `/v1/admin/servers/pins` | `servers.add` |
| GET | `/v1/admin/servers/pins/:userId` | `servers.view` |
| GET | `/v1/admin/servers/health` | `servers.health` |
| GET | `/v1/admin/servers/:id/health` | `servers.health` |
| GET | `/v1/admin/servers/:id/metrics` | `servers.health` |
| GET | `/v1/admin/servers/:id/logs` | `servers.health` |
| GET | `/v1/admin/servers/:id/logs/live` | `servers.health` |
| GET | `/v1/admin/history` | `history.view` |
| GET | `/v1/admin/permissions` | any admin access |
| GET | `/v1/admin/regions` | any admin access, filtered to regions the caller can act in |
| POST | `/v1/admin/owner/transfer` | owner, recent sign-in |
| GET | `/v1/admin/skills/pending` | `skills.moderate`, all regions |
| POST | `/v1/admin/skills/:id/approve` | `skills.moderate`, all regions |
| POST | `/v1/admin/skills/:id/reject` | `skills.moderate`, all regions |
| POST | `/v1/admin/skills/:id/org-publish` | `skills.moderate`, all regions |
| POST | `/v1/admin/marketplace/catalogue` | `marketplace.manage`, all regions |

`POST /v1/admin/users` returns the setup link once when password sign-in is allowed. No email is sent in this stage.

Create body:

```json
{
  "name": "Amina",
  "emails": ["amina@example.com"],
  "regionId": "roushdy",
  "allowPassword": true,
  "allowGithub": false,
  "twoFactorEnforced": false,
  "devboxEnabled": false
}
```

History filters: `actorUserId`, `targetUserId`, `regionId`, `action`, `from`, `to`.

## Developer session

These still need a session (or a DevSpace bearer token), completed 2FA, and `devboxEnabled`:

| Method | Path |
|---|---|
| GET | `/v1/tokens` |
| POST | `/v1/tokens` |
| POST | `/v1/tokens/:id/revoke` |
| GET | `/v1/usage-summary` |
| GET | `/v1/skills/catalogue` |
| GET | `/v1/skills/catalogue/:id` |
| POST | `/v1/skills/catalogue/:id/install` |
| GET | `/v1/skills/installed` |
| DELETE | `/v1/skills/installed/:slug` |
| POST | `/v1/skills/installed/:slug/update` |
| POST | `/v1/skills/upload` |
| POST | `/v1/skills/:id/publish` |
| GET | `/v1/marketplace/catalogue` |
| GET | `/v1/marketplace/catalogue/:id` |
| GET | `/v1/marketplace/connections` |
| GET | `/v1/marketplace/connections/:id` |
| POST | `/v1/marketplace/connections` |
| PATCH | `/v1/marketplace/connections/:id` |
| POST | `/v1/marketplace/connections/:id/enable` |
| DELETE | `/v1/marketplace/connections/:id` |
| POST | `/v1/marketplace/connections/:id/test` |
| POST | `/v1/marketplace/connections/:id/oauth/start` |
| GET | `/v1/marketplace/oauth/callback` |
| POST | `/v1/marketplace/connections/:id/oauth/refresh` |
| GET | `/v1/apps/:appId/mcp-config` |
| POST | `/v1/brain/ensure` |
| GET | `/v1/brain` |
| GET | `/v1/brain/tree` |
| GET | `/v1/brain/file` |
| GET | `/v1/brain/projects` |
| POST | `/v1/brain/projects` |
| GET | `/v1/brain/projects/:slug` |
| PATCH | `/v1/brain/projects/:slug` |
| GET | `/v1/brain/logs` |
| POST | `/v1/brain/logs` |
| PUT | `/v1/brain/logs/:day` |
| GET | `/v1/brain/search` |
| GET | `/v1/brain/money` |
| POST | `/v1/brain/money` |
| GET | `/v1/brain/journal/:day` |
| GET | `/v1/brain/digests` |
| GET | `/v1/brain/digests/:day` |
| POST | `/v1/brain/events` |
| POST | `/v1/brain/reindex` |

`PUT /v1/brain/logs/:day` always returns **409** `append_only`. Daily files cannot be rewritten through the API.

Internal (gateway secret, not a user session):

| Method | Path |
|---|---|
| POST | `/internal/brain/digest/run` |

Launcher (session cookie or DevSpace bearer token, `devboxEnabled` required). The handoff consume route takes a one-time `dsh_` ticket, not a user session.

| Method | Path |
|---|---|
| GET | `/v1/launcher/apps` |
| GET | `/v1/launcher/apps/:appId` |
| POST | `/v1/launcher/apps/:appId/start` |
| POST | `/v1/launcher/apps/:appId/stop` |
| POST | `/v1/launcher/apps/:appId/touch` |
| POST | `/v1/launcher/apps/:appId/open` |
| POST | `/v1/launcher/apps/:appId/handoff` |
| GET | `/v1/launcher/apps/:appId/health` |
| GET | `/v1/launcher/apps/:appId/logs` |
| GET | `/v1/launcher/apps/:appId/metrics` |
| GET | `/v1/launcher/apps/:appId/events` |
| POST | `/internal/launcher/handoff/consume` |

Studio (session cookie or DevSpace bearer token, `devboxEnabled` required). Stream GET uses the short-lived ticket as the credential.

| Method | Path |
|---|---|
| GET | `/v1/studio/jobs` |
| GET | `/v1/studio/jobs/:jobId` |
| POST | `/v1/studio/jobs/:jobId/cancel` |
| POST | `/v1/studio/stream-ticket` |
| GET | `/v1/studio/stream/:ticket` |
| GET | `/v1/studio/file-meta` |
| GET | `/v1/studio/probe` |
| GET | `/v1/studio/spreadsheet` |
| GET | `/v1/studio/report` |
| GET | `/v1/studio/video` |
| POST | `/v1/studio/video` |
| GET | `/v1/studio/video/:id` |
| PATCH | `/v1/studio/video/:id` |
| POST | `/v1/studio/video/:id/overlay` |
| POST | `/v1/studio/video/:id/audio` |
| POST | `/v1/studio/video/:id/captions` |
| POST | `/v1/studio/video/:id/preview` |
| POST | `/v1/studio/video/:id/render` |
| POST | `/v1/studio/video/:id/restore` |
| GET | `/v1/studio/presentations` |
| POST | `/v1/studio/presentations` |
| GET | `/v1/studio/presentations/:id` |
| PATCH | `/v1/studio/presentations/:id` |
| POST | `/v1/studio/presentations/:id/theme` |
| POST | `/v1/studio/presentations/import` |
| POST | `/v1/studio/presentations/:id/export` |
| GET | `/v1/studio/presentations/:id/manifest` |
| GET | `/v1/studio/presentations/:id/thumbnails/:slideId` |
| GET | `/v1/studio/finance/actuals` |
| GET | `/v1/studio/finance/models` |
| POST | `/v1/studio/finance/models` |
| GET | `/v1/studio/finance/models/:id` |
| PATCH | `/v1/studio/finance/models/:id` |
| POST | `/v1/studio/finance/models/:id/compare` |
| POST | `/v1/studio/finance/models/:id/export` |
| POST | `/v1/studio/finance/import/preview` |
| POST | `/v1/studio/finance/commit` |
| POST | `/v1/studio/finance/invoices` |
| POST | `/v1/studio/finance/invoices/:id/transition` |
| GET | `/v1/studio/documents` |
| POST | `/v1/studio/documents` |
| GET | `/v1/studio/documents/:id` |
| POST | `/v1/studio/documents/:id/export` |
| POST | `/v1/studio/documents/merge` |
| POST | `/v1/studio/documents/split` |
| POST | `/v1/studio/documents/extract-text` |
| POST | `/v1/studio/documents/extract-pages` |
| POST | `/v1/studio/documents/thumbnails` |
| POST | `/v1/studio/documents/ocr` |
| GET | `/v1/studio/diagrams` |
| POST | `/v1/studio/diagrams` |
| GET | `/v1/studio/diagrams/:id` |
| POST | `/v1/studio/diagrams/validate` |
| POST | `/v1/studio/diagrams/:id/render` |
| POST | `/v1/studio/diagrams/from-data` |
| POST | `/v1/studio/data/inspect` |
| POST | `/v1/studio/data/query` |
| POST | `/v1/studio/data/summarise` |
| POST | `/v1/studio/data/chart-spec` |
| POST | `/v1/studio/data/export` |
| GET | `/v1/studio/images/info` |
| POST | `/v1/studio/images/transform` |
| POST | `/v1/studio/images/strip-meta` |
| POST | `/v1/studio/images/remove-bg` |
| GET | `/v1/studio/audio/probe` |
| POST | `/v1/studio/audio/trim` |
| POST | `/v1/studio/audio/concat` |
| POST | `/v1/studio/audio/normalise` |
| POST | `/v1/studio/audio/convert` |
| POST | `/v1/studio/audio/waveform` |
| POST | `/v1/studio/audio/transcribe` |
| POST | `/v1/studio/audio/captions` |

Internal studio (gateway secret):

| Method | Path |
|---|---|
| POST | `/internal/studio/jobs/dispatch` |
| POST | `/internal/studio/jobs/reap` |

## Disable behaviour

Disabling a user deletes their sessions and revokes their DevSpace tokens in the same request. The API, Go proxy, and MCP kit all reject the next request. An AI stream that already started is re-checked every 2 seconds and cancelled if the token is no longer allowed. An MCP call already in progress finishes; the next call fails.

## GitHub

GitHub sign-in works only when all of these are true:

- GitHub is enabled for that user
- GitHub returns a **verified** email
- that email is registered on the user

The owner must provide `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. The callback URL is `{BETTER_AUTH_URL}/v1/auth/github/callback`. Start sets an HttpOnly `devspace.oauth_state` cookie, and the callback succeeds only in the browser that started sign-in. Tests use a local fake GitHub.

## AI proxy

The proxy forwards only `POST /anthropic/v1/messages` and `POST /codex/v1/responses`. Other paths under those prefixes, including management routes, return `404`. Encoded or dotted paths are rejected. The requested model must belong to the provider being charged: Claude models on `/anthropic`, and Codex, GPT, or o-series models on `/codex`. The token is checked before the body is read. Bodies up to 32 MB are accepted. A larger body returns `413` with `request_too_large`. After the token check, at most `AI_PROXY_MAX_INFLIGHT_PER_USER` requests per user (default 2) and `AI_PROXY_MAX_INFLIGHT` requests in total (default 64) may be in progress. A further request gets `429` with `in_flight_limit`. The proxy discards that request body and does not keep it.

Before forwarding, the proxy estimates input tokens as `ceil(request bytes / 3)` and refuses the request with `allowance_exhausted` when that estimate does not fit. Claude `max_tokens` is lowered to the units left after that estimate and reserved. Codex requests keep `max_output_tokens` only when the client sent it; the proxy does not add that field, because Codex CLI omits it and the ChatGPT Codex backend rejects it. When no output limit is present, the proxy counts generated text as the reply streams and ends the reply with `allowance_exhausted` when the allowance is reached. Once the provider reports usage, that reported total is the count. Several requests for the same user and provider run in parallel while remaining units cover those reservations. Reservations are refreshed while a stream is open, and a silent upstream is cancelled after `AI_PROXY_REQUEST_TIMEOUT` (default 10 minutes). Usage is read as the stream passes. If the client disconnects, or the stream ends before final usage arrives, the request is settled from an estimate of the bytes sent and received and the usage row is marked estimated. Compressed upstream replies are decoded as they stream and stopped at 32 MB unpacked. An abusive reply is not charged from its unpacked size. If a reply reports more tokens than were reserved, the proxy reserves the extra when it fits and otherwise ends the reply with `allowance_exhausted`. Charged usage stays within the allowance. When the provider reports no usage, the charge uses `ceil(request bytes / 3)` plus `ceil(received bytes / 4)`, which can be lower than the provider's own token count.
