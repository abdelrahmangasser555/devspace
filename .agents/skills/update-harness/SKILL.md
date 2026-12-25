---
name: update-harness
description: Release a harness update with a new version, release notes, MCP tools, tests, and rollback history. Use when changing harness code or features.
---

# Update a harness

Every harness change is a release. The previous version stays recorded so a later admin rollback can name it.

## How harnesses work

- `harnesses/registry.json` is the only register. `pnpm mcp:config` builds Claude Code, Codex, Cursor, and OpenBot configs from it.
- `manifest.json` lists id, name, version, features, the MCP tools each feature provides, required permissions, and minimum platform version.
- The MCP server authenticates with a DevSpace token by calling `POST /internal/harness/token` on `apps/api`. It does not open Postgres.
- `releases/<version>.md` is the release note for that version.
- `pnpm harness:check` fails when the version changed without notes, code changed without a version change, a listed feature has no tool, or a declared tool is missing from the running server or has no test.

## Steps

1. Read the harness `manifest.json`, current `releases/` notes, and registry entry.
2. Make the code change in `harnesses/<id>/src` and tests in `harnesses/<id>/tests`. Name every tool as a string in those tests.
3. Bump `version` in `manifest.json` and `package.json` (patch for a fix, minor for a new feature).
4. If you add a feature, add it to the manifest with its MCP tools, implement those tools, and add a `TOOL_EXAMPLES` entry for each new tool.
5. Write `releases/<new-version>.md` with `## Features` listing every current feature id.
6. Update `harnesses/registry.json`:
   - set `previousVersion` to the old `currentVersion`
   - set `currentVersion` to the new version
   - append `{ "version": "<new-version>", "notes": "releases/<new-version>.md" }`
   - leave older `versions` and their notes files in place
7. Restart that harness so the running server loads the new tools. If `pnpm dev` is running, stop the old process on the harness port and start it again, or restart the stack. A live check against the old process will miss new tools.
8. Run `pnpm harness:check`. Fix every failure.
9. With the stack running and a DevSpace token:

   ```bash
   DEVSPACE_TOKEN=dsp_... pnpm harness:check
   DEVSPACE_TOKEN=dsp_... pnpm harness:connect
   ```

10. Confirm the generated configs still point at the gateway: `pnpm mcp:config`. The gateway reads the registry, so a new harness does not need a client config change.
11. Do not change any app to pick up the new version.

## Rollback

To roll back, restore the previous version's files from git, set `currentVersion` back to `previousVersion`, and keep both release notes. Do not delete old `releases/` files.

## Done when

- The new version has release notes.
- Every new feature has MCP tools reachable with a DevSpace token.
- The connect test calls every tool.
- The previous version is still recorded.
