import assert from "node:assert/strict";
import test from "node:test";
import { buildGateway, gatewayName } from "./index.js";

test("gateway skeleton answers health", async () => {
  const app = await buildGateway();
  const response = await app.inject({ method: "GET", url: "/health" });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().service, gatewayName());
  await app.close();
});
