---
name: create-harness
description: Create a new DevSpace harness from the template, register it, and prove its MCP tools. Use when adding a harness or tool server.
---

# Create a harness

A harness is a versioned MCP server. Apps must not change when a harness is added.

## Steps

1. Pick an id: lowercase letters, digits, hyphens. Example: `docs-search`.
2. From the repo root run:

   ```bash
   pnpm harness:create docs-search "Docs Search"
   ```

3. Open `harnesses/docs-search/manifest.json`. Set `name`, `features`, the MCP `tools` each feature provides, `requiredPermissions`, and `minPlatformVersion`.
4. Implement the tools in `harnesses/docs-search/src/tools.ts`. Export `TOOL_EXAMPLES` with a safe example argument object for every tool.
5. Add tests in `harnesses/docs-search/tests/` that name every tool as a string, for example `"ping"`. `pnpm harness:check` looks for those names in the test files.
6. Write `harnesses/docs-search/releases/0.1.0.md` with a `## Features` list that matches the manifest.
7. Confirm `harnesses/registry.json` has the new entry, port, version `0.1.0`, and `previousVersion: null`.
8. Add `harnesses/docs-search` to the map in the root `AGENTS.md`. `pnpm lint` fails when a harness folder is missing from that map.
9. Run `pnpm install` so the new workspace package is linked. `harnesses/_template` is not a workspace package; the copied folder is. Then:

   ```bash
   pnpm harness:check
   pnpm mcp:config
   ```

10. Start the local stack if it is not running (`pnpm dev`). Issue a DevSpace token, then:

   ```bash
   DEVSPACE_TOKEN=dsp_... pnpm harness:check
   DEVSPACE_TOKEN=dsp_... pnpm harness:connect
   ```

11. Do not edit `apps/` to wire the harness. The registry and the MCP gateway connect it. The harness checks tokens through `API_URL` and must not receive `DATABASE_URL`.

## Done when

- The harness is in the registry.
- Every feature has at least one MCP tool.
- Every declared tool is on the running server and has a test.
- The connect test lists and calls every tool with a DevSpace token.
