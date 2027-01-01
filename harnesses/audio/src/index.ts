import { loadManifest, repoRootFrom, startHarnessHttpServer } from "@devspace/mcp-kit";
import { registerTools } from "./tools.js";

const root = repoRootFrom(import.meta.url);
const manifest = loadManifest(root, "harnesses/audio");
const port = Number(process.env.MCP_HARNESS_PORT ?? 3113);

startHarnessHttpServer({
  name: "devspace-audio",
  version: manifest.version,
  port,
  service: "harness-audio",
  register: registerTools,
});
