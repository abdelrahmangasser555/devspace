-- Grant the new admin-control permissions to the built-in Administrator role.
-- Owner access is computed in the API from the permission list, not from this table.

INSERT INTO role_permissions (id, role_id, permission, region_id)
SELECT 'rp_' || substr(md5('role_administrator:' || p.permission), 1, 24),
       'role_administrator',
       p.permission,
       NULL
FROM (VALUES
  ('features.view'),
  ('features.manage'),
  ('releases.view'),
  ('releases.manage'),
  ('defaults.view'),
  ('defaults.manage'),
  ('quotas.view'),
  ('quotas.manage')
) AS p(permission)
ON CONFLICT DO NOTHING;
