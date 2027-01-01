import assert from "node:assert/strict";
import test from "node:test";
import { localAppOrigins, parseCorsOrigins } from "./origins.js";

test("browser Dev Box and Admin Vite ports are trusted CORS origins", () => {
  const origins = localAppOrigins("http://127.0.0.1:3002", "http://127.0.0.1:3003", []);
  assert.ok(origins.includes("http://127.0.0.1:1421"));
  assert.ok(origins.includes("http://127.0.0.1:1420"));
  assert.equal(origins.length, new Set(origins).size);
});

test("CORS_ORIGINS adds K3s Ingress hosts without duplicates", () => {
  const origins = localAppOrigins(
    "http://admin.devspace.lan",
    "http://box.devspace.lan",
    ["http://admin.devspace.lan", "http://192.168.1.10"],
  );
  assert.ok(origins.includes("http://admin.devspace.lan"));
  assert.ok(origins.includes("http://box.devspace.lan"));
  assert.ok(origins.includes("http://192.168.1.10"));
  assert.equal(origins.filter((o) => o === "http://admin.devspace.lan").length, 1);
});

test("parseCorsOrigins splits commas and whitespace", () => {
  assert.deepEqual(parseCorsOrigins("http://a.lan, http://b.lan"), ["http://a.lan", "http://b.lan"]);
  assert.deepEqual(parseCorsOrigins(""), []);
});
