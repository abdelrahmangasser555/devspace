import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isStdioCommand, type MarketplaceTransport } from "./types.js";

export const STDIO_TIMEOUT_MS = 15_000;
export const STDIO_IDLE_MS = 5 * 60_000;
const MAX_BUFFER = 8 * 1024 * 1024;

const SECRET_ENV_DENY = /^(DSP_|DEVSPACE_TOKEN|CONNECTIONS_ENCRYPTION|GATEWAY_INTERNAL|BETTER_AUTH|DATABASE_URL|AWS_SECRET|GITHUB_CLIENT_SECRET)/i;

export type StdioLimits = {
  timeoutMs?: number;
  memoryMb?: number;
  cpuSeconds?: number;
};

export type ConfinedSpawn = {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
};

export class StdioSandboxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StdioSandboxError";
  }
}

function assertSafeArg(arg: string): void {
  if (!arg) throw new StdioSandboxError("Empty stdio argument.");
  if (/[\0\n\r]/.test(arg)) throw new StdioSandboxError("Stdio arguments must not contain control characters.");
  if (arg.startsWith("-") && (arg.includes("`") || arg.includes("$(") || arg.includes(";"))) {
    throw new StdioSandboxError("Stdio arguments look like a shell injection.");
  }
}

export function confinedEnv(input: {
  extra?: Record<string, string | undefined>;
  inherit?: string[];
}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    LANG: process.env.LANG,
    LC_ALL: process.env.LC_ALL,
    TMPDIR: os.tmpdir(),
    NODE_ENV: "production",
    npm_config_update_notifier: "false",
    NPM_CONFIG_UPDATE_NOTIFIER: "false",
  };
  for (const key of input.inherit ?? ["PATH", "HOME", "LANG"]) {
    if (process.env[key] && !SECRET_ENV_DENY.test(key)) env[key] = process.env[key];
  }
  for (const [key, value] of Object.entries(input.extra ?? {})) {
    if (!value) continue;
    if (SECRET_ENV_DENY.test(key) && !key.startsWith("AWS_") && key !== "MDB_MCP_CONNECTION_STRING" && key !== "BRAVE_API_KEY") {
      continue;
    }
    env[key] = value;
  }
  return env;
}

export function planStdioSpawn(input: {
  transport: MarketplaceTransport;
  cwd: string;
  extraEnv?: Record<string, string | undefined>;
  workspaceArg?: string;
}): ConfinedSpawn {
  const command = input.transport.command ?? "";
  if (!isStdioCommand(command)) {
    throw new StdioSandboxError(`Stdio command ${command || "(empty)"} is not allow-listed.`);
  }
  const args = [...(input.transport.args ?? [])];
  if (command === "npx" && !args.includes("-y")) args.unshift("-y");
  if (input.transport.package && command === "npx" && !args.some((arg) => arg.includes(input.transport.package!))) {
    args.push(input.transport.package);
  }
  if (input.workspaceArg) args.push(input.workspaceArg);
  for (const arg of args) assertSafeArg(arg);
  const cwd = path.resolve(input.cwd);
  if (!existsSync(cwd)) throw new StdioSandboxError("The user workspace is not mounted.");
  return {
    command,
    args,
    cwd,
    env: confinedEnv({ extra: input.extraEnv }),
  };
}

function prlimitPrefix(limits: StdioLimits): { command: string; args: string[] } | null {
  if (process.platform !== "linux") return null;
  const bin = ["/usr/bin/prlimit", "/bin/prlimit"].find((path) => existsSync(path));
  if (!bin) return null;
  return {
    command: bin,
    args: [`--as=${(limits.memoryMb ?? 2048) * 1024 * 1024}`, `--cpu=${limits.cpuSeconds ?? 30}`],
  };
}

export type JsonRpc = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string };
};

function encodeJsonRpc(message: unknown): Buffer {
  const json = JSON.stringify(message);
  return Buffer.from(`Content-Length: ${Buffer.byteLength(json, "utf8")}\r\n\r\n${json}\n`, "utf8");
}

class StdioSession {
  private child: ChildProcessWithoutNullStreams;
  private buffer = Buffer.alloc(0);
  private pending = new Map<number, { resolve: (value: JsonRpc) => void; reject: (error: Error) => void }>();
  private nextId = 1;
  private idle: ReturnType<typeof setTimeout> | null = null;
  private readonly idleMs: number;

  constructor(child: ChildProcessWithoutNullStreams, idleMs: number) {
    this.child = child;
    this.idleMs = idleMs;
    this.child.stdout.on("data", (chunk: Buffer) => this.onData(chunk));
    this.child.stderr.on("data", () => undefined);
    this.child.on("error", (error) => this.failAll(error));
    this.child.on("exit", () => this.failAll(new StdioSandboxError("The stdio MCP process exited.")));
    this.touch();
  }

  private touch() {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.kill(), this.idleMs);
  }

  private failAll(error: Error) {
    if (this.idle) {
      clearTimeout(this.idle);
      this.idle = null;
    }
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  private onData(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (this.buffer.length > MAX_BUFFER) {
      this.kill();
      this.failAll(new StdioSandboxError("Stdio MCP response exceeded the buffer limit."));
      return;
    }
    while (true) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) {
        // Some servers speak newline-delimited JSON without Content-Length.
        const nl = this.buffer.indexOf("\n");
        if (nl === -1) return;
        const line = this.buffer.subarray(0, nl).toString("utf8").trim();
        this.buffer = this.buffer.subarray(nl + 1);
        if (!line) continue;
        this.dispatchLine(line);
        continue;
      }
      const header = this.buffer.subarray(0, headerEnd).toString("utf8");
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match) {
        this.buffer = this.buffer.subarray(headerEnd + 4);
        continue;
      }
      const length = Number(match[1]);
      const start = headerEnd + 4;
      if (this.buffer.length < start + length) return;
      const json = this.buffer.subarray(start, start + length).toString("utf8");
      this.buffer = this.buffer.subarray(start + length);
      this.dispatchLine(json);
    }
  }

  private dispatchLine(line: string) {
    let parsed: JsonRpc;
    try {
      parsed = JSON.parse(line) as JsonRpc;
    } catch {
      return;
    }
    const id = typeof parsed.id === "number" ? parsed.id : Number(parsed.id);
    const pending = this.pending.get(id);
    if (pending) {
      this.pending.delete(id);
      pending.resolve(parsed);
    }
  }

  notify(method: string, params: Record<string, unknown> = {}): void {
    this.touch();
    const message = { jsonrpc: "2.0", method, params };
    this.child.stdin.write(encodeJsonRpc(message));
  }

  async rpc(method: string, params: Record<string, unknown> = {}, timeoutMs = STDIO_TIMEOUT_MS): Promise<JsonRpc> {
    this.touch();
    const id = this.nextId++;
    const message = { jsonrpc: "2.0", id, method, params };
    this.child.stdin.write(encodeJsonRpc(message));
    return await new Promise<JsonRpc>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new StdioSandboxError(`Stdio MCP ${method} timed out.`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
    });
  }

  kill() {
    if (this.idle) clearTimeout(this.idle);
    this.failAll(new StdioSandboxError("The stdio MCP process was stopped."));
    this.child.kill("SIGKILL");
  }
}

const sessions = new Map<string, StdioSession>();

export function spawnConfinedStdio(input: {
  key: string;
  plan: ConfinedSpawn;
  limits?: StdioLimits;
}): StdioSession {
  const existing = sessions.get(input.key);
  if (existing) return existing;
  const limits = input.limits ?? {};
  const prefix = prlimitPrefix(limits);
  const command = prefix ? prefix.command : input.plan.command;
  const args = prefix ? [...prefix.args, input.plan.command, ...input.plan.args] : input.plan.args;
  const child = spawn(command, args, {
    cwd: input.plan.cwd,
    env: input.plan.env,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  }) as ChildProcessWithoutNullStreams;
  const session = new StdioSession(child, STDIO_IDLE_MS);
  sessions.set(input.key, session);
  child.on("exit", () => {
    if (sessions.get(input.key) === session) sessions.delete(input.key);
  });
  return session;
}

export function killStdioSession(key: string): void {
  sessions.get(key)?.kill();
  sessions.delete(key);
}

export async function stdioToolsList(session: StdioSession): Promise<Array<{ name: string; description?: string; inputSchema?: unknown }>> {
  await session.rpc("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "devspace-gateway", version: "0.1.0" },
  });
  session.notify("notifications/initialized");
  const listed = await session.rpc("tools/list", {});
  const tools = (listed.result as { tools?: Array<{ name: string; description?: string; inputSchema?: unknown }> } | undefined)?.tools;
  return Array.isArray(tools) ? tools : [];
}

export async function stdioToolsCall(
  session: StdioSession,
  name: string,
  args: Record<string, unknown>,
): Promise<JsonRpc> {
  await session.rpc("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "devspace-gateway", version: "0.1.0" },
  }).catch(() => undefined);
  return session.rpc("tools/call", { name, arguments: args });
}
