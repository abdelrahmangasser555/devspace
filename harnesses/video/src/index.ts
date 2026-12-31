import { loadManifest, repoRootFrom, startHarnessHttpServer } from "@devspace/mcp-kit";
import { registerTools } from "./tools.js";

const root = repoRootFrom(import.meta.url);
const manifest = loadManifest(root, "harnesses/video");
const port = Number(process.env.MCP_HARNESS_PORT ?? 3106);

startHarnessHttpServer({
  name: "devspace-video",
  version: manifest.version,
  port,
  service: "harness-video",
  register: registerTools,
});
