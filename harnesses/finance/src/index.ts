import { loadManifest, repoRootFrom, startHarnessHttpServer } from "@devspace/mcp-kit";
import { registerTools } from "./tools.js";

const root = repoRootFrom(import.meta.url);
const manifest = loadManifest(root, "harnesses/finance");
const port = Number(process.env.MCP_HARNESS_PORT ?? 3108);

startHarnessHttpServer({
  name: "devspace-finance",
  version: manifest.version,
  port,
  service: "harness-finance",
  register: registerTools,
});
