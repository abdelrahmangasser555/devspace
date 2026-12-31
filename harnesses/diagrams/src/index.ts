import { loadManifest, repoRootFrom, startHarnessHttpServer } from "@devspace/mcp-kit";
import { registerTools } from "./tools.js";

const root = repoRootFrom(import.meta.url);
const manifest = loadManifest(root, "harnesses/diagrams");
const port = Number(process.env.MCP_HARNESS_PORT ?? 3110);

startHarnessHttpServer({
  name: "devspace-diagrams",
  version: manifest.version,
  port,
  service: "harness-diagrams",
  register: registerTools,
});
