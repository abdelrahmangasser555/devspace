import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { verifyDevspaceToken } from "./index.js";

test("harness token checks go through the API and never open Postgres", async () => {
  const server = http.createServer(async (req, res) => {
    if (req.url !== "/internal/harness/token" || req.method !== "POST") {
      res.writeHead(404).end();
      return;
    }
    const header = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    if (header !== "Bearer dsp_ok") {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "invalid" }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ userId: "usr_1", tokenId: "tok_1" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("stub api failed");
  const previous = process.env.API_URL;
  process.env.API_URL = `http://127.0.0.1:${address.port}`;
  try {
    const ok = await verifyDevspaceToken("dsp_ok");
    assert.deepEqual(ok, { userId: "usr_1", tokenId: "tok_1" });
    const bad = await verifyDevspaceToken("dsp_bad");
    assert.equal(bad, null);
  } finally {
    if (previous === undefined) delete process.env.API_URL;
    else process.env.API_URL = previous;
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
