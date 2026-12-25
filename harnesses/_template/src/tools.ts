import type { McpServer } from "@devspace/mcp-kit";

export function registerTools(server: McpServer, userId: string) {
  server.tool("ping", "Return pong if the DevSpace token is valid.", {}, async () => ({
    content: [{ type: "text", text: `pong:${userId}` }],
  }));
}

export const TOOL_EXAMPLES: Record<string, Record<string, string>> = {
  ping: {},
};
