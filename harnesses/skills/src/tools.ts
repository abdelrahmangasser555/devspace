import { z, type McpServer } from "@devspace/mcp-kit";
import { callSkillsApi, toolText } from "./api.js";

export function registerTools(server: McpServer, userId: string, token = "") {
  const run = async (path: string, options?: { method?: string; body?: unknown }) =>
    toolText(await callSkillsApi(token, path, options));

  server.tool("skills_list", "List public skills in the DevSpace catalogue.", {}, async () =>
    run("/v1/skills/catalogue"),
  );

  server.tool(
    "skills_search",
    "Search the public skills catalogue.",
    { q: z.string(), category: z.string().optional() },
    async ({ q, category }) => {
      const params = new URLSearchParams({ q });
      if (category) params.set("category", category);
      return run(`/v1/skills/catalogue?${params.toString()}`);
    },
  );

  server.tool(
    "skills_get",
    "Read catalogue metadata for one skill.",
    { id: z.string() },
    async ({ id }) => run(`/v1/skills/catalogue/${encodeURIComponent(id)}`),
  );

  server.tool(
    "skills_read",
    "Read the full body of a skill the caller can see.",
    { id: z.string() },
    async ({ id }) => run(`/v1/skills/catalogue/${encodeURIComponent(id)}`),
  );

  server.tool(
    "skills_install",
    "Install a catalogue skill into the caller's workspace folder.",
    { id: z.string() },
    async ({ id }) => run(`/v1/skills/catalogue/${encodeURIComponent(id)}/install`, { method: "POST" }),
  );

  server.tool(
    "skills_uninstall",
    "Remove an installed skill from the caller's workspace folder.",
    { slug: z.string() },
    async ({ slug }) => run(`/v1/skills/installed/${encodeURIComponent(slug)}`, { method: "DELETE" }),
  );

  void userId;
}

export const TOOL_EXAMPLES: Record<string, Record<string, string>> = {
  skills_list: {},
  skills_search: { q: "review" },
  skills_get: { id: "code-review" },
  skills_read: { id: "code-review" },
  skills_install: { id: "code-review" },
  skills_uninstall: { slug: "code-review" },
};
