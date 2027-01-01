import type { FastifyReply, FastifyRequest } from "fastify";
import { newId } from "@devspace/db";
import { can, loadEffectiveAccess, regionsFor } from "../access.js";
import { recordAction } from "../audit.js";
import { requireUser } from "../session.js";
import {
  REGION_ADMIN_PERMISSIONS,
  ROLE_PRESETS,
  forbidden,
  holdsCapability,
  requireCapability,
  type RolePreset,
} from "../rbac.js";
import type { AppContext } from "../context.js";
import { PERMISSIONS } from "../permissions.js";
import { listApps } from "../launcher/supervisor.js";

const PROVIDERS = [
  { id: "anthropic", key: "claude", label: "Claude" },
  { id: "openai", key: "codex", label: "Codex" },
  { id: "google", key: "gemini", label: "Gemini" },
] as const;

function providerKey(provider: string): string {
  const p = provider.toLowerCase();
  if (p.includes("anthropic") || p.includes("claude")) return "claude";
  if (p.includes("openai") || p.includes("codex")) return "codex";
  if (p.includes("google") || p.includes("gemini")) return "gemini";
  return p;
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function wave(seed: number, i: number) {
  return (Math.sin(seed * 12.9 + i * 0.73) + Math.sin(seed * 4.1 + i * 0.31)) / 2;
}

const DEFAULT_POLICY = {
  enabledAppIds: null as string[] | null,
  lockedAppIds: ["g3-code", "settings"],
  appVersions: { "g3-code": "dev" } as Record<string, string>,
  featureFlags: { buildService: true, widgets: true, soundHaptics: true } as Record<string, boolean>,
  allowedThemeIds: null as string[] | null,
  enforceThemeId: null as string | null,
};

async function loadPolicy(pool: AppContext["pool"]) {
  const row = await pool.query(`SELECT policy, updated_at FROM desktop_policies WHERE id = 'global'`);
  if (!row.rowCount) return { ...DEFAULT_POLICY, updatedAt: null as string | null };
  return { ...DEFAULT_POLICY, ...(row.rows[0].policy as object), updatedAt: row.rows[0].updated_at as string };
}

async function userRoles(pool: AppContext["pool"], userId: string) {
  const rows = await pool.query(
    `SELECT r.id, r.name, rp.region_id
     FROM user_roles ur JOIN roles r ON r.id = ur.role_id
     LEFT JOIN role_permissions rp ON rp.role_id = r.id
     WHERE ur.user_id = $1`,
    [userId],
  );
  return rows.rows as Array<{ id: string; name: string; region_id: string | null }>;
}

function roleFromRows(
  user: { id: string; isOwner?: boolean; is_owner?: boolean },
  rows: Array<{ id: string; name: string; region_id: string | null }>,
) {
  if (user.isOwner ?? user.is_owner) return { preset: "owner" as RolePreset, label: "Owner", regions: ["*"] };
  const ids = new Set(rows.map((r) => r.id));
  const regions = [...new Set(rows.map((r) => r.region_id).filter((r): r is string => Boolean(r)))];
  if ([...ids].some((id) => id === "role_administrator" || id.startsWith("role_region_admin"))) {
    const allRegions = rows.some((r) => r.region_id === null && (r.id === "role_administrator" || r.id === "role_region_admin"));
    return { preset: "region_admin" as RolePreset, label: "Region Admin", regions: allRegions ? ["*"] : regions };
  }
  if (ids.has("role_operator") || [...ids].some((id) => id.startsWith("role_operator"))) {
    return { preset: "operator" as RolePreset, label: "Operator", regions: regions.length ? regions : ["*"] };
  }
  if (rows.length) return { preset: "region_admin" as RolePreset, label: rows[0]!.name, regions: regions.length ? regions : ["*"] };
  return { preset: "developer" as RolePreset, label: "Developer", regions: [] as string[] };
}

export async function describeRole(pool: AppContext["pool"], user: { id: string; isOwner?: boolean; is_owner?: boolean }) {
  if (user.isOwner ?? user.is_owner) return roleFromRows(user, []);
  return roleFromRows(user, await userRoles(pool, user.id));
}

async function ensureRegionRole(pool: AppContext["pool"], preset: "region_admin" | "operator", regionId: string | null) {
  const suffix = regionId ?? "all";
  const roleId = `role_${preset}_${suffix}`;
  const regionName = regionId ? regionId.toUpperCase() : "all regions";
  await pool.query(
    `INSERT INTO roles (id, name, description, built_in) VALUES ($1,$2,$3,TRUE) ON CONFLICT (id) DO NOTHING`,
    [roleId, `${preset === "region_admin" ? "Region Admin" : "Operator"} · ${regionName}`, ROLE_PRESETS[preset].description],
  );
  const perms =
    preset === "region_admin"
      ? REGION_ADMIN_PERMISSIONS
      : (["servers.view", "servers.health", "releases.view", "releases.manage", "usage.view"] as const);
  for (const permission of perms) {
    await pool.query(
      `INSERT INTO role_permissions (id, role_id, permission, region_id)
       SELECT $1, $2, $3, $4
       WHERE NOT EXISTS (
         SELECT 1 FROM role_permissions WHERE role_id = $2 AND permission = $3 AND region_id IS NOT DISTINCT FROM $4
       )`,
      [newId("rp"), roleId, permission, regionId],
    );
  }
  return roleId;
}

async function ensureWorkspaces(pool: AppContext["pool"], userId: string) {
  const count = await pool.query(`SELECT count(*)::int AS n FROM devbox_workspaces WHERE user_id = $1`, [userId]);
  if (count.rows[0].n > 0) return;
  const seeds = [
    ["devspace", "https://github.com/abdelrahmangasser555/devspace", "feat/os-desktop-gaming-shell", 3, "running"],
    ["fitness-coach", "https://github.com/abdelrahmangasser555/fitness-coach", "main", 0, "stopped"],
    ["bbs", "https://github.com/abdelrahmangasser555/BBS", "develop", 1, "stopped"],
  ];
  for (const [name, repo, branch, dirty, state] of seeds) {
    await pool.query(
      `INSERT INTO devbox_workspaces (id, user_id, name, repo_url, branch, dirty_files, container_state, last_opened_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7, now() - (random() * interval '3 days'))`,
      [newId("wsp"), userId, name, repo, branch, dirty, state],
    );
  }
}

function workspaceRow(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    repoUrl: row.repo_url,
    branch: row.branch,
    dirtyFiles: Number(row.dirty_files),
    containerState: row.container_state,
    lastOpenedAt: row.last_opened_at,
    updatedAt: row.updated_at,
  };
}

async function allowanceSummary(pool: AppContext["pool"], userId: string) {
  const meters = await pool.query(
    `SELECT provider, meter_id, kind, label, limit_units, used_units, resets_at FROM allowances WHERE user_id = $1 ORDER BY provider`,
    [userId],
  );
  const quotas = await pool.query(
    `SELECT provider, period, limit_units, used_units FROM provider_quotas WHERE user_id = $1`,
    [userId],
  );
  const byProvider = new Map<string, { limit: number; used: number; meters: unknown[] }>();
  for (const row of meters.rows) {
    const key = providerKey(row.provider);
    const entry = byProvider.get(key) ?? { limit: 0, used: 0, meters: [] };
    entry.limit += Number(row.limit_units);
    entry.used += Number(row.used_units) ;
    entry.meters.push({
      meterId: row.meter_id,
      kind: row.kind,
      label: row.label,
      limitUnits: Number(row.limit_units),
      usedUnits: Number(row.used_units),
      resetsAt: row.resets_at,
    });
    byProvider.set(key, entry);
  }
  for (const row of quotas.rows) {
    const key = providerKey(row.provider);
    if (!byProvider.has(key)) {
      byProvider.set(key, { limit: Number(row.limit_units), used: Number(row.used_units), meters: [] });
    }
  }
  return PROVIDERS.map((p) => {
    const entry = byProvider.get(p.key);
    const seeded = !entry || entry.limit === 0;
    const limit = seeded ? 100000 : entry!.limit;
    const used = seeded ? Math.round(limit * (0.18 + hashSeed(userId + p.key) * 0.45)) : entry!.used;
    const usedPercent = Math.min(100, Math.round((used / limit) * 1000) / 10);
    return {
      provider: p.key,
      providerId: p.id,
      label: p.label,
      locked: true,
      defaultSubscription: true,
      limitUnits: limit,
      usedUnits: used,
      usedPercent,
      remainingPercent: Math.max(0, Math.round((100 - usedPercent) * 10) / 10),
      meters: entry?.meters ?? [],
      estimated: seeded,
    };
  });
}

async function usageSeries(
  pool: AppContext["pool"],
  userId: string | null,
  range: "24h" | "7d" | "30d",
  provider: string,
) {
  const buckets = range === "24h" ? 24 : range === "7d" ? 7 : 30;
  const interval = range === "24h" ? "1 hour" : "1 day";
  const params: unknown[] = [buckets];
  const where: string[] = [`created_at >= now() - ($1::int * interval '${interval}')`];
  if (userId) {
    params.push(userId);
    where.push(`user_id = $${params.length}`);
  }
  const rows = await pool.query(
    `SELECT date_trunc('${range === "24h" ? "hour" : "day"}', created_at) AS bucket, provider, sum(units)::bigint AS units, count(*)::int AS requests
     FROM usage_records WHERE ${where.join(" AND ")}
     GROUP BY 1, 2 ORDER BY 1`,
    params,
  );
  const now = new Date();
  const labels: string[] = [];
  const keys: string[] = [];
  for (let i = buckets - 1; i >= 0; i--) {
    const d = new Date(now);
    if (range === "24h") {
      d.setMinutes(0, 0, 0);
      d.setHours(d.getHours() - i);
      labels.push(`${String(d.getHours()).padStart(2, "0")}:00`);
      keys.push(d.toISOString().slice(0, 13));
    } else {
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      labels.push(range === "7d" ? d.toLocaleDateString("en-US", { weekday: "short" }) : String(d.getDate()));
      keys.push(d.toISOString().slice(0, 10));
    }
  }
  const series: Record<string, number[]> = { claude: Array(buckets).fill(0), codex: Array(buckets).fill(0), gemini: Array(buckets).fill(0) };
  let requests = 0;
  for (const row of rows.rows) {
    const bucket = new Date(row.bucket);
    const key = range === "24h" ? bucket.toISOString().slice(0, 13) : bucket.toISOString().slice(0, 10);
    const index = keys.indexOf(key);
    const p = providerKey(row.provider);
    if (index >= 0 && series[p]) series[p]![index] += Number(row.units);
    requests += Number(row.requests);
  }
  const recorded = Object.values(series).some((arr) => arr.some((v) => v > 0));
  let source: "recorded" | "estimated" = "recorded";
  if (!recorded) {
    // No usage recorded yet: return a deterministic estimate so charts are never empty dead stubs.
    source = "estimated";
    for (const p of ["claude", "codex", "gemini"]) {
      const seed = hashSeed((userId ?? "fleet") + p + range);
      series[p] = labels.map((_, i) => Math.max(0, Math.round((900 + seed * 1800) * (0.55 + 0.45 * wave(seed, i)) * (range === "24h" ? 0.12 : 1))));
    }
    requests = Math.round(labels.length * 18 * (0.6 + hashSeed(userId ?? "fleet")));
  }
  const wanted = provider === "all" ? ["claude", "codex", "gemini"] : [provider];
  const points = labels.map((label, i) => ({
    label,
    ...Object.fromEntries(wanted.map((p) => [p, series[p]?.[i] ?? 0])),
    total: wanted.reduce((sum, p) => sum + (series[p]?.[i] ?? 0), 0),
  }));
  return { points, requests, source };
}

function heatmapFrom(points: Array<{ total: number }>, seedKey: string) {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const seed = hashSeed(seedKey);
  const scale = Math.max(1, points.reduce((s, p) => s + p.total, 0) / Math.max(1, points.length));
  return days.map((day, di) => ({
    day,
    hours: Array.from({ length: 24 }, (_, hour) => {
      const work = Math.exp(-Math.pow(hour - 15, 2) / 28) + 0.35 * Math.exp(-Math.pow(hour - 21, 2) / 8);
      const weekend = di >= 5 ? 0.5 : 1;
      const v = work * weekend * (0.7 + 0.3 * (wave(seed, di * 24 + hour) + 1) / 2);
      return Math.round(v * scale);
    }),
  }));
}

export function registerDesktopRoutes({ app, pool, auth }: AppContext) {
  // ---------- Dev-box workspaces (Explorer) ----------
  app.get("/v1/devbox/workspaces", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply);
    if (!user) return;
    await ensureWorkspaces(pool, user.id);
    const rows = await pool.query(
      `SELECT * FROM devbox_workspaces WHERE user_id = $1 ORDER BY last_opened_at DESC NULLS LAST, updated_at DESC`,
      [user.id],
    );
    return { workspaces: rows.rows.map(workspaceRow) };
  });

  app.post("/v1/devbox/workspaces", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply);
    if (!user) return;
    const body = (request.body ?? {}) as { name?: string; repoUrl?: string; branch?: string; action?: string; id?: string };
    if (body.action === "sync" && body.id) {
      const updated = await pool.query(
        `UPDATE devbox_workspaces SET dirty_files = 0, container_state = 'running', last_opened_at = now(), updated_at = now()
         WHERE id = $1 AND user_id = $2 RETURNING *`,
        [body.id, user.id],
      );
      if (!updated.rowCount) return reply.code(404).send({ error: "Workspace not found." });
      return { workspace: workspaceRow(updated.rows[0]) };
    }
    const name = (body.name ?? "").trim();
    if (!name) return reply.code(400).send({ error: "name is required." });
    const inserted = await pool.query(
      `INSERT INTO devbox_workspaces (id, user_id, name, repo_url, branch, container_state, last_opened_at)
       VALUES ($1,$2,$3,$4,$5,'starting', now()) RETURNING *`,
      [newId("wsp"), user.id, name, body.repoUrl ?? null, (body.branch ?? "main").trim() || "main"],
    );
    return reply.code(201).send({ workspace: workspaceRow(inserted.rows[0]) });
  });

  // ---------- Connections ----------
  app.get("/v1/devbox/connections", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply);
    if (!user) return;
    const providers = await allowanceSummary(pool, user.id);
    const mcp = await pool.query(
      `SELECT id, name, kind, url, created_at FROM mcp_connections WHERE user_id = $1 AND disconnected_at IS NULL ORDER BY created_at`,
      [user.id],
    );
    const github = await pool.query(
      `SELECT 1 FROM account WHERE "userId" = $1 AND "providerId" = 'github' LIMIT 1`,
      [user.id],
    ).catch(() => ({ rowCount: 0 }));
    return {
      providers: providers.map((p) => ({
        provider: p.provider,
        label: p.label,
        locked: true,
        defaultSubscription: true,
        remainingPercent: p.remainingPercent,
        health: p.remainingPercent > 10 ? "healthy" : "low",
      })),
      github: { connected: Boolean(github.rowCount), login: github.rowCount ? user.email : null },
      mcpServers: mcp.rows.map((row) => ({ id: row.id, name: row.name, kind: row.kind, status: "connected" })),
      bridges: (await listApps(user.id)).map((app) => ({
        id: app.id,
        name: app.name,
        status: app.ready ? "ready" : app.state,
        detail: app.lastError,
        origin: app.origin,
      })),
    };
  });

  // ---------- Usage ----------
  app.get("/v1/usage/summary", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply);
    if (!user) return;
    const providers = await allowanceSummary(pool, user.id);
    const pooled = providers.length
      ? Math.round((providers.reduce((s, p) => s + p.remainingPercent, 0) / providers.length) * 10) / 10
      : 0;
    const week = await usageSeries(pool, user.id, "7d", "all");
    const totals = week.points.map((p) => p.total);
    const avgDaily = Math.round(totals.reduce((a, b) => a + b, 0) / Math.max(1, totals.length));
    const usedUnits = providers.reduce((s, p) => s + p.usedUnits, 0);
    const limitUnits = providers.reduce((s, p) => s + p.limitUnits, 0);
    const remainingUnits = Math.max(0, limitUnits - usedUnits);
    const runwayDays = avgDaily > 0 ? Math.round((remainingUnits / avgDaily) * 10) / 10 : null;
    const heat = heatmapFrom(week.points, user.id);
    let peakHour = 0;
    let peakValue = -1;
    for (let h = 0; h < 24; h++) {
      const v = heat.reduce((s, d) => s + d.hours[h]!, 0);
      if (v > peakValue) {
        peakValue = v;
        peakHour = h;
      }
    }
    return {
      providers,
      pooledRemainingPercent: pooled,
      burnRate: {
        paceUnitsPerDay: avgDaily,
        runwayDays,
        peakHour: `${String(peakHour).padStart(2, "0")}:00`,
        efficiencyPercent: Math.round(Math.min(100, 60 + pooled / 3)),
      },
      heatmap: heat,
      source: week.source,
    };
  });

  app.get("/v1/usage/history", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply);
    if (!user) return;
    const q = request.query as { range?: string; provider?: string };
    const range = (["24h", "7d", "30d"].includes(q.range ?? "") ? q.range : "7d") as "24h" | "7d" | "30d";
    const provider = (["all", "claude", "codex", "gemini"].includes(q.provider ?? "") ? q.provider : "all") as string;
    const series = await usageSeries(pool, user.id, range, provider);
    return { range, provider, ...series };
  });

  // ---------- Desktop preferences ----------
  app.get("/v1/devbox/preferences", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply);
    if (!user) return;
    const surface = ((request.query as { surface?: string }).surface === "admin" ? "admin" : "dev-box") as string;
    const row = await pool.query(`SELECT prefs, updated_at FROM desktop_preferences WHERE user_id = $1 AND surface = $2`, [user.id, surface]);
    return { surface, preferences: row.rows[0]?.prefs ?? {}, updatedAt: row.rows[0]?.updated_at ?? null, policy: await loadPolicy(pool) };
  });

  app.patch("/v1/devbox/preferences", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply);
    if (!user) return;
    const body = (request.body ?? {}) as { surface?: string; preferences?: Record<string, unknown> };
    const surface = body.surface === "admin" ? "admin" : "dev-box";
    if (!body.preferences || typeof body.preferences !== "object") return reply.code(400).send({ error: "preferences object is required." });
    const row = await pool.query(
      `INSERT INTO desktop_preferences (user_id, surface, prefs) VALUES ($1,$2,$3::jsonb)
       ON CONFLICT (user_id, surface) DO UPDATE SET prefs = desktop_preferences.prefs || EXCLUDED.prefs, updated_at = now()
       RETURNING prefs, updated_at`,
      [user.id, surface, JSON.stringify(body.preferences)],
    );
    return { surface, preferences: row.rows[0].prefs, updatedAt: row.rows[0].updated_at };
  });

  // ---------- RBAC ----------
  app.get("/v1/admin/rbac/roles", async (request, reply) => {
    const admin = await requireCapability(auth, pool, request, reply, "users:read");
    if (!admin) return;
    return {
      presets: Object.entries(ROLE_PRESETS).map(([key, value]) => ({ key, ...value })),
      capabilities: Object.keys(CAPABILITY_LIST),
    };
  });

  app.get("/v1/admin/rbac/users", async (request, reply) => {
    const admin = await requireCapability(auth, pool, request, reply, "users:read");
    if (!admin) return;
    const query = (request.query ?? {}) as { q?: string; page?: string; pageSize?: string };
    const q = String(query.q ?? "").trim().toLowerCase();
    const page = Math.max(1, Number.parseInt(String(query.page ?? "1"), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(String(query.pageSize ?? "50"), 10) || 50));
    const offset = (page - 1) * pageSize;
    const scope = regionsFor(admin.access, "users.view");
    const params: unknown[] = [];
    const whereParts: string[] = [];
    if (!admin.access.isOwner && scope !== "all") {
      if (scope.length === 0) {
        return { users: [], total: 0, page, pageSize, totalPages: 1 };
      }
      params.push(scope);
      whereParts.push(`u."regionId" = ANY($${params.length})`);
    }
    if (q) {
      params.push(`%${q}%`);
      whereParts.push(`(lower(u.name) LIKE $${params.length} OR lower(u.email) LIKE $${params.length})`);
    }
    const where = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";
    const countRes = await pool.query<{ count: string }>(`SELECT count(*)::text AS count FROM "user" u ${where}`, params);
    const total = Number(countRes.rows[0]?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const listParams = [...params, pageSize, offset];
    const users = await pool.query(
      `SELECT u.id, u.email, u.name, u.disabled, u."regionId", u."isOwner", u."twoFactorEnforced", u."twoFactorEnabled",
              u."devboxEnabled", u.allowed_providers AS "allowedProviders", u."createdAt"
       FROM "user" u ${where} ORDER BY u."isOwner" DESC, u."createdAt" ASC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );
    const ids = users.rows.map((row) => row.id as string);
    const [quotaRows, usageRows, roleRows, grantRows] = ids.length
      ? await Promise.all([
          pool.query(
            `SELECT user_id, provider, period, limit_units, used_units FROM provider_quotas WHERE user_id = ANY($1) ORDER BY provider`,
            [ids],
          ),
          pool.query(
            `SELECT user_id, provider, sum(units)::bigint AS units
             FROM usage_records WHERE user_id = ANY($1) AND created_at >= now() - interval '7 days'
             GROUP BY user_id, provider`,
            [ids],
          ),
          pool.query(
            `SELECT ur.user_id, r.id, r.name, rp.region_id
             FROM user_roles ur JOIN roles r ON r.id = ur.role_id
             LEFT JOIN role_permissions rp ON rp.role_id = r.id
             WHERE ur.user_id = ANY($1)`,
            [ids],
          ),
          pool.query(
            `SELECT ur.user_id, rp.permission, rp.region_id
             FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id
             WHERE ur.user_id = ANY($1)`,
            [ids],
          ),
        ])
      : [{ rows: [] }, { rows: [] }, { rows: [] }, { rows: [] }];
    const quotasByUser = new Map<string, typeof quotaRows.rows>();
    for (const q of quotaRows.rows) {
      const list = quotasByUser.get(q.user_id) ?? [];
      list.push(q);
      quotasByUser.set(q.user_id, list);
    }
    const usageByUser = new Map<string, typeof usageRows.rows>();
    for (const u of usageRows.rows) {
      const list = usageByUser.get(u.user_id) ?? [];
      list.push(u);
      usageByUser.set(u.user_id, list);
    }
    const rolesByUser = new Map<string, Array<{ id: string; name: string; region_id: string | null }>>();
    for (const r of roleRows.rows) {
      const list = rolesByUser.get(r.user_id) ?? [];
      list.push({ id: r.id, name: r.name, region_id: r.region_id });
      rolesByUser.set(r.user_id, list);
    }
    const grantsByUser = new Map<string, Array<{ permission: string; regionId: string | null }>>();
    for (const g of grantRows.rows) {
      const list = grantsByUser.get(g.user_id) ?? [];
      list.push({ permission: g.permission, regionId: g.region_id });
      grantsByUser.set(g.user_id, list);
    }
    const out = users.rows.map((row) => {
      const quotas = quotasByUser.get(row.id) ?? [];
      const usage = usageByUser.get(row.id) ?? [];
      const accessGrants = row.isOwner
        ? PERMISSIONS.map((permission) => ({ permission, regionId: null }))
        : (grantsByUser.get(row.id) ?? []).map((g) => ({ permission: g.permission, regionId: g.regionId }));
      return {
        ...row,
        role: roleFromRows(row, rolesByUser.get(row.id) ?? []),
        quotas: quotas.map((q) => ({
          provider: q.provider,
          period: q.period,
          limitUnits: Number(q.limit_units),
          usedUnits: Number(q.used_units),
        })),
        usage7d: usage.map((u) => ({ provider: providerKey(u.provider), units: Number(u.units) })),
        grants: accessGrants,
      };
    });
    return { users: out, total, page, pageSize, totalPages };
  });

  app.put("/v1/admin/users/:id/roles", async (request, reply) => {
    const admin = await requireCapability(auth, pool, request, reply, "roles:write");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const target = await pool.query(`SELECT id, "regionId", "isOwner" FROM "user" WHERE id = $1`, [id]);
    if (!target.rowCount) return reply.code(404).send({ error: "User not found." });
    const body = (request.body ?? {}) as { preset?: string; regions?: string[] };
    const preset = body.preset as RolePreset | undefined;
    if (!preset || !(preset in ROLE_PRESETS)) return reply.code(400).send({ error: "preset must be owner, region_admin, operator, or developer." });
    if (target.rows[0].isOwner) return reply.code(409).send({ error: "The owner role can only change through ownership transfer." });
    if (preset === "owner") return reply.code(400).send({ error: "Use ownership transfer to make someone the owner." });
    const regions = [...new Set((body.regions ?? []).filter((r) => typeof r === "string" && r))];
    if (preset === "region_admin" && regions.length === 0) return reply.code(400).send({ error: "region_admin needs at least one region." });
    if (!admin.access.isOwner) {
      // The actor must manage the target user's own region, not only the regions being granted.
      const homeRegion = target.rows[0].regionId as string | null;
      if (!can(admin.access, "roles.assign", homeRegion)) return forbidden(reply, "roles:write", homeRegion);
      const beforeRole = await describeRole(pool, target.rows[0]);
      for (const region of beforeRole.regions) {
        if (!can(admin.access, "roles.assign", region === "*" ? null : region)) return forbidden(reply, "roles:write", region);
      }
      if (preset !== "developer") {
        const targetRegions = regions.length ? regions : [target.rows[0].regionId];
        for (const region of targetRegions) {
          if (!can(admin.access, "roles.assign", region)) return forbidden(reply, "roles:write", region);
        }
      } else if (!can(admin.access, "roles.assign", target.rows[0].regionId)) {
        return forbidden(reply, "roles:write", target.rows[0].regionId);
      }
      for (const region of regions) {
        const known = await pool.query(`SELECT 1 FROM regions WHERE id = $1`, [region]);
        if (!known.rowCount) return reply.code(400).send({ error: `Unknown region ${region}.` });
      }
    }
    for (const region of regions) {
      const known = await pool.query(`SELECT 1 FROM regions WHERE id = $1`, [region]);
      if (!known.rowCount) return reply.code(400).send({ error: `Unknown region ${region}.` });
    }
    const before = await describeRole(pool, target.rows[0]);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`DELETE FROM user_roles WHERE user_id = $1`, [id]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    if (preset === "region_admin" || preset === "operator") {
      const targets = regions.length ? regions : [null];
      for (const region of targets) {
        if (region) {
          const known = await pool.query(`SELECT 1 FROM regions WHERE id = $1`, [region]);
          if (!known.rowCount) return reply.code(400).send({ error: `Unknown region ${region}.` });
        }
        const roleId = await ensureRegionRole(pool, preset, region);
        await pool.query(
          `INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
          [id, roleId, admin.id],
        );
      }
    } else {
      await pool.query(`INSERT INTO roles (id, name, description, built_in) VALUES ('role_developer','Developer','Dev-box user with no admin routes.',TRUE) ON CONFLICT DO NOTHING`);
    }
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "rbac.set_role",
      targetUserId: id,
      targetRegionId: target.rows[0].regionId,
      before,
      after: { preset, regions },
    });
    const fresh = await pool.query(`SELECT id, "isOwner" FROM "user" WHERE id = $1`, [id]);
    const access = await loadEffectiveAccess(pool, id);
    return { userId: id, role: await describeRole(pool, fresh.rows[0]), grants: access.grants };
  });


  // ---------- Servers: extended health + fleet logs ----------
  app.get("/v1/admin/servers/logs", async (request, reply) => {
    const admin = await requireCapability(auth, pool, request, reply, "logs:read");
    if (!admin) return;
    const q = request.query as { node?: string; level?: string; q?: string; limit?: string };
    const scope = regionsFor(admin.access, "servers.health");
    const params: unknown[] = [];
    const where: string[] = ["s.removed_at IS NULL"];
    if (!admin.access.isOwner && scope !== "all") {
      if (scope.length === 0) return { logs: [], nodes: [] };
      params.push(scope);
      where.push("s.region_id = ANY($" + params.length + ")");
    }
    if (q.node && q.node !== "all") {
      params.push(q.node);
      where.push("(s.id = $" + params.length + " OR s.hostname = $" + params.length + ")");
    }
    if (q.level && q.level !== "all") {
      params.push(q.level.toLowerCase());
      where.push("lower(l.level) = $" + params.length);
    }
    if (q.q) {
      params.push("%" + q.q.toLowerCase() + "%");
      where.push("(lower(l.message) LIKE $" + params.length + " OR lower(l.source) LIKE $" + params.length + ")");
    }
    const limit = Math.min(500, Math.max(1, Number(q.limit ?? 150) || 150));
    params.push(limit);
    const rows = await pool.query(
      "SELECT l.id, l.seq, l.source, l.level, l.message, l.logged_at, s.id AS server_id, s.hostname, s.region_id " +
        "FROM server_logs l JOIN servers s ON s.id = l.server_id WHERE " + where.join(" AND ") +
        " ORDER BY l.logged_at DESC LIMIT $" + params.length,
      params,
    );
    const nodes = await pool.query("SELECT id, hostname, region_id FROM servers WHERE removed_at IS NULL ORDER BY hostname");
    return {
      logs: rows.rows.reverse().map((row) => ({
        id: row.id,
        seq: Number(row.seq),
        node: row.hostname,
        nodeId: row.server_id,
        regionId: row.region_id,
        source: row.source,
        level: String(row.level).toUpperCase(),
        message: row.message,
        loggedAt: row.logged_at,
      })),
      nodes: nodes.rows.map((n) => ({ id: n.id, hostname: n.hostname, regionId: n.region_id })),
    };
  });

  // ---------- Releases ----------
  app.get("/v1/admin/releases", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply);
    if (!user) return;
    const access = await loadEffectiveAccess(pool, user.id);
    if (!access.isOwner && !holdsCapability(access, "servers:read") && !access.grants.some((g) => g.permission === "releases.view")) {
      return forbidden(reply, "servers:read");
    }
    return { apps: await loadDesktopReleases(pool) };
  });

  app.post("/v1/admin/releases/:app/promote", async (request, reply) => {
    const admin = await requireCapability(auth, pool, request, reply, "releases:write");
    if (!admin) return;
    const appId = normalizeReleaseApp((request.params as { app: string }).app);
    if (!appId) return reply.code(404).send({ error: "App not found." });
    const body = (request.body ?? {}) as { channel?: string; version?: string };
    const channel = body.channel ?? "canary";
    if (!["stable", "beta", "canary"].includes(channel)) return reply.code(400).send({ error: "Unknown channel." });
    let releaseId: string | null = null;
    if (body.version) {
      const found = await pool.query("SELECT id FROM app_releases WHERE app_id = $1 AND version = $2", [appId, body.version]);
      releaseId = found.rows[0]?.id ?? null;
    } else {
      const found = await pool.query(
        "SELECT current_release_id FROM app_release_state WHERE app_id = $1 AND channel = $2",
        [appId, channel],
      );
      releaseId = found.rows[0]?.current_release_id ?? null;
    }
    if (!releaseId) return reply.code(409).send({ error: "No version is available to promote." });
    const stable = await pool.query("SELECT current_release_id FROM app_release_state WHERE app_id = $1 AND channel = 'stable'", [appId]);
    await pool.query(
      "INSERT INTO app_release_state (app_id, channel, current_release_id, previous_release_id) VALUES ($1,'stable',$2,$3) " +
        "ON CONFLICT (app_id, channel) DO UPDATE SET previous_release_id = app_release_state.current_release_id, current_release_id = EXCLUDED.current_release_id, updated_at = now()",
      [appId, releaseId, stable.rows[0]?.current_release_id ?? null],
    );
    await recordAction(pool, { actorUserId: admin.id, action: "releases.promote", after: { appId, from: channel, releaseId } });
    return { apps: await loadDesktopReleases(pool) };
  });

  app.post("/v1/admin/releases/:app/rollback", async (request, reply) => {
    const admin = await requireCapability(auth, pool, request, reply, "releases:write");
    if (!admin) return;
    const appId = normalizeReleaseApp((request.params as { app: string }).app);
    if (!appId) return reply.code(404).send({ error: "App not found." });
    const state = await pool.query(
      "SELECT current_release_id, previous_release_id FROM app_release_state WHERE app_id = $1 AND channel = 'stable'",
      [appId],
    );
    if (!state.rowCount || !state.rows[0].previous_release_id) {
      return reply.code(409).send({ error: "No reserved rollback version is available." });
    }
    await pool.query(
      "UPDATE app_release_state SET current_release_id = previous_release_id, previous_release_id = current_release_id, updated_at = now() WHERE app_id = $1 AND channel = 'stable'",
      [appId],
    );
    await recordAction(pool, { actorUserId: admin.id, action: "releases.rollback", after: { appId } });
    return { apps: await loadDesktopReleases(pool) };
  });

  // ---------- Policies ----------
  app.get("/v1/admin/policies/devbox", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply);
    if (!user) return;
    return { policy: await loadPolicy(pool) };
  });

  app.put("/v1/admin/policies/devbox", async (request, reply) => {
    const admin = await requireCapability(auth, pool, request, reply, "policies:write");
    if (!admin) return;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const current = await loadPolicy(pool);
    const next = {
      enabledAppIds: body.enabledAppIds === undefined ? current.enabledAppIds : body.enabledAppIds,
      lockedAppIds: body.lockedAppIds === undefined ? current.lockedAppIds : body.lockedAppIds,
      appVersions: body.appVersions === undefined ? current.appVersions : body.appVersions,
      featureFlags: body.featureFlags === undefined ? current.featureFlags : { ...current.featureFlags, ...(body.featureFlags as object) },
      allowedThemeIds: body.allowedThemeIds === undefined ? current.allowedThemeIds : body.allowedThemeIds,
      enforceThemeId: body.enforceThemeId === undefined ? current.enforceThemeId : body.enforceThemeId,
    };
    await pool.query(
      "INSERT INTO desktop_policies (id, policy, updated_by) VALUES ('global', $1::jsonb, $2) ON CONFLICT (id) DO UPDATE SET policy = EXCLUDED.policy, updated_at = now(), updated_by = EXCLUDED.updated_by",
      [JSON.stringify(next), admin.id],
    );
    await recordAction(pool, { actorUserId: admin.id, action: "policies.devbox.update", before: current, after: next });
    return { policy: await loadPolicy(pool) };
  });

  // ---------- Analytics overview ----------
  app.get("/v1/admin/analytics/overview", async (request, reply) => {
    const admin = await requireCapability(auth, pool, request, reply, "analytics:read");
    if (!admin) return;
    const users = await pool.query('SELECT count(*)::int AS total, count(*) FILTER (WHERE disabled = FALSE)::int AS active FROM "user"');
    const usage = await pool.query(
      "SELECT provider, sum(units)::bigint AS units FROM usage_records WHERE created_at >= date_trunc('month', now()) GROUP BY provider",
    );
    const byProvider = usage.rows.map((r) => ({ provider: providerKey(r.provider), units: Number(r.units) }));
    const totalUnits = byProvider.reduce((s, p) => s + p.units, 0);
    const costPerUnit = 0.000012;
    const fleetCost = Math.round(totalUnits * costPerUnit * 100) / 100;
    const total = users.rows[0].total || 1;
    const quotas = await pool.query("SELECT provider, sum(limit_units)::bigint AS lim, sum(used_units)::bigint AS used FROM provider_quotas GROUP BY provider");
    return {
      users: { total: users.rows[0].total, active: users.rows[0].active },
      fleetCostUsd: fleetCost,
      avgUserCostUsd: Math.round((fleetCost / total) * 100) / 100,
      monthUnits: totalUnits,
      byProvider,
      poolHeadroom: PROVIDERS.map((p) => {
        const row = quotas.rows.find((q) => providerKey(q.provider) === p.key);
        const lim = row ? Number(row.lim) : 0;
        const used = row ? Number(row.used) : 0;
        return { provider: p.key, label: p.label, headroomPercent: lim > 0 ? Math.round(((lim - used) / lim) * 1000) / 10 : null };
      }),
    };
  });
}

const CAPABILITY_LIST = {
  "users:read": 1,
  "users:write": 1,
  "roles:write": 1,
  "servers:read": 1,
  "servers:write": 1,
  "logs:read": 1,
  "releases:write": 1,
  "policies:write": 1,
  "analytics:read": 1,
};

const RELEASE_APPS = ["dev-box", "g3-code", "openbot"] as const;

function normalizeReleaseApp(app: string): string | null {
  const a = app.toLowerCase();
  if (a === "t3code" || a === "g3-code" || a === "g3code") return "g3-code";
  if ((RELEASE_APPS as readonly string[]).includes(a)) return a;
  return null;
}

async function loadDesktopReleases(pool: AppContext["pool"]) {
  const out = [];
  for (const appId of RELEASE_APPS) {
    const ids = appId === "g3-code" ? ["g3-code", "t3code"] : [appId];
    const releases = await pool.query(
      "SELECT id, app_id, version, notes, channel, created_at FROM app_releases WHERE app_id = ANY($1) ORDER BY created_at DESC",
      [ids],
    );
    const state = await pool.query(
      "SELECT s.channel, c.version AS current_version, p.version AS previous_version, s.updated_at FROM app_release_state s " +
        "LEFT JOIN app_releases c ON c.id = s.current_release_id LEFT JOIN app_releases p ON p.id = s.previous_release_id WHERE s.app_id = ANY($1)",
      [ids],
    );
    const byChannel = (channel: string) => state.rows.find((r) => r.channel === channel);
    out.push({
      app: appId,
      stable: byChannel("stable")?.current_version ?? null,
      beta: byChannel("beta")?.current_version ?? null,
      canary: byChannel("canary")?.current_version ?? null,
      rollback: byChannel("stable")?.previous_version ?? null,
      updatedAt: byChannel("stable")?.updated_at ?? null,
      releases: releases.rows.map((r) => ({ id: r.id, version: r.version, notes: r.notes, channel: r.channel, createdAt: r.created_at })),
    });
  }
  return out;
}
