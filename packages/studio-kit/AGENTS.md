# Studio kit

UI-free engines for video timelines, presentation decks, finance models, path confinement, zip-bomb guards, and the on-demand render worker CLI.

The API is the only service that writes a user's folder. This package must not import `@devspace/db`, `pg`, Fastify, or React. Harnesses must not import this package either — they call the API.

Canonical on-disk layout: `/workspaces/<project>/studio/<kind>/<slug>/` or `/workspaces/.devspace/studio/<kind>/<slug>/`. Players may open any workspace file; `artifact.json` is not required.
