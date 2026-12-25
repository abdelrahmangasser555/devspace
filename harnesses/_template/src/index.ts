import { loadManifest, repoRootFrom, startHarnessHttpServer } from "@devspace/mcp-kit";
import { registerTools } from "./tools.js";

const root = repoRootFrom(import.meta.url);
const manifest = loadManifest(root, "harnesses/{{id}}");
const port = Number(process.env.{{portEnv}} ?? {{port}});

startHarnessHttpServer({
  name: "devspace-{{id}}",
  version: manifest.version,
  port,
  service: "harness-{{id}}",
  register: registerTools,
});
