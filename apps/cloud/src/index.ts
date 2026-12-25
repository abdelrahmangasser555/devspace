import Fastify from "fastify";

export function cloudName(): string {
  return "cloud";
}

export async function buildCloud() {
  const app = Fastify({ logger: false });
  app.get("/health", async () => ({ ok: true, service: cloudName() }));
  return app;
}

const invoked = process.argv[1]?.includes("/cloud/");
if (invoked && process.env.CLOUD_START === "1") {
  const app = await buildCloud();
  const port = Number(process.env.CLOUD_PORT ?? 3201);
  await app.listen({ host: "127.0.0.1", port });
}
