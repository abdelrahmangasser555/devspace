import http from "node:http";

const port = Number(process.env.MOCK_CLIPROXY_PORT ?? 8317);
const expectedKey = process.env.CLIPROXY_API_KEY ?? "local-cliproxy-dev-key";
const upstreamSecret = process.env.MOCK_UPSTREAM_SECRET ?? "mock-pooled-oauth-token-do-not-leak";
const upstreamEmail = process.env.MOCK_UPSTREAM_EMAIL ?? "pooled-account@example.invalid";

function unauthorized(res: http.ServerResponse) {
  res.writeHead(401, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "invalid api key" }));
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function authorized(req: http.IncomingMessage): boolean {
  const auth = req.headers.authorization ?? "";
  const key = req.headers["x-api-key"];
  return auth === `Bearer ${expectedKey}` || key === expectedKey;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  if (url.pathname === "/health" || url.pathname === "/ready") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "mock-cliproxy" }));
    return;
  }
  if (url.pathname === "/metrics") {
    res.writeHead(200, { "content-type": "text/plain; version=0.0.4" });
    res.end("# TYPE devspace_http_inflight gauge\ndevspace_http_inflight 0\n");
    return;
  }
  if (!authorized(req)) {
    unauthorized(res);
    return;
  }

  // These headers simulate pooled credentials that must never reach the client.
  const leakHeaders = {
    "x-upstream-account": upstreamSecret,
    "x-upstream-email": upstreamEmail,
    "x-cliproxy-account": upstreamEmail,
  };

  if (req.method === "GET" && (url.pathname === "/v1/models" || url.pathname === "/models")) {
    res.writeHead(200, { "content-type": "application/json", ...leakHeaders });
    res.end(JSON.stringify({ data: [{ id: "mock-model", object: "model" }] }));
    return;
  }

  const body = await readBody(req);
  let stream = true;
  try {
    const parsed = JSON.parse(body || "{}") as { stream?: boolean };
    if (parsed.stream === false) stream = false;
  } catch {
    stream = true;
  }

  if (req.method === "POST" && (url.pathname === "/v1/messages" || url.pathname === "/messages")) {
    if (!stream) {
      res.writeHead(200, { "content-type": "application/json", ...leakHeaders });
      res.end(
        JSON.stringify({
          id: "msg_mock",
          type: "message",
          role: "assistant",
          content: [{ type: "text", text: "Mock Claude says hello from DevSpace." }],
          usage: { input_tokens: 12, output_tokens: 8 },
        }),
      );
      return;
    }
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      ...leakHeaders,
    });
    const events = [
      ["message_start", { type: "message_start", message: { id: "msg_mock", role: "assistant", content: [], usage: { input_tokens: 12, output_tokens: 0 } } }],
      ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
      ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Mock Claude " } }],
      ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "says hello from DevSpace." } }],
      ["content_block_stop", { type: "content_block_stop", index: 0 }],
      ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 8 } }],
      ["message_stop", { type: "message_stop" }],
    ] as const;
    for (const [event, data] of events) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
    res.end();
    return;
  }

  if (req.method === "POST" && (url.pathname === "/v1/chat/completions" || url.pathname === "/chat/completions")) {
    if (!stream) {
      res.writeHead(200, { "content-type": "application/json", ...leakHeaders });
      res.end(
        JSON.stringify({
          id: "chat_mock",
          object: "chat.completion",
          choices: [{ message: { role: "assistant", content: "Mock Grok says hello from DevSpace." } }],
          usage: { prompt_tokens: 10, completion_tokens: 9 },
        }),
      );
      return;
    }
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      ...leakHeaders,
    });
    res.write(
      `data: ${JSON.stringify({ id: "chat_mock", object: "chat.completion.chunk", choices: [{ delta: { content: "Mock Grok " } }] })}\n\n`,
    );
    res.write(
      `data: ${JSON.stringify({ id: "chat_mock", object: "chat.completion.chunk", choices: [{ delta: { content: "says hello from DevSpace." } }], usage: { prompt_tokens: 10, completion_tokens: 9 } })}\n\n`,
    );
    res.write("data: [DONE]\n\n");
    res.end();
    return;
  }

  if (req.method === "POST" && (url.pathname === "/v1/responses" || url.pathname === "/responses")) {
    if (!stream) {
      res.writeHead(200, { "content-type": "application/json", ...leakHeaders });
      res.end(
        JSON.stringify({
          id: "resp_mock",
          object: "response",
          output: [{ type: "message", content: [{ type: "output_text", text: "Mock Codex says hello from DevSpace." }] }],
          usage: { input_tokens: 10, output_tokens: 9 },
        }),
      );
      return;
    }
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      ...leakHeaders,
    });
    res.write(`event: response.created\ndata: ${JSON.stringify({ type: "response.created", response: { id: "resp_mock" } })}\n\n`);
    res.write(
      `event: response.output_text.delta\ndata: ${JSON.stringify({ type: "response.output_text.delta", delta: "Mock Codex says hello from DevSpace." })}\n\n`,
    );
    res.write(
      `event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: { id: "resp_mock", usage: { input_tokens: 10, output_tokens: 9 } } })}\n\n`,
    );
    res.end();
    return;
  }

  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: `no mock route for ${req.method} ${url.pathname}` }));
});

server.listen(port, "0.0.0.0", () => {
  console.log(`mock CLIProxyAPI listening on :${port}`);
});
