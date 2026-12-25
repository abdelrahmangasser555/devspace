import { loadManifest, repoRootFrom, startHarnessHttpServer } from "@devspace/mcp-kit";
import { registerTools } from "./tools.js";

const root = repoRootFrom(import.meta.url);
const manifest = loadManifest(root, "harnesses/test-echo");
const port = Number(process.env.MCP_HARNESS_PORT ?? 3100);

startHarnessHttpServer({
  name: "devspace-test-echo",
  version: manifest.version,
  port,
  service: "harness-test-echo",
  register: registerTools,
});
