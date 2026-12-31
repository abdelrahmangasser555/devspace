# Skills kit

UI-free skill conversion, zip safety, workspace adapters, and the curated catalogue markdown.

The API is the only service that writes a user's folder. This package must not import `@devspace/db`, `pg`, Fastify, or React.

Canonical on-disk layout: `/workspaces/.devspace/skills/<slug>/SKILL.md`. Consumers see that folder through install-time relative symlinks (and one generated `.cursor/rules/<slug>.mdc`). There is no watcher.
