import { randomBytes } from "node:crypto";
import { newId, type DbPool } from "@devspace/db";
import { hashPassword } from "better-auth/crypto";

/**
 * Development / preview seed. `pnpm seed` wipes users and recreates them.
 * Each run assigns a new password per user. Seeded accounts never require 2FA.
 */
export type SeededUserLogin = {
  id: string;
  name: string;
  email: string;
  password: string;
};

type SeedUser = {
  id: string;
  name: string;
  email: string;
  region: string;
  preset: "owner" | "region_admin" | "operator" | "developer";
  regions?: string[];
  devbox: boolean;
};

const USERS: SeedUser[] = [
  { id: "usr_demo_owner", name: "Abdelrahman Gasser", email: "abdelrahman@devspace.local", region: "roushdy", preset: "owner", devbox: true },
  { id: "usr_demo_jojo", name: "Jojo", email: "jojo@devspace.local", region: "roushdy", preset: "developer", devbox: true },
  { id: "usr_demo_omar", name: "Omar Hassan", email: "omar.hassan@devspace.local", region: "roushdy", preset: "region_admin", regions: ["roushdy"], devbox: true },
  { id: "usr_demo_salma", name: "Salma Adel", email: "salma.adel@devspace.local", region: "cairo", preset: "developer", devbox: true },
  { id: "usr_demo_youssef", name: "Youssef Nabil", email: "youssef.nabil@devspace.local", region: "cairo", preset: "region_admin", regions: ["cairo"], devbox: true },
  { id: "usr_demo_mariam", name: "Mariam Samir", email: "mariam.samir@devspace.local", region: "alex", preset: "developer", devbox: false },
  { id: "usr_demo_karim", name: "Karim Fathy", email: "karim.fathy@devspace.local", region: "alex", preset: "operator", regions: [], devbox: true },
  { id: "usr_demo_nour", name: "Nour El-Din", email: "nour.eldin@devspace.local", region: "roushdy", preset: "developer", devbox: true },
];

export function generateSeedPassword(): string {
  return "ds-" + randomBytes(12).toString("base64url");
}

async function wipeUsers(pool: DbPool) {
  const statements = [
    `ALTER TABLE admin_actions DISABLE TRIGGER admin_actions_no_update`,
    `UPDATE admin_actions SET actor_user_id = NULL, target_user_id = NULL`,
    `ALTER TABLE admin_actions ENABLE TRIGGER admin_actions_no_update`,
    `UPDATE setup_links SET created_by = NULL`,
    `UPDATE user_roles SET assigned_by = NULL`,
    `UPDATE app_releases SET created_by = NULL`,
    `UPDATE region_migrations SET actor_user_id = NULL`,
    `UPDATE feature_switches SET updated_by = NULL`,
    `UPDATE desktop_policies SET updated_by = NULL`,
    `UPDATE devbox_defaults SET updated_by = NULL`,
    `DELETE FROM session`,
    `DELETE FROM "user"`,
  ];
  for (const sql of statements) {
    try {
      await pool.query(sql);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
      if (code === "42P01") continue;
      throw error;
    }
  }
}

async function insertUser(pool: DbPool, user: SeedUser, passwordHash: string) {
  await pool.query(
    `INSERT INTO "user" (
       id, name, email, "emailVerified", role, "regionId", "isOwner", "devboxEnabled",
       "twoFactorEnforced", "twoFactorEnabled"
     ) VALUES ($1,$2,$3,TRUE,$4,$5,$6,$7,FALSE,FALSE)`,
    [user.id, user.name, user.email, user.preset === "owner" ? "owner" : "developer", user.region, user.preset === "owner", user.devbox],
  );
  await pool.query("INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ($1,$2,$3,TRUE)", [
    newId("eml"),
    user.id,
    user.email,
  ]);
  await pool.query(
    "INSERT INTO account (id, \"accountId\", \"providerId\", \"userId\", password) VALUES ($1,$2,'credential',$2,$3)",
    [newId("acc"), user.id, passwordHash],
  );
  await pool.query(
    "INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ($1,'password',TRUE), ($1,'github',FALSE) ON CONFLICT DO NOTHING",
    [user.id],
  );
  await pool.query(
    "INSERT INTO identity_links (id, user_id, provider, subject) VALUES ($1,$2,'credential',$3) ON CONFLICT (provider, subject) DO NOTHING",
    [newId("idn"), user.id, user.id],
  );
}

async function ensureRole(pool: DbPool, preset: "region_admin" | "operator", region: string | null) {
  const roleId = "role_" + preset + "_" + (region ?? "all");
  await pool.query("INSERT INTO roles (id, name, description, built_in) VALUES ($1,$2,$3,TRUE) ON CONFLICT (id) DO NOTHING", [
    roleId,
    (preset === "region_admin" ? "Region Admin" : "Operator") + " · " + (region ?? "all regions").toUpperCase(),
    preset,
  ]);
  const perms =
    preset === "region_admin"
      ? ["users.view","users.create","users.edit","users.disable","users.2fa","roles.view","roles.assign","devbox.view","devbox.manage","allowances.view","allowances.manage","usage.view","servers.view","servers.health","quotas.view","quotas.manage","defaults.view"]
      : ["servers.view", "servers.health", "releases.view", "releases.manage", "usage.view"];
  for (const permission of perms) {
    await pool.query(
      "INSERT INTO role_permissions (id, role_id, permission, region_id) SELECT $1,$2,$3,$4 WHERE NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_id = $2 AND permission = $3 AND region_id IS NOT DISTINCT FROM $4)",
      [newId("rp"), roleId, permission, region],
    );
  }
  return roleId;
}

export async function seedDemoData(
  pool: DbPool,
  options: { resetUsers?: boolean } = {},
): Promise<{ users: SeededUserLogin[] }> {
  const resetUsers = options.resetUsers !== false;
  await pool.query("INSERT INTO regions (id, name) VALUES ('cairo','Cairo'), ('alex','Alexandria'), ('roushdy','Roushdy') ON CONFLICT DO NOTHING");
  if (resetUsers) await wipeUsers(pool);

  const logins: SeededUserLogin[] = [];
  for (const user of USERS) {
    const password = generateSeedPassword();
    const passwordHash = await hashPassword(password);
    if (!resetUsers) {
      const exists = await pool.query('SELECT id FROM "user" WHERE id = $1 OR lower(email) = $2', [user.id, user.email.toLowerCase()]);
      if (exists.rowCount) {
        const id = String(exists.rows[0].id);
        await pool.query(
          `UPDATE "user" SET "twoFactorEnforced" = FALSE, "twoFactorEnabled" = FALSE, "updatedAt" = now() WHERE id = $1`,
          [id],
        );
        await pool.query(`DELETE FROM user_totp WHERE user_id = $1`, [id]);
        const account = await pool.query(
          `SELECT id FROM account WHERE "userId" = $1 AND "providerId" = 'credential' LIMIT 1`,
          [id],
        );
        if (!account.rowCount) {
          await pool.query(
            `INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ($1,$2,'credential',$2,$3)`,
            [newId("acc"), id, passwordHash],
          );
          logins.push({ id, name: user.name, email: user.email, password });
        } else {
          logins.push({ id, name: user.name, email: user.email, password: "" });
        }
        continue;
      }
    }
    await insertUser(pool, user, passwordHash);
    if (user.preset === "region_admin" || user.preset === "operator") {
      const targets = user.regions && user.regions.length ? user.regions : [null];
      for (const region of targets) {
        const roleId = await ensureRole(pool, user.preset, region);
        await pool.query("INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [user.id, roleId]);
      }
    }
    for (const [provider, limit] of [["anthropic", 90000], ["openai", 70000], ["google", 60000]] as const) {
      const used = Math.round(limit * (0.15 + ((user.id.length * provider.length) % 50) / 100));
      await pool.query(
        "INSERT INTO provider_quotas (id, user_id, provider, period, limit_units, used_units) VALUES ($1,$2,$3,'monthly',$4,$5) ON CONFLICT (user_id, provider, period) DO NOTHING",
        [newId("pqa"), user.id, provider, limit, used],
      );
    }
    logins.push({ id: user.id, name: user.name, email: user.email, password });
  }

  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (adminEmail && adminPassword && !USERS.some((user) => user.email === adminEmail)) {
    const existing = await pool.query(`SELECT u.id FROM user_emails e JOIN "user" u ON u.id = e.user_id WHERE e.email = $1`, [
      adminEmail,
    ]);
    if (!existing.rowCount && resetUsers) {
      const id = newId("usr");
      await insertUser(
        pool,
        {
          id,
          name: process.env.ADMIN_NAME ?? "DevSpace Admin",
          email: adminEmail,
          region: "roushdy",
          preset: "owner",
          devbox: true,
        },
        await hashPassword(adminPassword),
      );
      logins.push({
        id,
        name: process.env.ADMIN_NAME ?? "DevSpace Admin",
        email: adminEmail,
        password: adminPassword,
      });
    }
  }

  const servers = [
    ["srv_demo_rg01", "rg-node-01", "roushdy", 34],
    ["srv_demo_rg02", "rg-gpu-01", "roushdy", 61],
    ["srv_demo_cai01", "cai-node-01", "cairo", 22],
    ["srv_demo_alx01", "alx-node-01", "alex", 47],
  ] as const;
  for (const [id, hostname, region, cpu] of servers) {
    await pool.query(
      "INSERT INTO servers (id, region_id, hostname, address, status, node_token_hash, node_token_prefix, last_heartbeat_at, last_heartbeat_ok) VALUES ($1,$2,$3,$4,'online',$5,$6, now(), TRUE) ON CONFLICT (id) DO UPDATE SET last_heartbeat_at = now(), last_heartbeat_ok = TRUE, status = 'online'",
      [id, region, hostname, "10.20.0." + (10 + hostname.length), "hash_" + id, "nt_" + id.slice(-4)],
    );
    await pool.query(
      "INSERT INTO server_metrics (id, server_id, cpu_percent, cpu_cores, memory_total_bytes, memory_used_bytes, memory_available_bytes, disks_json, gpus_json, network_json) VALUES ($1,$2,$3,12,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb)",
      [
        newId("met"),
        id,
        cpu,
        32 * 1024 ** 3,
        Math.round(32 * 1024 ** 3 * (0.3 + cpu / 200)),
        Math.round(32 * 1024 ** 3 * 0.4),
        JSON.stringify([{ mount: "/var/lib/longhorn", totalBytes: 1024 ** 4, usedBytes: Math.round(1024 ** 4 * 0.42) }]),
        JSON.stringify([{ name: "NVIDIA GeForce RTX 3070 Ti", utilizationPercent: Math.round(cpu * 0.8), memoryTotalMb: 8192 }]),
        JSON.stringify([{ name: "enp3s0", linkMbps: 2500 }]),
      ],
    );
    const logs = await pool.query("SELECT count(*)::int AS n FROM server_logs WHERE server_id = $1", [id]);
    if (logs.rows[0].n === 0) {
      const lines: Array<[string, string, string]> = [
        ["info", "kubelet", "Node " + hostname + " is ready"],
        ["info", "longhorn", "Volume replica rebuilt successfully"],
        ["warn", "kata", "Pod sandbox start took 4.2s (slow image pull)"],
        ["info", "g3-code", "Workspace devspace synced on feat/os-desktop-gaming-shell"],
        ["error", "openbot", "MCP harness test-echo connection refused, retrying in 5s"],
        ["info", "openbot", "MCP harness test-echo reconnected"],
        ["warn", "thermal", "GPU temperature 78C approaching threshold"],
        ["info", "agent", "Heartbeat accepted"],
      ];
      let seq = 1;
      for (const [level, source, message] of lines) {
        await pool.query(
          "INSERT INTO server_logs (id, server_id, seq, source, level, message, logged_at) VALUES ($1,$2,$3,$4,$5,$6, now() - ($7 || ' minutes')::interval)",
          [newId("log"), id, seq, source, level, message, String((10 - seq) * 7)],
        );
        seq++;
      }
    }
  }

  const releases: Array<[string, string, string]> = [
    ["dev-box", "0.4.0", "stable"],
    ["dev-box", "0.4.1", "stable"],
    ["dev-box", "0.5.0-canary.3", "canary"],
    ["g3-code", "1.8.2", "stable"],
    ["g3-code", "1.9.0", "stable"],
    ["g3-code", "1.10.0-canary.1", "canary"],
    ["openbot", "2.3.0", "stable"],
    ["openbot", "2.3.1", "stable"],
    ["openbot", "2.4.0-canary.2", "canary"],
  ];
  for (const [appId, version, channel] of releases) {
    await pool.query(
      "INSERT INTO app_releases (id, app_id, version, notes, channel) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (app_id, version) DO NOTHING",
      [newId("rel"), appId, version, "Desktop release " + version, channel],
    );
  }
  for (const appId of ["dev-box", "g3-code", "openbot"]) {
    const stable = await pool.query("SELECT id FROM app_releases WHERE app_id = $1 AND channel = 'stable' ORDER BY created_at ASC", [appId]);
    const canary = await pool.query("SELECT id FROM app_releases WHERE app_id = $1 AND channel = 'canary' ORDER BY created_at DESC LIMIT 1", [appId]);
    const current = stable.rows[stable.rows.length - 1]?.id ?? null;
    const previous = stable.rows.length > 1 ? stable.rows[stable.rows.length - 2].id : null;
    await pool.query(
      "INSERT INTO app_release_state (app_id, channel, current_release_id, previous_release_id) VALUES ($1,'stable',$2,$3) ON CONFLICT (app_id, channel) DO NOTHING",
      [appId, current, previous],
    );
    if (canary.rows[0]) {
      await pool.query(
        "INSERT INTO app_release_state (app_id, channel, current_release_id) VALUES ($1,'canary',$2) ON CONFLICT (app_id, channel) DO NOTHING",
        [appId, canary.rows[0].id],
      );
    }
  }

  const { seedCuratedSkills } = await import("./skills/seed.js");
  await seedCuratedSkills(pool);

  return { users: logins };
}
