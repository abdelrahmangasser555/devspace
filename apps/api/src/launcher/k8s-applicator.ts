import {
  launcherAppName,
  type LauncherAppId,
} from "@devspace/contracts";
import { executorMode, launcherPodEnv, launcherPublicOrigin, preferredPort } from "./apps.js";
import { K8sClient, k8sConfigured, loadK8sConfig, type K8sConfig } from "./k8s-client.js";
import {
  launchAnnotations,
  launchLabels,
  launchResourceName,
  launchSecretName,
  recoverUserId,
  workspacePvcName,
} from "./k8s-names.js";
import type { K8sApplicator, LiveLaunch } from "./supervisor.js";
import { setLauncherK8sApplicator } from "./supervisor.js";

type ForkImages = {
  g3: string;
  openbot: string;
  g3Ref: string;
  openbotRef: string;
};

type PodList = {
  items?: Array<{
    status?: {
      phase?: string;
      containerStatuses?: Array<{ ready?: boolean }>;
    };
  }>;
};

type ServiceBody = {
  spec?: { clusterIP?: string; ports?: Array<{ port?: number; name?: string }> };
};

type DeploymentList = {
  items?: Array<{
    metadata?: {
      name?: string;
      labels?: Record<string, string>;
      annotations?: Record<string, string>;
    };
    spec?: {
      replicas?: number;
      template?: {
        spec?: {
          containers?: Array<{
            env?: Array<{ name: string; value?: string }>;
            ports?: Array<{ name?: string; containerPort?: number }>;
          }>;
        };
      };
    };
    status?: { readyReplicas?: number };
  }>;
};

function envFlag(name: string, fallback = ""): string {
  return process.env[name]?.trim() || fallback;
}

function useFixtureImage(): boolean {
  const flag = envFlag("LAUNCHER_K8S_USE_FIXTURE");
  return flag === "1" || flag === "true";
}

function skipWait(): boolean {
  return envFlag("LAUNCHER_K8S_SKIP_WAIT") === "1";
}

function waitMs(): number {
  const raw = Number(envFlag("LAUNCHER_K8S_WAIT_MS", "90000"));
  return Number.isFinite(raw) && raw > 0 ? raw : 90_000;
}

function storageClass(): string {
  return envFlag("LAUNCHER_STORAGE_CLASS", "devspace-workspaces");
}

function pvcSize(): string {
  return envFlag("LAUNCHER_PVC_SIZE", "4Gi");
}

function memoryRequest(appId?: LauncherAppId): string {
  if (useFixtureImage()) return envFlag("LAUNCHER_POD_MEMORY_REQUEST", "64Mi");
  if (appId === "g3-code") return envFlag("LAUNCHER_POD_MEMORY_REQUEST_G3", envFlag("LAUNCHER_POD_MEMORY_REQUEST", "256Mi"));
  if (appId === "openbot") {
    return envFlag("LAUNCHER_POD_MEMORY_REQUEST_OPENBOT", envFlag("LAUNCHER_POD_MEMORY_REQUEST", "128Mi"));
  }
  return envFlag("LAUNCHER_POD_MEMORY_REQUEST", "128Mi");
}

function memoryLimit(appId?: LauncherAppId): string {
  if (useFixtureImage()) return envFlag("LAUNCHER_POD_MEMORY_LIMIT", "384Mi");
  if (appId === "g3-code") return envFlag("LAUNCHER_POD_MEMORY_LIMIT_G3", envFlag("LAUNCHER_POD_MEMORY_LIMIT", "768Mi"));
  if (appId === "openbot") {
    return envFlag("LAUNCHER_POD_MEMORY_LIMIT_OPENBOT", envFlag("LAUNCHER_POD_MEMORY_LIMIT", "512Mi"));
  }
  return envFlag("LAUNCHER_POD_MEMORY_LIMIT", "512Mi");
}

function runtimeClass(): string | undefined {
  const value = envFlag("LAUNCHER_RUNTIME_CLASS");
  return value || undefined;
}

function internalApiUrl(): string {
  return envFlag("LAUNCHER_API_INTERNAL_URL", "http://devspace-api:3001");
}

function internalMcpUrl(): string {
  return envFlag("LAUNCHER_MCP_INTERNAL_URL", "http://devspace-mcp-gateway:3200/mcp");
}

function internalProxyUrl(): string {
  return envFlag("LAUNCHER_PROXY_INTERNAL_URL", "http://devspace-ai-proxy:8080");
}

function fixtureImage(): string {
  return envFlag(
    "LAUNCHER_FIXTURE_IMAGE",
    "ghcr.io/abdelrahmangasser555/devspace-launcher-fixture:0.1.0",
  );
}

function defaultG3Image(): string {
  return envFlag("DEVSPACE_G3_CODE_IMAGE", "ghcr.io/abdelrahmangasser555/t3code:devspace");
}

function defaultDevsistImage(): string {
  return envFlag("DEVSPACE_DEVSIST_IMAGE", "ghcr.io/abdelrahmangasser555/openbot:devspace");
}

function containerImage(appId: LauncherAppId, images: ForkImages): string {
  if (useFixtureImage()) return fixtureImage();
  return appId === "g3-code" ? images.g3 : images.openbot;
}

function containerCommand(appId: LauncherAppId): { command: string[]; args: string[]; workingDir?: string } {
  if (useFixtureImage()) {
    return { command: ["node", "/app/fixture-app.mjs"], args: [] };
  }
  if (appId === "g3-code") {
    const extra = envFlag("LAUNCHER_G3_CODE_ARGS");
    if (extra) return { command: ["sh", "-c", extra], args: [] };
    return {
      command: [
        "node",
        "--max-old-space-size=384",
        "--max-semi-space-size=8",
        "apps/server/dist/bin.mjs",
        "devspace",
        "start",
        "--subscription",
        "pooled",
        "--workspaces",
        "/workspaces",
        "--host",
        "0.0.0.0",
      ],
      args: [],
      workingDir: "/app",
    };
  }
  const extra = envFlag("LAUNCHER_DEVSIST_ARGS");
  if (extra) return { command: ["sh", "-c", extra], args: [] };
  return {
    command: ["bun", "run", "/app/serve.js"],
    args: [],
    workingDir: "/app",
  };
}

async function readForkImages(client: K8sClient): Promise<ForkImages> {
  const res = await client.get<{ data?: Record<string, string> }>(
    `/api/v1/namespaces/${client.ns()}/configmaps/devspace-fork-images`,
  );
  const data = res.body?.data ?? {};
  return {
    g3: data.G3_CODE_IMAGE || defaultG3Image(),
    openbot: data.DEVSIST_IMAGE || defaultDevsistImage(),
    g3Ref: data.G3_CODE_REF || envFlag("DEVSPACE_G3_CODE_REF"),
    openbotRef: data.DEVSIST_REF || envFlag("DEVSPACE_DEVSIST_REF"),
  };
}

async function getJson<T>(client: K8sClient, path: string): Promise<T | null> {
  const res = await client.get<T>(path);
  if (res.status === 404) return null;
  if (res.status >= 400) {
    throw new Error(`k8s GET ${path} → ${res.status}: ${res.text.slice(0, 300)}`);
  }
  return res.body;
}

async function createOrPatch(
  client: K8sClient,
  kindPath: string,
  name: string,
  body: unknown,
): Promise<void> {
  const existing = await client.get(`${kindPath}/${name}`);
  if (existing.status === 404) {
    const created = await client.post(kindPath, body);
    if (created.status === 409) {
      const patched = await client.patch(`${kindPath}/${name}`, body);
      if (patched.status >= 400) {
        throw new Error(`k8s patch ${name} → ${patched.status}: ${patched.text.slice(0, 300)}`);
      }
      return;
    }
    if (created.status >= 400) {
      throw new Error(`k8s create ${name} → ${created.status}: ${created.text.slice(0, 300)}`);
    }
    return;
  }
  if (existing.status >= 400) {
    throw new Error(`k8s get ${name} → ${existing.status}: ${existing.text.slice(0, 300)}`);
  }
  const patched = await client.patch(`${kindPath}/${name}`, body);
  if (patched.status >= 400) {
    throw new Error(`k8s patch ${name} → ${patched.status}: ${patched.text.slice(0, 300)}`);
  }
}

function mcpConfigJson(token: string): string {
  return JSON.stringify({
    mcpServers: {
      devspace: {
        url: internalMcpUrl(),
        headers: { Authorization: `Bearer ${token}` },
      },
    },
  });
}

function envList(env: Record<string, string>): Array<{ name: string; value: string }> {
  return Object.entries(env)
    .filter(([, value]) => value !== "")
    .map(([name, value]) => ({ name, value }));
}

async function ensurePvc(client: K8sClient, userId: string): Promise<string> {
  const name = workspacePvcName(userId);
  const path = `/api/v1/namespaces/${client.ns()}/persistentvolumeclaims`;
  const existing = await client.get(`${path}/${name}`);
  if (existing.status === 200) return name;
  const body = {
    apiVersion: "v1",
    kind: "PersistentVolumeClaim",
    metadata: {
      name,
      namespace: client.ns(),
      labels: {
        "app.kubernetes.io/part-of": "devspace",
        "app.kubernetes.io/component": "workspace",
        "devspace.io/user": userId.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 63),
      },
    },
    spec: {
      accessModes: ["ReadWriteOnce"],
      storageClassName: storageClass(),
      resources: { requests: { storage: pvcSize() } },
    },
  };
  const created = await client.post(path, body);
  if (created.status !== 201 && created.status !== 200 && created.status !== 409) {
    throw new Error(`k8s PVC ${name} → ${created.status}: ${created.text.slice(0, 300)}`);
  }
  return name;
}

function deploymentManifest(input: {
  name: string;
  appId: LauncherAppId;
  userId: string;
  image: string;
  port: number;
  env: Record<string, string>;
  pvc: string;
  secret: string;
}): Record<string, unknown> {
  const labels = launchLabels(input.appId, input.userId, input.name);
  const annotations = launchAnnotations(input.appId, input.userId);
  const inner = containerCommand(input.appId);
  const cmd = {
    command: [
      "sh",
      "-c",
      input.appId === "g3-code"
        ? 'if [ -f /etc/devspace/token ]; then export DEVSPACE_TOKEN="$(cat /etc/devspace/token)"; unset DEVSPACE_TOKEN_FILE; fi; exec "$@"'
        : 'if [ -f /etc/devspace/token ]; then install -m 600 /etc/devspace/token /tmp/devspace-token; export DEVSPACE_TOKEN_FILE=/tmp/devspace-token; fi; exec "$@"',
      "devspace-launch",
      ...inner.command,
      ...inner.args,
    ],
    args: [] as string[],
    workingDir: inner.workingDir,
  };
  const ports: Array<Record<string, unknown>> = [{ name: "http", containerPort: input.port }];
  if (input.appId === "g3-code") ports.push({ name: "mcp", containerPort: 3103 });
  const runtime = runtimeClass();
  return {
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: {
      name: input.name,
      namespace: "",
      labels,
      annotations,
    },
    spec: {
      replicas: 1,
      selector: { matchLabels: { "devspace.io/launch": input.name } },
      template: {
        metadata: { labels, annotations },
        spec: {
          ...(runtime ? { runtimeClassName: runtime } : {}),
          automountServiceAccountToken: false,
          securityContext: { fsGroup: 1000 },
          containers: [
            {
              name: "app",
              image: input.image,
              imagePullPolicy: "IfNotPresent",
              command: cmd.command,
              ...(cmd.args.length ? { args: cmd.args } : {}),
              ...(cmd.workingDir ? { workingDir: cmd.workingDir } : {}),
              ports,
              env: envList(input.env),
              volumeMounts: [
                { name: "workspace", mountPath: "/workspaces" },
                { name: "token", mountPath: "/etc/devspace", readOnly: true },
              ],
              readinessProbe: {
                httpGet: {
                  path: input.appId === "openbot" ? "/devspace/readiness" : "/health",
                  port: "http",
                },
                periodSeconds: 2,
                timeoutSeconds: 2,
                failureThreshold: 30,
              },
              resources: {
                requests: { cpu: "50m", memory: memoryRequest(input.appId) },
                limits: { cpu: "1", memory: memoryLimit(input.appId) },
              },
              securityContext: {
                runAsUser: 1000,
                runAsNonRoot: true,
                allowPrivilegeEscalation: false,
              },
            },
          ],
          volumes: [
            { name: "workspace", persistentVolumeClaim: { claimName: input.pvc } },
            {
              name: "token",
              secret: {
                secretName: input.secret,
                defaultMode: 0o600,
                items: [
                  { key: "token", path: "token" },
                  { key: "mcp.json", path: "mcp.json" },
                ],
              },
            },
          ],
        },
      },
    },
  };
}

function serviceManifest(input: {
  name: string;
  appId: LauncherAppId;
  userId: string;
  port: number;
}): Record<string, unknown> {
  const labels = launchLabels(input.appId, input.userId, input.name);
  const ports: Array<Record<string, unknown>> = [{ name: "http", port: input.port, targetPort: "http" }];
  if (input.appId === "g3-code") ports.push({ name: "mcp", port: 3103, targetPort: "mcp" });
  return {
    apiVersion: "v1",
    kind: "Service",
    metadata: { name: input.name, labels },
    spec: {
      selector: { "devspace.io/launch": input.name },
      ports,
    },
  };
}

async function waitUntilReady(client: K8sClient, name: string): Promise<void> {
  if (skipWait()) return;
  const deadline = Date.now() + waitMs();
  const selector = encodeURIComponent(`devspace.io/launch=${name}`);
  while (Date.now() < deadline) {
    const list = await getJson<PodList>(
      client,
      `/api/v1/namespaces/${client.ns()}/pods?labelSelector=${selector}`,
    );
    const pods = list?.items ?? [];
    const ready = pods.some((pod) => {
      const phase = pod.status?.phase;
      const containers = pod.status?.containerStatuses ?? [];
      return phase === "Running" && containers.length > 0 && containers.every((c) => c.ready);
    });
    if (ready) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`${launcherAppName(name.startsWith("ds-g3-") ? "g3-code" : "openbot")} pod did not become ready.`);
}

async function serviceProbeOrigin(client: K8sClient, name: string, port: number): Promise<string> {
  const svc = await getJson<ServiceBody>(client, `/api/v1/namespaces/${client.ns()}/services/${name}`);
  const ip = svc?.spec?.clusterIP;
  const svcPort = svc?.spec?.ports?.find((p) => p.name === "http")?.port ?? port;
  if (ip && ip !== "None") return `http://${ip}:${svcPort}`;
  return `http://${name}.${client.ns()}.svc:${port}`;
}

export function createK8sApplicator(config?: K8sConfig | null): K8sApplicator {
  const resolved = config ?? loadK8sConfig();
  if (!resolved) {
    throw new Error("Kubernetes is not configured.");
  }
  const client = new K8sClient(resolved);

  return {
    async apply(input) {
      const name = launchResourceName(input.appId, input.userId);
      const secretName = launchSecretName(input.appId, input.userId);
      const port = preferredPort(input.appId);
      const images = await readForkImages(client);
      const image = containerImage(input.appId, images);
      const publicOrigin = input.publicOrigin || launcherPublicOrigin(input.appId);
      const env = launcherPodEnv({
        userId: input.userId,
        appId: input.appId,
        origin: publicOrigin,
        port,
        tokenFile: "/etc/devspace/token",
        token: input.ticket,
        userName: input.userName,
        userEmail: input.userEmail,
        g3McpPort: input.appId === "g3-code" ? 3103 : null,
        g3McpToken: input.g3McpToken,
        bindHost: "0.0.0.0",
        providerEnv: input.providerEnv,
      });
      env.DEVSPACE_WORKSPACE_ROOT = "/workspaces";
      env.DEVSPACE_WORKSPACES_DIR = "/workspaces";
      env.DEVSPACE_API_URL = internalApiUrl();
      env.DEVSPACE_MCP_GATEWAY_URL = internalMcpUrl();
      env.DEVSPACE_AI_PROXY_URL = internalProxyUrl();
      env.DEVSPACE_MCP_CONFIG = "/etc/devspace/mcp.json";
      env.DEVSPACE_LAUNCHER_ORIGIN = publicOrigin;
      if (input.appId === "g3-code") {
        delete env.DEVSPACE_TOKEN_FILE;
        if (input.ticket?.trim()) env.DEVSPACE_TOKEN = input.ticket.trim();
      } else {
        env.DEVSPACE_TOKEN_FILE = "/tmp/devspace-token";
        delete env.DEVSPACE_TOKEN;
      }
      if (input.appId === "g3-code") {
        env.NODE_PATH = "/app/node_modules/.pnpm/node_modules";
      }
      if (input.appId === "openbot") {
        env.OPENBOT_DEVSPACE_RENDERER_DIR = envFlag(
          "OPENBOT_DEVSPACE_RENDERER_DIR",
          "/app/out/renderer",
        );
      }
      if (input.appId === "openbot" && input.g3McpToken) {
        env.DEVSPACE_G3CODE_MCP_URL = `${internalApiUrl()}/v1/devbox/apps/g3-code/mcp`;
        env.DEVSPACE_G3CODE_WAKE_URL = `${internalApiUrl()}/v1/devbox/apps/g3-code/wake`;
        env.DEVSPACE_G3CODE_MCP_TOKEN = input.g3McpToken;
      }
      const ns = client.ns();
      const pvc = await ensurePvc(client, input.userId);
      await createOrPatch(client, `/api/v1/namespaces/${ns}/secrets`, secretName, {
        apiVersion: "v1",
        kind: "Secret",
        metadata: { name: secretName, labels: launchLabels(input.appId, input.userId, name) },
        type: "Opaque",
        stringData: {
          token: input.ticket,
          "mcp.json": mcpConfigJson(input.ticket),
        },
      });
      const deployment = deploymentManifest({
        name,
        appId: input.appId,
        userId: input.userId,
        image,
        port,
        env,
        pvc,
        secret: secretName,
      });
      (deployment.metadata as { namespace: string }).namespace = ns;
      await createOrPatch(client, `/apis/apps/v1/namespaces/${ns}/deployments`, name, deployment);
      await createOrPatch(client, `/api/v1/namespaces/${ns}/services`, name, {
        ...serviceManifest({ name, appId: input.appId, userId: input.userId, port }),
        metadata: { name, namespace: ns, labels: launchLabels(input.appId, input.userId, name) },
      });
      await waitUntilReady(client, name);
      const probeOrigin = await serviceProbeOrigin(client, name, port);
      const mcpOrigin = input.appId === "g3-code" ? `http://${name}.${ns}.svc:3103` : null;
      return { origin: publicOrigin, probeOrigin, mcpOrigin, pid: null };
    },

    async remove(input) {
      const name = input.name || launchResourceName(input.appId, input.userId);
      const ns = client.ns();
      const existing = await client.get(`/apis/apps/v1/namespaces/${ns}/deployments/${name}`);
      if (existing.status === 404) return;
      const patched = await client.patch(`/apis/apps/v1/namespaces/${ns}/deployments/${name}`, {
        spec: { replicas: 0 },
      });
      if (patched.status >= 400 && patched.status !== 404) {
        throw new Error(`k8s scale 0 ${name} → ${patched.status}: ${patched.text.slice(0, 300)}`);
      }
    },

    async listLive() {
      const ns = client.ns();
      const selector = encodeURIComponent("app.kubernetes.io/component=launcher");
      const list = await getJson<DeploymentList>(
        client,
        `/apis/apps/v1/namespaces/${ns}/deployments?labelSelector=${selector}`,
      );
      const out: LiveLaunch[] = [];
      for (const item of list?.items ?? []) {
        const name = item.metadata?.name ?? "";
        if (!name) continue;
        const labels = item.metadata?.labels ?? {};
        const annotations = item.metadata?.annotations ?? {};
        const appId = annotations["devspace.io/app"] || labels["devspace.io/app"] || "";
        const userId = recoverUserId(labels["devspace.io/user"], annotations["devspace.io/user-id"]);
        const replicas = Number(item.spec?.replicas ?? 0);
        const env = item.spec?.template?.spec?.containers?.[0]?.env ?? [];
        const envOf = (key: string) => env.find((e) => e.name === key)?.value;
        const port =
          item.spec?.template?.spec?.containers?.[0]?.ports?.find((p) => p.name === "http")?.containerPort ??
          preferredPort(appId === "openbot" ? "openbot" : "g3-code");
        const probeOrigin = replicas > 0 ? await serviceProbeOrigin(client, name, port) : null;
        const g3McpToken = envOf("DEVSPACE_G3CODE_MCP_TOKEN") || envOf("DEVSPACE_MCP_TOKEN") || null;
        out.push({
          name,
          userId,
          appId,
          replicas,
          origin: launcherPublicOrigin(appId === "openbot" ? "openbot" : "g3-code"),
          probeOrigin,
          mcpOrigin: appId === "g3-code" ? `http://${name}.${ns}.svc:3103` : null,
          g3McpToken,
          ready: replicas > 0 && (item.status?.readyReplicas ?? 0) > 0,
        });
      }
      return out;
    },
  };
}

export function tryRegisterLauncherK8sApplicator(): boolean {
  if (executorMode() !== "k8s") return false;
  if (!k8sConfigured()) return false;
  setLauncherK8sApplicator(createK8sApplicator());
  return true;
}
