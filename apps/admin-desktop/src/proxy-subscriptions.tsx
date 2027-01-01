import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PlusIcon, RefreshIcon, Toggle } from "@devspace/ui";
import type { AdminData } from "./desktop-apps.js";
import "./proxy-subscriptions.css";

type PooledSubscription = {
  id: string;
  provider: "claude" | "codex" | "grok";
  label: string;
  authType: "api_key" | "oauth_token" | "subscription_token";
  credentialLast4: string;
  upstreamUrl: string | null;
  weight: number;
  maxConcurrency: number;
  enabled: boolean;
  health: "healthy" | "cooldown" | "degraded" | "disabled";
  cooldownUntil: string | null;
  lastError: string | null;
  lastStatusCode: number | null;
  lastUsedAt: string | null;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  requestsTotal: number;
  errorsTotal: number;
  rateLimitsTotal: number;
  unitsTotal: number;
};

type ProviderSummary = {
  provider: string;
  total: number;
  enabled: number;
  healthy: number;
  coolingDown: number;
  requestsTotal: number;
  rateLimitsTotal: number;
  unitsTotal: number;
};

const PROVIDER_LABELS: Record<string, string> = {
  claude: "Claude (Anthropic)",
  codex: "Codex (OpenAI / ChatGPT)",
  grok: "Grok (xAI)",
};

const AUTH_LABELS: Record<string, string> = {
  api_key: "API key",
  oauth_token: "OAuth token",
  subscription_token: "Subscription token",
};

export function ProxySubscriptionsApp({ data }: { data: AdminData }) {
  const [items, setItems] = useState<PooledSubscription[]>([]);
  const [summary, setSummary] = useState<ProviderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testMessages, setTestMessages] = useState<Record<string, string>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [form, setForm] = useState({
    provider: "claude" as "claude" | "codex" | "grok",
    label: "",
    authType: "api_key" as "api_key" | "oauth_token" | "subscription_token",
    credential: "",
    upstreamUrl: "",
    weight: 1,
    maxConcurrency: 4,
    enabled: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await data.api<{ subscriptions: PooledSubscription[]; summary: ProviderSummary[] }>(
        "/v1/admin/proxy/subscriptions",
      );
      setItems(res.subscriptions);
      setSummary(res.summary);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load proxy subscriptions.");
    } finally {
      setLoading(false);
    }
  }, [data]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!form.label.trim() || form.credential.trim().length < 4) {
      setError("Label and a credential (at least 4 characters) are required.");
      return;
    }
    setSaving(true);
    try {
      await data.api("/v1/admin/proxy/subscriptions", "POST", {
        provider: form.provider,
        label: form.label.trim(),
        authType: form.authType,
        credential: form.credential.trim(),
        upstreamUrl: form.upstreamUrl.trim() || null,
        weight: Number(form.weight) || 1,
        maxConcurrency: Number(form.maxConcurrency) || 4,
        enabled: form.enabled,
      });
      setForm({
        provider: form.provider,
        label: "",
        authType: "api_key",
        credential: "",
        upstreamUrl: "",
        weight: 1,
        maxConcurrency: 4,
        enabled: true,
      });
      setAdding(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add subscription account.");
    } finally {
      setSaving(false);
    }
  }

  async function onToggle(item: PooledSubscription, enabled: boolean) {
    try {
      await data.api(`/v1/admin/proxy/subscriptions/${item.id}`, "PATCH", { enabled });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update subscription.");
    }
  }

  async function onClearCooldown(item: PooledSubscription) {
    try {
      await data.api(`/v1/admin/proxy/subscriptions/${item.id}`, "PATCH", { clearCooldown: true });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear cooldown.");
    }
  }

  async function onTest(item: PooledSubscription) {
    setTestingId(item.id);
    setTestMessages((prev) => ({ ...prev, [item.id]: "Testing…" }));
    try {
      const res = await data.api<{ ok: boolean; statusCode: number | null; latencyMs: number; via: string; error: string | null }>(
        `/v1/admin/proxy/subscriptions/${item.id}/test`,
        "POST",
        {},
      );
      setTestMessages((prev) => ({
        ...prev,
        [item.id]: res.ok
          ? `OK (HTTP ${res.statusCode ?? 200}, ${res.latencyMs} ms via ${res.via})`
          : `Failed (${res.error ?? `HTTP ${res.statusCode ?? 0}`}, ${res.latencyMs} ms)`,
      }));
      await load();
    } catch (err) {
      setTestMessages((prev) => ({
        ...prev,
        [item.id]: err instanceof Error ? err.message : "Test failed.",
      }));
    } finally {
      setTestingId(null);
    }
  }

  async function onDelete(id: string) {
    try {
      await data.api(`/v1/admin/proxy/subscriptions/${id}`, "DELETE");
      setConfirmDeleteId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete subscription.");
    }
  }

  return (
    <div className="ds-subs" data-testid="admin-subscriptions-app">
      <div className="ds-subs-head">
        <div>
          <h3 className="ds-section-title" style={{ margin: 0 }}>Pooled Proxy Subscriptions</h3>
          <p className="ds-subs-note">
            Credentials are encrypted at rest with AES-256-GCM (DEVSPACE_PROXY_KEK) and never returned after saving.
          </p>
        </div>
        <div className="ds-subs-actions">
          <button className="ds-btn" type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh subscriptions">
            <RefreshIcon size={14} active={loading} /> Refresh
          </button>
          <button
            className="ds-btn"
            type="button"
            onClick={() => setAdding((v) => !v)}
            data-testid="sub-add-toggle"
          >
            <PlusIcon size={14} /> {adding ? "Close form" : "Add subscription"}
          </button>
        </div>
      </div>

      {error ? <p className="ds-subs-err" role="alert">{error}</p> : null}

      <div className="ds-subs-summary">
        {summary.map((s) => (
          <div className="ds-subs-card" key={s.provider} data-testid={`sub-summary-${s.provider}`}>
            <div className="ds-subs-card-head">
              <span className="ds-subs-provider">{PROVIDER_LABELS[s.provider] ?? s.provider}</span>
              <span className={`ds-subs-badge ${s.healthy > 0 ? "is-healthy" : s.coolingDown > 0 ? "is-cooldown" : "is-disabled"}`}>
                {s.healthy}/{s.enabled} healthy
              </span>
            </div>
            <div className="ds-subs-row-meta">
              <span>{s.total} accounts</span>
              <span>{s.requestsTotal.toLocaleString()} reqs</span>
              <span>{s.rateLimitsTotal} 429s</span>
            </div>
          </div>
        ))}
      </div>

      {adding ? (
        <form className="ds-subs-form" onSubmit={(e) => void onCreate(e)} data-testid="sub-create-form">
          <div className="ds-subs-field">
            <label htmlFor="sub-provider">Provider</label>
            <select
              id="sub-provider"
              className="ds-input"
              value={form.provider}
              onChange={(e) => setForm({ ...form, provider: e.target.value as "claude" | "codex" | "grok" })}
            >
              <option value="claude">Claude (Anthropic)</option>
              <option value="codex">Codex (OpenAI / ChatGPT)</option>
              <option value="grok">Grok (xAI)</option>
            </select>
          </div>
          <div className="ds-subs-field">
            <label htmlFor="sub-label">Account label</label>
            <input
              id="sub-label"
              className="ds-input"
              placeholder="e.g. Owner Claude Max #1"
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
              required
            />
          </div>
          <div className="ds-subs-field">
            <label htmlFor="sub-auth">Auth type</label>
            <select
              id="sub-auth"
              className="ds-input"
              value={form.authType}
              onChange={(e) => setForm({ ...form, authType: e.target.value as "api_key" | "oauth_token" | "subscription_token" })}
            >
              <option value="api_key">API key</option>
              <option value="oauth_token">OAuth token</option>
              <option value="subscription_token">Subscription token</option>
            </select>
          </div>
          <div className="ds-subs-field">
            <label htmlFor="sub-cred">Credential (encrypted at rest)</label>
            <input
              id="sub-cred"
              className="ds-input"
              type="password"
              autoComplete="new-password"
              placeholder="sk-... / token"
              value={form.credential}
              onChange={(e) => setForm({ ...form, credential: e.target.value })}
              required
            />
          </div>
          <div className="ds-subs-field">
            <label htmlFor="sub-weight">Weight (1–100)</label>
            <input
              id="sub-weight"
              className="ds-input"
              type="number"
              min={1}
              max={100}
              value={form.weight}
              onChange={(e) => setForm({ ...form, weight: Number(e.target.value) })}
            />
          </div>
          <div className="ds-subs-field">
            <label htmlFor="sub-conc">Max concurrency</label>
            <input
              id="sub-conc"
              className="ds-input"
              type="number"
              min={1}
              max={128}
              value={form.maxConcurrency}
              onChange={(e) => setForm({ ...form, maxConcurrency: Number(e.target.value) })}
            />
          </div>
          <div className="ds-subs-field">
            <label htmlFor="sub-url">Upstream URL (optional)</label>
            <input
              id="sub-url"
              className="ds-input"
              placeholder="Official default if blank"
              value={form.upstreamUrl}
              onChange={(e) => setForm({ ...form, upstreamUrl: e.target.value })}
            />
          </div>
          <div className="ds-subs-actions">
            <button className="ds-btn" type="submit" disabled={saving} data-testid="sub-create-submit">
              {saving ? "Saving…" : "Save account"}
            </button>
          </div>
        </form>
      ) : null}

      <div className="ds-subs-list" data-testid="sub-list">
        {!loading && items.length === 0 ? (
          <p className="ds-subs-note">No pooled subscription accounts configured yet. Add one above to route traffic through your pooled accounts.</p>
        ) : null}
        {items.map((item) => (
          <div className="ds-subs-row" key={item.id} data-testid={`sub-row-${item.id}`}>
            <div className="ds-subs-row-top">
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <strong>{item.label}</strong>
                <span className="ds-subs-badge">{item.provider}</span>
                <span className={`ds-subs-badge is-${item.health}`}>{item.health}</span>
                <span className="ds-mono ds-muted" style={{ fontSize: 12 }}>••••{item.credentialLast4}</span>
              </div>
              <div className="ds-subs-actions">
                <Toggle label={`Enable ${item.label}`} checked={item.enabled} onChange={(next) => void onToggle(item, next)} />
                <button
                  className="ds-btn"
                  type="button"
                  onClick={() => void onTest(item)}
                  disabled={testingId === item.id}
                  data-testid={`sub-test-${item.id}`}
                >
                  {testingId === item.id ? "Testing…" : "Test"}
                </button>
                {item.health === "cooldown" ? (
                  <button className="ds-btn" type="button" onClick={() => void onClearCooldown(item)}>
                    Clear cooldown
                  </button>
                ) : null}
                {confirmDeleteId === item.id ? (
                  <>
                    <button className="ds-btn" type="button" onClick={() => void onDelete(item.id)} data-testid={`sub-delete-confirm-${item.id}`}>
                      Confirm delete
                    </button>
                    <button className="ds-btn" type="button" onClick={() => setConfirmDeleteId(null)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <button className="ds-btn" type="button" onClick={() => setConfirmDeleteId(item.id)} data-testid={`sub-delete-${item.id}`}>
                    Remove
                  </button>
                )}
              </div>
            </div>
            <div className="ds-subs-row-meta">
              <span>{AUTH_LABELS[item.authType] ?? item.authType}</span>
              <span>Weight {item.weight} · Cap {item.maxConcurrency}</span>
              <span>{item.requestsTotal.toLocaleString()} reqs · {item.errorsTotal} errors · {item.rateLimitsTotal} 429s</span>
              <span>{item.unitsTotal.toLocaleString()} units</span>
              {item.upstreamUrl ? <span className="ds-mono">{item.upstreamUrl}</span> : null}
            </div>
            {testMessages[item.id] ? (
              <div className="ds-subs-note" data-testid={`sub-test-result-${item.id}`}>
                {testMessages[item.id]}
              </div>
            ) : item.lastError ? (
              <div className="ds-subs-err">Last error: {item.lastError}</div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
