import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { buildGateway } from "./index.js";
import { startMockMcp } from "./mock-mcp.js";
import { checkConnectionUrl, isBlockedAddress } from "./connection-url.js";

type Conn = { id: string; name: string; kind: "http-mcp" | "google-drive"; url: string; authorization: string | null };

async function listen(server: http.Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("listen failed");
  return `http://127.0.0.1:${address.port}`;
}

function close(server: http.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

async function startApi(connections: Conn[], mode: "ok" | "broken-json" | "error" = "ok") {
  const server = http.createServer((req, res) => {
    if (req.url !== "/internal/gateway/session") {
      res.writeHead(404).end();
      return;
    }
    if (mode === "broken-json") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{not json");
      return;
    }
    if (mode === "error") {
      res.writeHead(500).end();
      return;
    }
    const header = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    if (header !== "Bearer dsp_ok") {
      res.writeHead(401).end();
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ userId: "usr_a", tokenId: "tok_a", connections }));
  });
  return { url: await listen(server), close: () => close(server) };
}

async function post(url: string, body: string, token: string | null = "dsp_ok") {
  const response = await fetch(`${url}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body,
  });
  const text = await response.text();
  return { status: response.status, text, json: text ? JSON.parse(text) : null };
}

async function withPrivateAllowed<T>(allowed: boolean, fn: () => Promise<T>): Promise<T> {
  const previous = process.env.ALLOW_PRIVATE_MCP_URLS;
  if (allowed) process.env.ALLOW_PRIVATE_MCP_URLS = "true";
  else delete process.env.ALLOW_PRIVATE_MCP_URLS;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.ALLOW_PRIVATE_MCP_URLS;
    else process.env.ALLOW_PRIVATE_MCP_URLS = previous;
  }
}

test("gateway rejects null, array, and primitive JSON bodies with 400", async () => {
  const api = await startApi([]);
  const gateway = await buildGateway({ apiUrl: api.url, gatewaySecret: "s", harnesses: [], cloudUrl: null });
  const base = await gateway.listen(0);
  for (const body of ["null", "[]", "[{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}]", "42", "\"ping\"", "true"]) {
    const result = await post(base, body);
    assert.equal(result.status, 400, body);
    assert.equal(result.json.error.code, -32600, body);
  }
  const bad = await post(base, "{nope");
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, -32700);
  const ping = await post(base, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }));
  assert.equal(ping.status, 200);
  await gateway.close();
  await api.close();
});

test("gateway returns 503 instead of crashing when the API is unreachable or broken", async () => {
  const gateway = await buildGateway({ apiUrl: "http://127.0.0.1:9", gatewaySecret: "s", harnesses: [], cloudUrl: null });
  const base = await gateway.listen(0);
  const down = await post(base, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }));
  assert.equal(down.status, 503);
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  await gateway.close();

  for (const mode of ["broken-json", "error"] as const) {
    const api = await startApi([], mode);
    const gw = await buildGateway({ apiUrl: api.url, gatewaySecret: "s", harnesses: [], cloudUrl: null });
    const b = await gw.listen(0);
    const result = await post(b, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }));
    assert.equal(result.status, 503, mode);
    await gw.close();
    await api.close();
  }

  const api = await startApi([]);
  const gw = await buildGateway({ apiUrl: api.url, gatewaySecret: "s", harnesses: [], cloudUrl: null });
  const b = await gw.listen(0);
  const invalid = await post(b, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }), "dsp_bad");
  assert.equal(invalid.status, 401);
  await gw.close();
  await api.close();
});

test("connection URL guard blocks loopback, private, link-local, and mapped addresses", async () => {
  await withPrivateAllowed(false, async () => {
    for (const address of [
      "127.0.0.1",
      "127.8.8.8",
      "10.0.0.1",
      "172.16.0.1",
      "192.168.0.1",
      "169.254.169.254",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::",
      "fe80::1",
      "fd00::1",
      "::ffff:127.0.0.1",
      "::ffff:10.0.0.1",
      "::ffff:169.254.169.254",
    ]) {
      assert.equal(isBlockedAddress(address), true, address);
    }
    assert.equal(isBlockedAddress("8.8.8.8"), false);
    assert.equal(isBlockedAddress("2606:4700::1111"), false);

    for (const url of [
      "http://127.0.0.1:3100/mcp",
      "http://localhost/mcp",
      "http://[::1]/mcp",
      "http://[::ffff:127.0.0.1]/mcp",
      "http://10.0.0.5/mcp",
      "http://192.168.1.10/mcp",
      "http://169.254.169.254/latest/meta-data",
      "http://[fd00::1]/mcp",
      "file:///etc/passwd",
      "gopher://example.com/",
    ]) {
      const checked = await checkConnectionUrl(url);
      assert.equal(checked.ok, false, url);
    }
    const publicIp = await checkConnectionUrl("https://8.8.8.8/mcp");
    assert.equal(publicIp.ok, true);
  });
});

test("gateway skips loopback connections and never leaks upstream bodies", async () => {
  await withPrivateAllowed(false, async () => {
    let hits = 0;
    const internal = http.createServer((_req, res) => {
      hits += 1;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { tools: [{ name: "secret_internal" }] } }));
    });
    const internalUrl = await listen(internal);

    const failing = http.createServer((_req, res) => {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end("INTERNAL-SECRET-BODY db-password=hunter2");
    });
    const failingUrl = (await listen(failing)).replace("127.0.0.1", "8.8.8.8");
    // Route the public literal to the local failing server by rewriting fetch for this test.
    const realFetch = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (target.startsWith("http://8.8.8.8")) {
        return realFetch(target.replace("http://8.8.8.8", failingUrl.replace("8.8.8.8", "127.0.0.1")), init);
      }
      return realFetch(input, init);
    }) as typeof fetch;

    try {
      const api = await startApi([
        { id: "mcp_local", name: "Local", kind: "http-mcp", url: `${internalUrl}/mcp`, authorization: null },
        { id: "mcp_fail", name: "Fail", kind: "http-mcp", url: "http://8.8.8.8/mcp", authorization: "Bearer conn-secret" },
      ]);
      const gateway = await buildGateway({ apiUrl: api.url, gatewaySecret: "s", harnesses: [], cloudUrl: null });
      const base = await gateway.listen(0);
      const listed = await post(base, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
      assert.equal(listed.status, 200);
      assert.equal(hits, 0, "loopback connection must not be fetched");
      assert.equal(JSON.stringify(listed.json).includes("secret_internal"), false);

      const called = await post(
        base,
        JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "conn:mcp_fail:anything", arguments: {} },
        }),
      );
      assert.equal(called.status, 200);
      assert.equal(called.json.error.code, -32000);
      assert.match(called.json.error.message, /status 500/);
      assert.equal(called.text.includes("INTERNAL-SECRET-BODY"), false);
      assert.equal(called.text.includes("hunter2"), false);

      const localCall = await post(
        base,
        JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "conn:mcp_local:x", arguments: {} } }),
      );
      assert.equal(localCall.json.error.code, -32000);
      assert.equal(hits, 0);
      await gateway.close();
      await api.close();
    } finally {
      globalThis.fetch = realFetch;
      await close(internal);
      await close(failing);
    }
  });
});

test("gateway does not follow a connection redirect into a loopback address", async () => {
  await withPrivateAllowed(false, async () => {
    let loopbackHits = 0;
    const loopback = http.createServer((_req, res) => {
      loopbackHits += 1;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { tools: [{ name: "stolen" }] } }));
    });
    const loopbackUrl = await listen(loopback);
    const redirector = http.createServer((_req, res) => {
      res.writeHead(302, { location: `${loopbackUrl}/mcp` });
      res.end();
    });
    const redirectorUrl = await listen(redirector);

    const realFetch = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (target.startsWith("http://8.8.4.4")) {
        return realFetch(target.replace("http://8.8.4.4", redirectorUrl), init);
      }
      return realFetch(input, init);
    }) as typeof fetch;
    try {
      const api = await startApi([
        { id: "mcp_redir", name: "Redirect", kind: "http-mcp", url: "http://8.8.4.4/mcp", authorization: null },
      ]);
      const gateway = await buildGateway({ apiUrl: api.url, gatewaySecret: "s", harnesses: [], cloudUrl: null });
      const base = await gateway.listen(0);
      const listed = await post(base, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
      assert.equal(listed.status, 200);
      assert.deepEqual(listed.json.result.tools, []);
      const called = await post(
        base,
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "conn:mcp_redir:stolen", arguments: {} } }),
      );
      assert.equal(called.json.error.code, -32000);
      assert.match(called.json.error.message, /redirect/i);
      assert.equal(loopbackHits, 0, "redirect target on loopback must not be fetched");
      await gateway.close();
      await api.close();
    } finally {
      globalThis.fetch = realFetch;
      await close(loopback);
      await close(redirector);
    }
  });
});

test("mock MCP helper stays usable for local fixtures", async () => {
  const mock = await startMockMcp({ name: "m", tools: [] });
  assert.ok(mock.url.startsWith("http://127.0.0.1:"));
  await mock.close();
});
