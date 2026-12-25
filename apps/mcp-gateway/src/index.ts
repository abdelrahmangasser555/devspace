import Fastify from "fastify";

export function gatewayName(): string {
  return "mcp-gateway";
}

export async function buildGateway() {
  const app = Fastify({ logger: false });
  app.get("/health", async () => ({ ok: true, service: gatewayName() }));
  return app;
}

const invoked = process.argv[1]?.includes("mcp-gateway");
if (invoked && process.env.MCP_GATEWAY_START === "1") {
  const app = await buildGateway();
  const port = Number(process.env.MCP_GATEWAY_PORT ?? 3200);
  await app.listen({ host: "127.0.0.1", port });
}
