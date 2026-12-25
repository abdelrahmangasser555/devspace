import { newId } from "@devspace/db";
import type { PoolClient } from "pg";
import { grantsWithinScope, holdsGrant, loadRoleGrants, roleInScope } from "../access.js";
import { recordAction } from "../audit.js";
import { refuseUnmanagedUser } from "../manage.js";
import { isPermission, type Permission } from "../permissions.js";
import { requirePermission } from "../session.js";
import { loadAdminUser, loadVisibleAdminUser } from "../users.js";
import type { AppContext } from "../context.js";

export function registerRoleRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/admin/roles", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.view");
    if (!admin) return;
    const roles = await pool.query(`SELECT id, name, description, built_in, created_at FROM roles ORDER BY name`);
    const permissions = await pool.query(`SELECT role_id, permission, region_id FROM role_permissions`);
    const visible = [];
    for (const role of roles.rows) {
      const grants = permissions.rows
        .filter((row) => row.role_id === role.id)
        .map((row) => ({ permission: row.permission as string, regionId: (row.region_id as string | null) ?? null }));
      if (!admin.access.isOwner && (grants.length === 0 || !grantsWithinScope(admin.access, grants))) continue;
      visible.push({ ...role, permissions: grants });
    }
    return { roles: visible };
  });

  app.post("/v1/admin/roles", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.manage");
    if (!admin) return;
    const body = (request.body ?? {}) as {
      name?: string;
      description?: string;
      permissions?: { permission: string; regionId?: string | null }[];
    };
    if (!body.name?.trim()) return reply.code(400).send({ error: "name is required." });
    const grants = body.permissions ?? [];
    const denied = grants.find((grant) => !isPermission(grant.permission) || !holdsGrant(admin.access, grant.permission, grant.regionId ?? null));
    if (denied) return reply.code(403).send({ error: "You cannot grant a permission or region you do not hold." });
    const roleId = newId("role");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO roles (id, name, description, created_by) VALUES ($1,$2,$3,$4)`,
        [roleId, body.name.trim(), body.description ?? "", admin.id],
      );
      await insertRoleGrants(client, roleId, grants);
      await recordAction(client, {
        actorUserId: admin.id,
        action: "roles.create",
        targetRoleId: roleId,
        after: { name: body.name.trim(), permissions: grants },
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      if (uniqueConstraint(error) === "roles_name_key") {
        return reply.code(409).send({ error: "A role with that name already exists." });
      }
      throw error;
    } finally {
      client.release();
    }
    return { role: { id: roleId, name: body.name.trim(), permissions: grants } };
  });

  app.get("/v1/admin/roles/:id", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.view");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const role = await pool.query(`SELECT id, name, description, built_in, created_at FROM roles WHERE id = $1`, [id]);
    if (!role.rowCount || !(await roleInScope(pool, admin.access, id))) {
      return reply.code(404).send({ error: "Role not found." });
    }
    const grants = await loadRoleGrants(pool, id);
    return {
      role: {
        ...role.rows[0],
        permissions: grants,
      },
    };
  });

  app.patch("/v1/admin/roles/:id", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const role = await pool.query(`SELECT id, name, description, built_in FROM roles WHERE id = $1`, [id]);
    if (!role.rowCount || !(await roleInScope(pool, admin.access, id))) {
      return reply.code(404).send({ error: "Role not found." });
    }
    if (role.rows[0].built_in && !admin.isOwner) {
      return reply.code(403).send({ error: "Only the owner can change a built-in role." });
    }
    const body = (request.body ?? {}) as { name?: string; description?: string };
    const name = body.name?.trim() || role.rows[0].name;
    const description = body.description ?? role.rows[0].description;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`UPDATE roles SET name = $2, description = $3, updated_at = now() WHERE id = $1`, [id, name, description]);
      await recordAction(client, {
        actorUserId: admin.id,
        action: "roles.edit",
        targetRoleId: id,
        before: { name: role.rows[0].name, description: role.rows[0].description },
        after: { name, description },
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      if (uniqueConstraint(error) === "roles_name_key") {
        return reply.code(409).send({ error: "A role with that name already exists." });
      }
      throw error;
    } finally {
      client.release();
    }
    return { role: { id, name, description } };
  });

  app.put("/v1/admin/roles/:id/permissions", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const role = await pool.query(`SELECT id, built_in FROM roles WHERE id = $1`, [id]);
    if (!role.rowCount || !(await roleInScope(pool, admin.access, id))) {
      return reply.code(404).send({ error: "Role not found." });
    }
    if (role.rows[0].built_in && !admin.isOwner) {
      return reply.code(403).send({ error: "Only the owner can change a built-in role." });
    }
    const body = (request.body ?? {}) as { permissions?: { permission: string; regionId?: string | null }[] };
    const grants = body.permissions ?? [];
    const denied = grants.find((grant) => !isPermission(grant.permission) || !holdsGrant(admin.access, grant.permission as Permission, grant.regionId ?? null));
    if (denied) return reply.code(403).send({ error: "You cannot grant a permission or region you do not hold." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const before = await client.query(`SELECT permission, region_id FROM role_permissions WHERE role_id = $1`, [id]);
      await client.query(`DELETE FROM role_permissions WHERE role_id = $1`, [id]);
      await insertRoleGrants(client, id, grants);
      await recordAction(client, {
        actorUserId: admin.id,
        action: "roles.permissions",
        targetRoleId: id,
        before: before.rows,
        after: grants,
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return { ok: true };
  });

  app.delete("/v1/admin/roles/:id", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const role = await pool.query(`SELECT id, name, built_in FROM roles WHERE id = $1`, [id]);
    if (!role.rowCount || !(await roleInScope(pool, admin.access, id))) {
      return reply.code(404).send({ error: "Role not found." });
    }
    if (role.rows[0].built_in) return reply.code(400).send({ error: "Built-in roles cannot be deleted." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`DELETE FROM roles WHERE id = $1`, [id]);
      await recordAction(client, {
        actorUserId: admin.id,
        action: "roles.delete",
        targetRoleId: id,
        before: { name: role.rows[0].name },
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return { ok: true };
  });

  app.post("/v1/admin/users/:id/roles", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.assign");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "roles.assign", reply)) || !existing) return;
    const body = (request.body ?? {}) as { roleId?: string };
    if (!body.roleId) return reply.code(400).send({ error: "roleId is required." });
    const role = await pool.query(`SELECT id FROM roles WHERE id = $1`, [body.roleId]);
    if (!role.rowCount || !(await roleInScope(pool, admin.access, body.roleId))) {
      return reply.code(404).send({ error: "Role not found." });
    }
    const grants = await loadRoleGrants(pool, body.roleId);
    if (!grantsWithinScope(admin.access, grants)) {
      return reply.code(403).send({ error: "You cannot grant a permission or region you do not hold." });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
        [id, body.roleId, admin.id],
      );
      await recordAction(client, {
        actorUserId: admin.id,
        action: "roles.assign",
        targetUserId: id,
        targetRoleId: body.roleId,
        targetRegionId: existing.regionId,
        after: { roleId: body.roleId },
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return { user: await loadVisibleAdminUser(pool, admin.access, id) };
  });

  app.delete("/v1/admin/users/:id/roles/:roleId", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.assign");
    if (!admin) return;
    const { id, roleId } = request.params as { id: string; roleId: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "roles.assign", reply)) || !existing) return;
    const role = await pool.query(`SELECT id FROM roles WHERE id = $1`, [roleId]);
    if (!role.rowCount || !(await roleInScope(pool, admin.access, roleId))) {
      return reply.code(404).send({ error: "Role not found." });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`DELETE FROM user_roles WHERE user_id = $1 AND role_id = $2`, [id, roleId]);
      await recordAction(client, {
        actorUserId: admin.id,
        action: "roles.unassign",
        targetUserId: id,
        targetRoleId: roleId,
        targetRegionId: existing.regionId,
        before: { roleId },
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return { user: await loadVisibleAdminUser(pool, admin.access, id) };
  });
}

async function insertRoleGrants(
  client: PoolClient,
  roleId: string,
  grants: { permission: string; regionId?: string | null }[],
) {
  for (const grant of grants) {
    await client.query(
      `INSERT INTO role_permissions (id, role_id, permission, region_id) VALUES ($1,$2,$3,$4)`,
      [newId("rp"), roleId, grant.permission, grant.regionId ?? null],
    );
  }
}

function uniqueConstraint(error: unknown): string | null {
  if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "23505") {
    return String((error as { constraint?: string }).constraint ?? "");
  }
  return null;
}
