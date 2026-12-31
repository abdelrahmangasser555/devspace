import { loadManifest, repoRootFrom, startHarnessHttpServer } from "@devspace/mcp-kit";
import { registerTools } from "./tools.js";

const root = repoRootFrom(import.meta.url);
const manifest = loadManifest(root, "harnesses/documents");
const port = Number(process.env.MCP_HARNESS_PORT ?? 3109);

startHarnessHttpServer({
  name: "devspace-documents",
  version: manifest.version,
  port,
  service: "harness-documents",
  register: registerTools,
});
