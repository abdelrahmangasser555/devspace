# API

`apps/api` owns sign-in, users, roles, permissions, tokens, and admin history. It is the only authority for dashboard data.

Do not put AI streaming here. That belongs in `apps/ai-proxy`. Do not put dashboard screens here.

Another change may be in progress on this folder. Prefer not to edit it unless the task is an API change. Follow `.agents/skills/add-api-endpoint/SKILL.md` when adding a route.

Permissions are checked on the server. Tokens are stored only as hashes. See `docs/api-permissions.md`.
