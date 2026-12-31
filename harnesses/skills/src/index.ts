import { loadManifest, repoRootFrom, startHarnessHttpServer } from "@devspace/mcp-kit";
import { registerTools } from "./tools.js";

const root = repoRootFrom(import.meta.url);
const manifest = loadManifest(root, "harnesses/skills");
const port = Number(process.env.MCP_HARNESS_PORT ?? 3104);

startHarnessHttpServer({
  name: "devspace-skills",
  version: manifest.version,
  port,
  service: "harness-skills",
  register: registerTools,
});
