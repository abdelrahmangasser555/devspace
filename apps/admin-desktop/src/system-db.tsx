import { useCallback, useEffect, useState } from "react";
import { RefreshIcon } from "@devspace/ui";
import type { AdminData } from "./desktop-apps.js";
import "./system-db.css";

type SystemDbStatus = {
  connected: boolean;
  latencyMs: number;
  error?: string;
  serverVersion: string | null;
  database: string | null;
  databaseSizeBytes: number;
  host: string;
  provider: "neon" | "local" | "postgres";
  ssl: boolean;
  migrations: {
    count: number;
    latestId: string | null;
    latestAppliedAt: string | null;
    recent: Array<{ id: string; appliedAt: string }>;
  };
  pool: {
    total: number;
    idle: number;
    inUse: number;
    waiting: number;
    max: number;
  };
  counts: {
    users: number;
    pooledAccounts: number;
    enabledPooledAccounts: number;
  };
  checkedAt: string;
};

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes ?? 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SystemDbApp({ data }: { data: AdminData }) {
  const [status, setStatus] = useState<SystemDbStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await data.api<SystemDbStatus>("/v1/admin/system/db");
      setStatus(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load database status.");
    } finally {
      setLoading(false);
    }
  }, [data]);

  useEffect(() => {
    void load();
  }, [load]);

  const providerLabel =
    status?.provider === "neon" ? "Neon PostgreSQL" : status?.provider === "local" ? "Local PostgreSQL" : "PostgreSQL";

  return (
    <div className="ds-sys" data-testid="admin-system-app">
      <div className="ds-sys-head">
        <div>
          <h3 className="ds-section-title" style={{ margin: 0 }}>System &amp; Database</h3>
          <p className="ds-muted" style={{ margin: "4px 0 0", fontSize: 12 }}>
            Live PostgreSQL health, applied migrations, connection pool stats, and query latency.
          </p>
        </div>
        <button className="ds-btn" type="button" onClick={() => void load()} disabled={loading} data-testid="system-db-refresh">
          <RefreshIcon size={14} active={loading} /> Refresh
        </button>
      </div>

      {error ? <p role="alert" style={{ color: "var(--ds-warn)", fontSize: 12 }}>{error}</p> : null}

      {status ? (
        <>
          <div className="ds-sys-grid">
            <div className="ds-sys-card" data-testid="system-db-connection">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span className="ds-muted" style={{ fontSize: 12 }}>Database Connection</span>
                <span className={`ds-sys-pill ${status.connected ? "is-ok" : "is-bad"}`}>
                  {status.connected ? "Connected" : "Degraded"}
                </span>
              </div>
              <div className="ds-sys-stat">{status.latencyMs.toFixed(1)} ms</div>
              <div className="ds-kv"><span>Provider</span><strong>{providerLabel}</strong></div>
              <div className="ds-kv"><span>Host</span><strong className="ds-mono">{status.host}</strong></div>
              <div className="ds-kv"><span>Database</span><strong className="ds-mono">{status.database ?? "—"}</strong></div>
              <div className="ds-kv"><span>SSL / Size</span><strong>{status.ssl ? "TLS on" : "local"} · {formatBytes(status.databaseSizeBytes)}</strong></div>
            </div>

            <div className="ds-sys-card" data-testid="system-db-pool">
              <span className="ds-muted" style={{ fontSize: 12 }}>Connection Pool</span>
              <div className="ds-sys-stat">{status.pool.inUse} / {status.pool.max}</div>
              <div className="ds-kv"><span>Total open</span><strong>{status.pool.total}</strong></div>
              <div className="ds-kv"><span>Idle</span><strong>{status.pool.idle}</strong></div>
              <div className="ds-kv"><span>In use</span><strong>{status.pool.inUse}</strong></div>
              <div className="ds-kv"><span>Waiting</span><strong>{status.pool.waiting}</strong></div>
            </div>

            <div className="ds-sys-card" data-testid="system-db-migrations">
              <span className="ds-muted" style={{ fontSize: 12 }}>Schema Migrations</span>
              <div className="ds-sys-stat">{status.migrations.count} applied</div>
              <div className="ds-kv"><span>Latest</span><strong className="ds-mono">{status.migrations.latestId ?? "—"}</strong></div>
              <div className="ds-kv"><span>Users</span><strong>{status.counts.users}</strong></div>
              <div className="ds-kv"><span>Pooled accounts</span><strong>{status.counts.enabledPooledAccounts}/{status.counts.pooledAccounts}</strong></div>
            </div>
          </div>

          <div className="ds-sys-card">
            <span className="ds-muted" style={{ fontSize: 12 }}>Server Version</span>
            <code className="ds-mono" style={{ fontSize: 12, wordBreak: "break-word" }}>
              {status.serverVersion ?? status.error ?? "Unavailable"}
            </code>
          </div>

          <div className="ds-sys-card">
            <span className="ds-muted" style={{ fontSize: 12 }}>Recent Applied Migrations</span>
            <div className="ds-sys-migs">
              {status.migrations.recent.map((m) => (
                <div className="ds-kv" key={m.id}>
                  <span className="ds-mono">{m.id}</span>
                  <strong>{new Date(m.appliedAt).toLocaleString("en-GB")}</strong>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
