import { useCallback, useEffect, useState } from "react";
import { Segmented } from "@devspace/ui";
import { apiRequest } from "./transport.js";
import "./my-subscriptions.css";

type UserSub = {
  provider: "claude" | "codex" | "grok" | "openrouter";
  mode: "pooled" | "own";
  authType: "api_key" | "oauth_token" | "subscription_token";
  hasCredential: boolean;
  credentialLast4: string;
  baseUrl: string | null;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastStatusCode: number | null;
  lastError: string | null;
};

const LABELS: Record<string, string> = {
  claude: "Claude (Anthropic)",
  codex: "Codex (OpenAI / ChatGPT)",
  grok: "Grok (xAI)",
  openrouter: "OpenRouter",
};

export function MySubscriptionsPanel() {
  const [subs, setSubs] = useState<UserSub[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { mode: "pooled" | "own"; authType: string; credential: string; baseUrl: string }>>({});
  const [status, setStatus] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ subscriptions: UserSub[] }>("/v1/user/subscriptions");
      setSubs(res.subscriptions);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const s of res.subscriptions) {
          next[s.provider] = {
            mode: s.mode,
            authType: s.authType || "api_key",
            credential: "",
            baseUrl: s.baseUrl ?? "",
          };
        }
        return next;
      });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your subscriptions.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(provider: UserSub["provider"]) {
    const d = drafts[provider];
    if (!d) return;
    setBusy(provider);
    setStatus((s) => ({ ...s, [provider]: "Saving…" }));
    try {
      await apiRequest(`/v1/user/subscriptions/${provider}`, "PUT", {
        mode: d.mode,
        authType: d.authType,
        ...(d.credential.trim() ? { credential: d.credential.trim() } : {}),
        baseUrl: d.baseUrl.trim() || null,
      });
      setStatus((s) => ({ ...s, [provider]: "Saved" }));
      await load();
    } catch (err) {
      setStatus((s) => ({ ...s, [provider]: err instanceof Error ? err.message : "Could not save" }));
    } finally {
      setBusy(null);
    }
  }

  async function testProvider(provider: UserSub["provider"]) {
    setBusy(provider);
    setStatus((s) => ({ ...s, [provider]: "Testing…" }));
    try {
      const res = await apiRequest<{ ok: boolean; statusCode: number | null; latencyMs: number; error: string | null }>(
        `/v1/user/subscriptions/${provider}/test`,
        "POST",
        {},
      );
      setStatus((s) => ({
        ...s,
        [provider]: res.ok
          ? `OK (HTTP ${res.statusCode ?? 200}, ${res.latencyMs} ms)`
          : `Failed (${res.error ?? `HTTP ${res.statusCode ?? 0}`})`,
      }));
      await load();
    } catch (err) {
      setStatus((s) => ({ ...s, [provider]: err instanceof Error ? err.message : "Test failed" }));
    } finally {
      setBusy(null);
    }
  }

  async function remove(provider: UserSub["provider"]) {
    setBusy(provider);
    try {
      await apiRequest(`/v1/user/subscriptions/${provider}`, "DELETE");
      setStatus((s) => ({ ...s, [provider]: "Reset to DevSpace pooled" }));
      await load();
    } catch (err) {
      setStatus((s) => ({ ...s, [provider]: err instanceof Error ? err.message : "Could not remove" }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="ds-mysubs" data-testid="my-subscriptions-panel">
      <div>
        <h4 className="ds-section-title" style={{ marginBottom: 4 }}>My subscriptions</h4>
        <p className="ds-muted" style={{ margin: 0, fontSize: 12 }}>
          By default you run on DevSpace&apos;s pooled subscriptions. Switch any provider to your own key or proxy; usage on your own key does not count toward DevSpace quotas.
        </p>
      </div>
      {error ? <p role="alert" style={{ color: "var(--ds-warn)", fontSize: 12, margin: 0 }}>{error}</p> : null}

      {subs.map((sub) => {
        const d = drafts[sub.provider] ?? { mode: sub.mode, authType: sub.authType, credential: "", baseUrl: sub.baseUrl ?? "" };
        return (
          <div className="ds-mysubs-card" key={sub.provider} data-testid={`mysub-${sub.provider}`}>
            <div className="ds-mysubs-head">
              <div>
                <strong>{LABELS[sub.provider] ?? sub.provider}</strong>
                {sub.hasCredential ? (
                  <span className="ds-mono ds-muted" style={{ marginLeft: 8, fontSize: 12 }}>••••{sub.credentialLast4}</span>
                ) : null}
              </div>
              <Segmented
                label={`${sub.provider} routing mode`}
                value={d.mode}
                options={[
                  { value: "pooled", label: "DevSpace pooled" },
                  { value: "own", label: "My own" },
                ]}
                onChange={(mode) => setDrafts((prev) => ({ ...prev, [sub.provider]: { ...d, mode: mode as "pooled" | "own" } }))}
              />
            </div>

            {d.mode === "own" ? (
              <div className="ds-mysubs-fields">
                <input
                  className="ds-input"
                  type="password"
                  autoComplete="new-password"
                  placeholder={sub.hasCredential ? `Saved (••••${sub.credentialLast4}) — enter to replace` : "API key or subscription token"}
                  value={d.credential}
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [sub.provider]: { ...d, credential: e.target.value } }))}
                  aria-label={`${sub.provider} credential`}
                  data-testid={`mysub-cred-${sub.provider}`}
                />
                <input
                  className="ds-input"
                  placeholder="Custom base URL (optional)"
                  value={d.baseUrl}
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [sub.provider]: { ...d, baseUrl: e.target.value } }))}
                  aria-label={`${sub.provider} base URL`}
                  data-testid={`mysub-url-${sub.provider}`}
                />
              </div>
            ) : null}

            <div className="ds-mysubs-actions">
              <button
                className="ds-btn"
                type="button"
                disabled={busy === sub.provider}
                onClick={() => void save(sub.provider)}
                data-testid={`mysub-save-${sub.provider}`}
              >
                Save
              </button>
              {sub.hasCredential || sub.baseUrl ? (
                <>
                  <button
                    className="ds-btn"
                    type="button"
                    disabled={busy === sub.provider}
                    onClick={() => void testProvider(sub.provider)}
                    data-testid={`mysub-test-${sub.provider}`}
                  >
                    Test
                  </button>
                  <button
                    className="ds-btn"
                    type="button"
                    disabled={busy === sub.provider}
                    onClick={() => void remove(sub.provider)}
                    data-testid={`mysub-remove-${sub.provider}`}
                  >
                    Remove
                  </button>
                </>
              ) : null}
              {status[sub.provider] ? (
                <span className="ds-muted" style={{ fontSize: 12 }} data-testid={`mysub-status-${sub.provider}`}>
                  {status[sub.provider]}
                </span>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
