# Restore a user `/workspaces` volume

Laptop overlay has no snapshots. Roushdy and VPS use Longhorn recurring snapshots (every 6 hours, keep 8) plus the `workspace-snapshot` CronJob.

## Restore (Longhorn)

1. Identify the PVC `user-<userId>-workspaces` and its volume in the Longhorn UI (or `kubectl -n devspace get pvc`).
2. Create a new PV/PVC from the snapshot or backup (`VolumeSnapshot` / Longhorn backup).
3. Scale the user's G3 Code and Devsist pods to 0 (idle sleep already deletes them).
4. Point the PVC name at the restored volume, or swap the claim.
5. Wake the user: `POST /internal/workspace/wake` with `{ "userId": "usr_…" }` and the gateway secret, or `POST /v1/launcher/apps/g3-code/start`.
6. Run the doctor with repair:

```bash
pnpm workspace:doctor -- --user usr_… --repair
# or
curl -sS -X POST http://127.0.0.1:3001/internal/workspace/doctor \
  -H "content-type: application/json" \
  -H "x-devspace-gateway-secret: $GATEWAY_INTERNAL_SECRET" \
  -d '{"userId":"usr_…","repair":true}'
```

The doctor creates missing `.devspace/{skills,brain,studio,launcher}` directories and never deletes project files.

## Laptop

Copy the directory `$DEVSPACE_WORKSPACE_ROOT/<userId>/workspaces` from backup, then run the doctor `--repair`.
