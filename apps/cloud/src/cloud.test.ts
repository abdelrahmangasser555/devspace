import assert from "node:assert/strict";
import test from "node:test";
import { buildCloud, cloudName } from "./index.js";

test("cloud skeleton answers health", async () => {
  const app = await buildCloud();
  const response = await app.inject({ method: "GET", url: "/health" });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().service, cloudName());
  await app.close();
});
