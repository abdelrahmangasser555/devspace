import { z, type McpServer } from "@devspace/mcp-kit";

export function registerTools(server: McpServer, userId: string) {
  server.tool(
    "echo",
    "Echo a message back. Used to verify MCP wiring without an AI login.",
    { message: z.string() },
    async ({ message }) => ({
      content: [{ type: "text", text: `devspace:${userId}:${message}` }],
    }),
  );
  server.tool("ping", "Return pong if the DevSpace token is valid.", {}, async () => ({
    content: [{ type: "text", text: "pong" }],
  }));
}

export const TOOL_EXAMPLES: Record<string, Record<string, string>> = {
  echo: { message: "hello" },
  ping: {},
};
