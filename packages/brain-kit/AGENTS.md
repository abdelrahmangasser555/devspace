# Brain kit

UI-free personal-brain layout, templates, append-only daily logs, workspace adapters, and relative-link checking.

The API is the only service that writes a user's folder. This package must not import `@devspace/db`, `pg`, Fastify, or React.

Canonical on-disk layout: `/workspaces/.devspace/brain/`. Consumers see that folder through scaffold-time relative symlinks (and one generated `.cursor/rules/devspace-brain.mdc`). There is no watcher. Daily logs are append-only.
