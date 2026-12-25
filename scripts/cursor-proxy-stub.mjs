import http from "node:http";
import { writeFileSync } from "node:fs";

const port = Number(process.env.CURSOR_STUB_PORT ?? 8787);
const logPath = process.env.CURSOR_STUB_LOG ?? "/tmp/cursor-stub-requests.jsonl";
writeFileSync(logPath, "");

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString("utf8");
    const record = {
      time: new Date().toISOString(),
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: body.slice(0, 4000),
    };
    writeFileSync(logPath, JSON.stringify(record) + "\n", { flag: "a" });
    console.log(`${req.method} ${req.url}`);

    const url = req.url ?? "/";
    if (url.startsWith("/auth/exchange_user_api_key") || url.startsWith("/auth/poll")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ accessToken: "stub-access-token", apiKey: "stub" }));
      return;
    }
    if (url.startsWith("/v1/me")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ apiKeyName: "stub", createdAt: new Date().toISOString(), userEmail: "stub@example.invalid" }));
      return;
    }
    if (url.startsWith("/v1/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ items: [{ id: "stub-model", displayName: "Stub" }] }));
      return;
    }
    // Connect / protobuf-ish RPC: return empty JSON so the client fails in a recorded way.
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ stub: true, path: url }));
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`cursor stub listening on ${port}`);
});
