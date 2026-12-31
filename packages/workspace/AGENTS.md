# Workspace paths

UI-free canonical layout for a user's `/workspaces` volume. Host root is `$DEVSPACE_WORKSPACE_ROOT/<safeUserId>/workspaces`. Virtual paths always start with `/workspaces`. Hidden DevSpace dirs live under `.devspace/{skills,brain,studio,launcher}`. Project folders are siblings of `.devspace`, never nested under it.

This package must not import `@devspace/db`, `pg`, Fastify, or React. The API, launcher, studio jobs, and skills/brain kits resolve paths through this module. The doctor checks and repairs the layout; it never deletes user projects.
