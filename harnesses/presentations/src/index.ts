import { loadManifest, repoRootFrom, startHarnessHttpServer } from "@devspace/mcp-kit";
import { registerTools } from "./tools.js";

const root = repoRootFrom(import.meta.url);
const manifest = loadManifest(root, "harnesses/presentations");
const port = Number(process.env.MCP_HARNESS_PORT ?? 3107);

startHarnessHttpServer({
  name: "devspace-presentations",
  version: manifest.version,
  port,
  service: "harness-presentations",
  register: registerTools,
});
