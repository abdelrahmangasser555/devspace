# Migrations

Each file is `NNN_name.sql`. The runner applies every file that is not yet in `schema_migrations`, including a lower number that arrives after a higher number has already been applied. Gaps are allowed.

| Range | Owner |
|---|---|
| 001-003 | Already applied foundation |
| 004-009 | Reserved for PR #2 |
| 010-019 | Area (a) devbox control |
| 020-029 | Area (b) servers and observability |
| 030-039 | Area (c) connections |
| 040-049 | Desktop OS |
| 050-059 | Skills library and marketplace |
| 060-069 | Personal brain |
| 070-079 | Studio (video, presentations, finance, documents, diagrams, data, images, audio) |
| 080-089 | Native G3 Code / Devsist launcher |
| 090-099 | Platform release manifests; cluster workspace volumes, usage client labels, hot-path indexes |
| 100-109 | Shared MCP / skills marketplace |

Do not edit a file that has been applied. Add a new file in your range. Do not depend on another area's unmerged migration.
