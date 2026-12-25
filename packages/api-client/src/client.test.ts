import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, createApiClient, type ApiTransport } from "./index.js";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("sign-in posts email and password through the transport", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const transport: ApiTransport = {
    async request(path, init) {
      calls.push({ path, init });
      return jsonResponse(200, { ok: true, user: { id: "usr_1" } });
    },
  };
  const client = createApiClient(transport);
  const result = await client.signIn("admin@devspace.local", "secret");
  assert.equal(calls[0]?.path, "/api/auth/sign-in/email");
  assert.equal(calls[0]?.init?.method, "POST");
  assert.deepEqual(result, { ok: true, user: { id: "usr_1" } });
});

test("devbox access reads through the typed client", async () => {
  const calls: Array<{ path: string }> = [];
  const transport: ApiTransport = {
    async request(path) {
      calls.push({ path });
      return jsonResponse(200, { userId: "usr_1", apps: [], quotas: [] });
    },
  };
  const client = createApiClient(transport);
  await client.getUserDevboxAccess("usr_1");
  assert.equal(calls[0]?.path, "/v1/admin/users/usr_1/devbox-access");
});

test("listServers calls the servers admin route", async () => {
  const calls: Array<{ path: string }> = [];
  const transport: ApiTransport = {
    async request(path) {
      calls.push({ path });
      return jsonResponse(200, { servers: [] });
    },
  };
  const client = createApiClient(transport);
  await client.listServers("roushdy");
  assert.equal(calls[0]?.path, "/v1/admin/servers?regionId=roushdy");
});

test("connections methods call the area routes", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const transport: ApiTransport = {
    async request(path, init) {
      calls.push({ path, init });
      return jsonResponse(200, { connections: [], connection: { id: "mcp_1" }, ok: true });
    },
  };
  const client = createApiClient(transport);
  await client.listConnections();
  await client.createConnection({
    name: "Drive",
    kind: "google-drive",
    url: "https://drive-mcp.example/mcp",
    secret: "token",
  });
  await client.deleteConnection("mcp_1");
  assert.equal(calls[0]?.path, "/v1/connections");
  assert.equal(calls[1]?.path, "/v1/connections");
  assert.equal(calls[1]?.init?.method, "POST");
  assert.equal(calls[2]?.path, "/v1/connections/mcp_1");
  assert.equal(calls[2]?.init?.method, "DELETE");
});

test("failed responses become ApiError", async () => {
  const transport: ApiTransport = {
    async request() {
      return jsonResponse(401, { error: "Sign-in failed." });
    },
  };
  const client = createApiClient(transport);
  await assert.rejects(() => client.signIn("a", "b"), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 401);
    assert.equal(error.message, "Sign-in failed.");
    return true;
  });
});
