import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createK8sApplicator } from "./k8s-applicator.js";
import { launchResourceName, workspacePvcName } from "./k8s-names.js";
import type { K8sConfig } from "./k8s-client.js";
import { launcherPodEnv } from "./apps.js";

type Store = Map<string, { body: Record<string, unknown> }>;

function keyOf(method: string, url: string): string {
  return `${method} ${url.split("?")[0]}`;
}

function startMockK8s(): Promise<{ url: string; store: Store; close: () => Promise<void>; replicas: () => number }> {
  const store: Store = new Map();
  let replicas = 0;
  const server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    const path = url.split("?")[0];
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c as Buffer));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let body: Record<string, unknown> = {};
      if (raw) {
        try {
          body = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          body = {};
        }
      }
      const send = (status: number, payload: unknown) => {
        res.statusCode = status;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(payload));
      };
      if (req.method === "GET" && path.endsWith("/configmaps/devspace-fork-images")) {
        return send(200, {
          data: {
            G3_CODE_IMAGE: "ghcr.io/abdelrahmangasser555/t3code:devspace",
            DEVSIST_IMAGE: "ghcr.io/abdelrahmangasser555/openbot:devspace",
            G3_CODE_REF: "abc123",
            DEVSIST_REF: "def456",
          },
        });
      }
      if (req.method === "GET" && path.includes("/pods")) {
        return send(200, {
          items:
            replicas > 0
              ? [{ status: { phase: "Running", containerStatuses: [{ ready: true }] } }]
              : [],
        });
      }
      if (req.method === "GET") {
        const hit = store.get(path);
        if (!hit) return send(404, { kind: "Status", reason: "NotFound" });
        return send(200, hit.body);
      }
      if (req.method === "POST") {
        const name = (body.metadata as { name?: string } | undefined)?.name;
        const storedPath = path.endsWith("/") ? `${path}${name}` : `${path}/${name}`;
        if (body.kind === "Deployment") {
          replicas = Number((body.spec as { replicas?: number })?.replicas ?? 1);
        }
        if (body.kind === "Service") {
          body.spec = { ...(body.spec as object), clusterIP: "10.43.9.9", ports: (body.spec as { ports?: unknown }).ports };
        }
        store.set(storedPath, { body });
        return send(201, body);
      }
      if (req.method === "PATCH" || req.method === "PUT") {
        const existing = store.get(path);
        if (!existing) return send(404, { kind: "Status", reason: "NotFound" });
        const spec = body.spec as { replicas?: number } | undefined;
        if (typeof spec?.replicas === "number") {
          replicas = spec.replicas;
          const current = existing.body as { spec?: { replicas?: number } };
          current.spec = { ...current.spec, replicas: spec.replicas };
        } else {
          store.set(path, { body: { ...existing.body, ...body } });
        }
        return send(200, store.get(path)?.body);
      }
      if (req.method === "DELETE") {
        store.delete(path);
        return send(200, { kind: "Status", status: "Success" });
      }
      send(500, { error: `unhandled ${keyOf(req.method ?? "", path)}` });
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        store,
        replicas: () => replicas,
        close: () =>
          new Promise((done, fail) => {
            server.close((err) => (err ? fail(err) : done()));
          }),
      });
    });
  });
}

let mock: Awaited<ReturnType<typeof startMockK8s>>;

before(async () => {
  process.env.LAUNCHER_K8S_SKIP_WAIT = "1";
  process.env.LAUNCHER_K8S_USE_FIXTURE = "1";
  process.env.LAUNCHER_NAMESPACE = "devspace";
  process.env.LAUNCHER_FIXTURE_IMAGE = "ghcr.io/example/fixture:test";
  mock = await startMockK8s();
});

after(async () => {
  await mock.close();
});

test("k8s applicator creates PVC, secret, deployment, service then scales to 0", async () => {
  const config: K8sConfig = { baseUrl: mock.url, token: "test", namespace: "devspace" };
  const applicator = createK8sApplicator(config);
  const userId = "usr_k8s_app";
  const applied = await applicator.apply({
    userId,
    appId: "g3-code",
    ticket: "dsh_secret_ticket",
    userName: "Ada",
    userEmail: "ada@devspace.test",
    g3McpToken: "mcp-token",
    publicOrigin: "http://api.devspace.lan/v1/launcher/apps/g3-code/proxy",
  });
  assert.equal(applied.origin, "http://api.devspace.lan/v1/launcher/apps/g3-code/proxy");
  assert.ok(applied.probeOrigin?.includes("10.43.9.9"));
  assert.equal(mock.replicas(), 1);
  const depName = launchResourceName("g3-code", userId);
  const pvcName = workspacePvcName(userId);
  assert.ok([...mock.store.keys()].some((k) => k.endsWith(`/persistentvolumeclaims/${pvcName}`)));
  assert.ok([...mock.store.keys()].some((k) => k.endsWith(`/deployments/${depName}`)));
  const secretPath = [...mock.store.keys()].find((k) => k.includes("/secrets/"));
  assert.ok(secretPath);
  const secret = mock.store.get(secretPath!)?.body as { stringData?: { token?: string } };
  assert.equal(secret.stringData?.token, "dsh_secret_ticket");
  const dep = [...mock.store.values()].find((v) => v.body.kind === "Deployment")?.body as {
    spec?: { template?: { spec?: { containers?: Array<{ env?: Array<{ name: string; value: string }>; command?: string[] }> } } };
  };
  const env = dep.spec?.template?.spec?.containers?.[0]?.env ?? [];
  assert.equal(env.find((e) => e.name === "DATABASE_URL"), undefined);
  assert.equal(env.find((e) => e.name === "BETTER_AUTH_SECRET"), undefined);
  assert.equal(env.find((e) => e.name === "HOST")?.value, "0.0.0.0");
  assert.equal(env.find((e) => e.name === "DEVSPACE_TOKEN")?.value, "dsh_secret_ticket");
  assert.equal(dep.spec?.template?.spec?.containers?.[0]?.command?.[0], "node");

  await applicator.remove({ userId, appId: "g3-code" });
  assert.equal(mock.replicas(), 0);
});

test("k8s applicator Devsist uses readiness probe path", async () => {
  const config: K8sConfig = { baseUrl: mock.url, token: "test", namespace: "devspace" };
  const applicator = createK8sApplicator(config);
  await applicator.apply({
    userId: "usr_ob",
    appId: "openbot",
    ticket: "dsh_ob",
    userName: "Ob",
    publicOrigin: "http://api.test/v1/launcher/apps/openbot/proxy",
  });
  const dep = [...mock.store.values()].find((v) => {
    const labels = (v.body.metadata as { labels?: Record<string, string> } | undefined)?.labels;
    return v.body.kind === "Deployment" && labels?.["devspace.io/app"] === "openbot";
  })?.body as {
    spec?: { template?: { spec?: { containers?: Array<{ readinessProbe?: { httpGet?: { path?: string } } }> } } };
  };
  assert.equal(dep.spec?.template?.spec?.containers?.[0]?.readinessProbe?.httpGet?.path, "/devspace/readiness");
  await applicator.remove({ userId: "usr_ob", appId: "openbot" });
});

test("launcherPodEnv does not leak API secrets", () => {
  process.env.DATABASE_URL = "postgres://secret";
  process.env.BETTER_AUTH_SECRET = "super-secret";
  const env = launcherPodEnv({
    userId: "usr_1",
    appId: "g3-code",
    origin: "http://127.0.0.1:9",
    port: 3773,
    tokenFile: "/etc/devspace/token",
    token: "dsh_x",
    bindHost: "0.0.0.0",
  });
  assert.equal(env.DATABASE_URL, undefined);
  assert.equal(env.BETTER_AUTH_SECRET, undefined);
  assert.equal(env.HOST, "0.0.0.0");
  assert.equal(env.DEVSPACE_TOKEN, "dsh_x");
});
