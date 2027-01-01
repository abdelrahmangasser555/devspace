import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import pg from "pg";
import { newId } from "@devspace/db";
import { resetTestDatabase } from "../test-harness.js";
import {
  launcherIdleSnapshot,
  reconcileLauncherFromCluster,
  getLauncherRuntime,
  setLauncherK8sApplicator,
  setLauncherPool,
  stopLauncherSupervisor,
  type LiveLaunch,
} from "./supervisor.js";
import { setLauncherTestIdleMs } from "./apps.js";

process.env.NODE_ENV = "test";
process.env.LAUNCHER_EXECUTOR = "k8s";
process.env.LAUNCHER_IDLE_MS = "120000";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";

let TEST_DB = "";
let pool: pg.Pool;

before(async () => {
  TEST_DB = await resetTestDatabase(import.meta.url);
  pool = new pg.Pool({ connectionString: TEST_DB, max: 4 });
  setLauncherPool(pool);
});

after(async () => {
  stopLauncherSupervisor();
  setLauncherK8sApplicator(null);
  await pool.end();
});

async function insertUser(email: string): Promise<string> {
  const userId = newId("usr");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "devboxEnabled")
     VALUES ($1,$2,$3,TRUE,'developer','roushdy',TRUE)`,
    [userId, email, email],
  );
  return userId;
}

test("reconcile adopts labelled deployments, resumes idle, and scales orphans to 0", async () => {
  const userId = await insertUser("reconcile@devspace.test");
  const removed: string[] = [];
  const live: LiveLaunch[] = [
    {
      name: `ds-g3-${userId}`,
      userId,
      appId: "g3-code",
      replicas: 1,
      origin: "http://127.0.0.1:9/v1/launcher/apps/g3-code/proxy",
      probeOrigin: "http://10.43.1.2:3773",
      mcpOrigin: "http://ds-g3.svc:3103",
      g3McpToken: "mcp-from-cluster",
      ready: true,
    },
    {
      name: "ds-g3-orphan",
      userId: "usr_does_not_exist",
      appId: "g3-code",
      replicas: 1,
      ready: true,
    },
    {
      name: "ds-ob-nolabel",
      userId: "",
      appId: "unknown",
      replicas: 1,
      ready: true,
    },
  ];
  setLauncherK8sApplicator({
    apply: async () => ({ origin: "http://127.0.0.1:9", probeOrigin: "http://127.0.0.1:9" }),
    remove: async (input) => {
      removed.push(input.name || `${input.appId}:${input.userId}`);
    },
    listLive: async () => live,
  });
  setLauncherTestIdleMs(5_000);
  try {
    const result = await reconcileLauncherFromCluster();
    assert.equal(result.adopted, 1);
    assert.equal(result.scaledDown, 2);
    assert.ok(removed.includes("ds-g3-orphan"));
    assert.ok(removed.includes("ds-ob-nolabel"));
    const rt = getLauncherRuntime(userId, "g3-code");
    assert.ok(rt);
    assert.equal(rt?.state, "ready");
    assert.equal(rt?.probeOrigin, "http://10.43.1.2:3773");
    const snap = launcherIdleSnapshot();
    assert.equal(snap.running, 1);
    assert.ok(snap.timers >= 1);
  } finally {
    setLauncherTestIdleMs(null);
    stopLauncherSupervisor();
    setLauncherPool(pool);
    setLauncherK8sApplicator(null);
  }
});
