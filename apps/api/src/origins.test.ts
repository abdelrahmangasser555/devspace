import assert from "node:assert/strict";
import test from "node:test";
import { localAppOrigins } from "./origins.js";

test("browser Dev Box and Admin Vite ports are trusted CORS origins", () => {
  const origins = localAppOrigins("http://127.0.0.1:3002", "http://127.0.0.1:3003");
  assert.ok(origins.includes("http://127.0.0.1:1421"));
  assert.ok(origins.includes("http://127.0.0.1:1420"));
  assert.equal(origins.length, new Set(origins).size);
});
