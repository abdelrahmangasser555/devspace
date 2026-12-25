import { assertProductionSecrets } from "./connections-crypto.js";
import { env } from "./env.js";
import { buildApp } from "./app.js";

assertProductionSecrets();
const { app } = await buildApp();
await app.listen({ port: env.port, host: "0.0.0.0" });
