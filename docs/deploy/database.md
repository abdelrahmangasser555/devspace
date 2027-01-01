# Connecting to the DevSpace Database

DevSpace uses PostgreSQL 17. During development, the shared database runs on **Neon** (`devspace-dev`, `aws-eu-central-1`). For local automated tests and later production hosting (Roushdy cluster or 24/7 VPS), DevSpace runs against standard self-hosted PostgreSQL with the exact same migrations.

> **Never commit real connection strings or passwords.** Keep real values only in your local `.env` or Kubernetes Secrets.
> **Never run `pnpm seed` against Neon or production.** `pnpm seed` wipes users and inserts demo accounts. Only run `pnpm migrate` (which is strictly additive) and `pnpm create-admin` (which is idempotent).

---

## Connection Strings

Neon provides two URLs for the same database:

| Variable | Endpoint | Used by |
|---|---|---|
| `DATABASE_URL` | Pooled (`-pooler`) via PgBouncer (transaction mode) | `apps/api`, `apps/ai-proxy`, `apps/mcp-gateway` |
| `DATABASE_URL_DIRECT` | Direct (non-pooled) | `pnpm migrate`, `pnpm create-admin`, `pg_dump` / `pg_restore` |

Example `.env` (replace placeholders with values from the Neon Console):

```bash
DATABASE_URL="postgresql://<ROLE>:<PASSWORD>@<ENDPOINT>-pooler.<REGION>.aws.neon.tech/<DB_NAME>?sslmode=require"
DATABASE_URL_DIRECT="postgresql://<ROLE>:<PASSWORD>@<ENDPOINT>.<REGION>.aws.neon.tech/<DB_NAME>?sslmode=require"
```

For local PostgreSQL on your machine, omit `DATABASE_URL_DIRECT`:

```bash
DATABASE_URL="postgresql://devspace:devspace@127.0.0.1:5432/devspace"
TEST_DATABASE_URL="postgresql://devspace:devspace@127.0.0.1:5432/devspace_test"
```

---

## 1. Connect with `psql` (CLI)

```bash
# Using the direct connection string from your .env
set -a && source .env && set +a
psql "${DATABASE_URL_DIRECT:-$DATABASE_URL}"
```

Or paste the URL directly (keep quotes around the URL so `?` is not expanded by your shell):

```bash
psql "postgresql://<ROLE>:<PASSWORD>@<ENDPOINT>.<REGION>.aws.neon.tech/<DB_NAME>?sslmode=require"
```

Useful read-only checks inside `psql`:

```sql
-- Server version and current database
SELECT version(), current_database();

-- Applied migrations
SELECT id, applied_at FROM schema_migrations ORDER BY id DESC LIMIT 10;

-- User count and active pooled proxy accounts
SELECT count(*) AS users FROM "user";
SELECT provider, label, enabled, credential_last4, requests_total, rate_limits_total
FROM pooled_accounts ORDER BY provider, label;
```

---

## 2. Connect with TablePlus (macOS / Windows / Linux)

1. Open TablePlus and click **Create a new connection** (or press `Cmd/Ctrl+N`).
2. Choose **PostgreSQL** and click **Import from URL…**.
3. Paste your **direct** Neon connection string (`DATABASE_URL_DIRECT`) from the Neon Console.
4. Verify:
   - **Host:** `<ENDPOINT>.<REGION>.aws.neon.tech`
   - **Port:** `5432`
   - **User:** `<ROLE>`
   - **Password:** `<PASSWORD>`
   - **Database:** `<DB_NAME>`
   - **SSL Mode:** `REQUIRED` (or `VERIFY-FULL`)
5. Click **Test** — all fields should turn green — then **Save** and **Connect**.

---

## 3. Connect via the Neon Console (Browser)

1. Sign in to [console.neon.tech](https://console.neon.tech) and open project **`devspace-dev`**.
2. Open **SQL Editor** in the left sidebar to run ad-hoc queries without installing a local client.
3. Open **Tables** to browse `user`, `pooled_accounts`, `allowances`, `usage_records`, and `schema_migrations`.
4. To rotate credentials or copy a fresh connection string, open **Dashboard → Connect** and toggle **Pooled connection** on for `DATABASE_URL` and off for `DATABASE_URL_DIRECT`.

---

## 4. Check Live Status in the Admin Dashboard

Open the **Admin Desktop** and launch the **System** app. It queries `GET /v1/admin/system/db` and shows:
- Connection state (`connected` / `degraded`)
- PostgreSQL server version
- Latest applied migration and total migration count
- API connection pool usage (`inUse`, `idle`, `waiting`, `max`)
- Live `SELECT 1` round-trip latency in milliseconds

---

## 5. Switching to Self-Hosted PostgreSQL Later (Roushdy Cluster / VPS)

DevSpace uses standard SQL and has no Neon-specific extensions. To move from Neon to self-hosted Postgres:

1. **Provision PostgreSQL 17** on the target host or Kubernetes cluster (e.g. CloudNativePG or a managed Postgres container with persistent storage / Longhorn volume).
2. **Create the database and role:**
   ```sql
   CREATE ROLE devspace WITH LOGIN PASSWORD '<STRONG_PASSWORD>';
   CREATE DATABASE devspace OWNER devspace;
   ```
3. **Dump from Neon (direct URL) and restore into self-hosted Postgres:**
   ```bash
   pg_dump --format=custom --no-owner --no-acl \
     "postgresql://<ROLE>:<PASSWORD>@<ENDPOINT>.<REGION>.aws.neon.tech/<DB_NAME>?sslmode=require" \
     -f devspace-backup.dump

   pg_restore --no-owner --no-acl --clean --if-exists \
     -d "postgresql://devspace:<STRONG_PASSWORD>@<NEW_HOST>:5432/devspace" \
     devspace-backup.dump
   ```
4. **Update environment / Kubernetes Secrets:**
   - Set `DATABASE_URL` to the new Postgres (or PgBouncer) URL.
   - Set `DATABASE_URL_DIRECT` to the direct Postgres URL (or unset it if not using PgBouncer).
   - Keep `DEVSPACE_PROXY_KEK` and `CONNECTIONS_ENCRYPTION_KEY` identical so existing encrypted `pooled_accounts` and `mcp_connections` remain readable.
5. **Run additive migrations and verify:**
   ```bash
   pnpm migrate
   ```
   Open the Admin **System** page and confirm the new server version, migration count, and low local latency.

---

## 6. Backup and Restore

### Logical backup (`pg_dump`)

```bash
# Compressed custom-format backup (recommended)
pg_dump --format=custom --no-owner --no-acl \
  "${DATABASE_URL_DIRECT:-$DATABASE_URL}" \
  -f "devspace-$(date +%Y%m%d-%H%M%S).dump"
```

### Restore into a fresh database (`pg_restore`)

```bash
createdb -h <HOST> -U <ROLE> devspace_restore
pg_restore --no-owner --no-acl \
  -d "postgresql://<ROLE>:<PASSWORD>@<HOST>:5432/devspace_restore" \
  devspace-YYYYMMDD-HHMMSS.dump
```

### Point-in-time recovery (Neon)
Neon retains continuous WAL history (6 hours on the default dev plan). In the Neon Console, create a **Branch** from any past timestamp to inspect or recover accidentally deleted rows without interrupting the main branch.
