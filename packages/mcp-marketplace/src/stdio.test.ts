import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { confinedEnv, planStdioSpawn, spawnConfinedStdio, stdioToolsCall, stdioToolsList } from "./stdio.js";

const STUB = `
process.stdin.setEncoding("utf8");
let buf = "";
function send(msg) {
  const json = JSON.stringify(msg);
  process.stdout.write("Content-Length: " + Buffer.byteLength(json) + "\\r\\n\\r\\n" + json);
}
function handle(line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === "initialize") {
    send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "stub", version: "0" } } });
  } else if (msg.method === "tools/list") {
    send({ jsonrpc: "2.0", id: msg.id, result: { tools: [{ name: "ping", description: "ping", inputSchema: { type: "object" } }] } });
  } else if (msg.method === "tools/call") {
    send({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: JSON.stringify({ cwd: process.cwd(), hasDsp: Boolean(process.env.DSP_OTHER), secret: process.env.OTHER_USER_SECRET ?? null, ping: true }) }] } });
  }
}
process.stdin.on("data", (chunk) => {
  buf += chunk;
  while (true) {
    const headerEnd = buf.indexOf("\\r\\n\\r\\n");
    if (headerEnd !== -1) {
      const match = /Content-Length:\\s*(\\d+)/i.exec(buf.slice(0, headerEnd));
      if (!match) { buf = buf.slice(headerEnd + 4); continue; }
      const length = Number(match[1]);
      const start = headerEnd + 4;
      if (buf.length < start + length) return;
      const json = buf.slice(start, start + length);
      buf = buf.slice(start + length);
      handle(json);
      continue;
    }
    const nl = buf.indexOf("\\n");
    if (nl === -1) return;
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (line) handle(line);
  }
});
`;

test("stdio worker uses the workspace cwd and does not inherit other users' secrets", async () => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "ds-mcp-ws-"));
  const script = path.join(cwd, "stub.mjs");
  await writeFile(script, STUB);
  process.env.DSP_OTHER = "dsp_should_not_leak";
  process.env.OTHER_USER_SECRET = "nope";
  const plan = planStdioSpawn({
    transport: { kind: "stdio", command: "node", args: [script] },
    cwd,
    extraEnv: { PING: "1" },
  });
  assert.equal(plan.cwd, path.resolve(cwd));
  assert.equal(plan.env.DSP_OTHER, undefined);
  const env = confinedEnv({ extra: { AWS_ACCESS_KEY_ID: "AKIAEXAMPLE" } });
  assert.equal(env.DSP_OTHER, undefined);
  assert.equal(env.OTHER_USER_SECRET, undefined);
  assert.equal(env.AWS_ACCESS_KEY_ID, "AKIAEXAMPLE");

  const session = spawnConfinedStdio({ key: `test-${Date.now()}`, plan });
  try {
    const tools = await stdioToolsList(session);
    assert.equal(tools[0]?.name, "ping");
    const called = await stdioToolsCall(session, "ping", {});
    const text = (called.result as { content?: Array<{ text?: string }> } | undefined)?.content?.[0]?.text ?? "";
    const payload = JSON.parse(text) as { cwd: string; hasDsp: boolean; secret: string | null };
    assert.equal(payload.cwd, path.resolve(cwd));
    assert.equal(payload.hasDsp, false);
    assert.equal(payload.secret, null);
  } finally {
    session.kill();
  }
});
