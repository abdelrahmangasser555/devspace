import { loadManifest, repoRootFrom, startHarnessHttpServer } from "@devspace/mcp-kit";
import { registerTools } from "./tools.js";

const root = repoRootFrom(import.meta.url);
const manifest = loadManifest(root, "harnesses/brain");
const port = Number(process.env.MCP_HARNESS_PORT ?? 3105);

startHarnessHttpServer({
  name: "devspace-brain",
  version: manifest.version,
  port,
  service: "harness-brain",
  register: registerTools,
});
