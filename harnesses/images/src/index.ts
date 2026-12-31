import { loadManifest, repoRootFrom, startHarnessHttpServer } from "@devspace/mcp-kit";
import { registerTools } from "./tools.js";

const root = repoRootFrom(import.meta.url);
const manifest = loadManifest(root, "harnesses/images");
const port = Number(process.env.MCP_HARNESS_PORT ?? 3112);

startHarnessHttpServer({
  name: "devspace-images",
  version: manifest.version,
  port,
  service: "harness-images",
  register: registerTools,
});
