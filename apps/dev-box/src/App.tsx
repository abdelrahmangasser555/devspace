import { useEffect, useState, type FormEvent } from "react";
import { AppShell, SignInPanel } from "@devspace/ui";
import {
  confirmTwoFactorSetup,
  createToken,
  loadCore,
  loadProxyUsage,
  refreshDashboard,
  revokeToken,
  setCoreApiBase,
  signIn,
  signOut,
  startTwoFactorSetup,
  verifyTwoFactor,
  type CoreSnapshot,
  type ProviderSubscription,
} from "./transport.js";

const emptySnapshot: CoreSnapshot = {
  status: "loading",
  apiBaseUrl: "http://127.0.0.1:3001",
  proxyBaseUrl: "http://127.0.0.1:8080",
  user: null,
  permissions: null,
  setupSecret: null,
  setupOtpauthUrl: null,
  recoveryCodes: null,
  tokens: [],
  subscriptions: [],
  issuedToken: null,
  error: null,
};

export function App() {
  const [state, setState] = useState<CoreSnapshot>(emptySnapshot);
  const [busy, setBusy] = useState(false);
  const [tokenName, setTokenName] = useState("default");
  const [proxyToken, setProxyToken] = useState("");
  const [proxySubscriptions, setProxySubscriptions] = useState<ProviderSubscription[] | null>(null);

  async function run(action: () => Promise<CoreSnapshot>) {
    setBusy(true);
    try {
      setState(await action());
    } catch (error) {
      setState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "Request failed.",
      }));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void run(loadCore);
  }, []);

  if (state.status !== "signed-in" || !state.user || !state.permissions) {
    return (
      <SignInPanel
        title="DevSpace dev-box"
        apiBaseUrl={state.apiBaseUrl}
        apiBaseEditable
        busy={busy || state.status === "loading"}
        error={state.error}
        twoFactor={state.status === "two-factor"}
        setupRequired={state.status === "setup-2fa"}
        setupSecret={state.setupSecret}
        onApiBaseUrlChange={(value) => {
          void setCoreApiBase(value)
            .then(() => loadCore())
            .then(setState)
            .catch((error: unknown) => {
              setState((current) => ({
                ...current,
                error: error instanceof Error ? error.message : "Request failed.",
              }));
            });
        }}
        onSignIn={(email, password) => run(() => signIn(email, password))}
        onVerifyTwoFactor={(code) => run(() => verifyTwoFactor(code))}
        onStartSetup={() => run(startTwoFactorSetup)}
        onConfirmSetup={(code) => run(() => confirmTwoFactorSetup(code))}
      />
    );
  }

  async function onCreateToken(event: FormEvent) {
    event.preventDefault();
    await run(() => createToken(tokenName));
  }

  async function onLoadProxyUsage(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      setProxySubscriptions(await loadProxyUsage(proxyToken));
    } catch (error) {
      setState((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "Request failed.",
      }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell
      title="Dev Box"
      user={state.user}
      permissions={state.permissions}
      nav={[
        { id: "usage", label: "Usage" },
        { id: "tokens", label: "Tokens" },
      ]}
      onSignOut={() => {
        void run(signOut);
      }}
    >
      <p className="muted">Functional stub. Designed screens wait for owner approval.</p>
      {state.error ? <p className="error">{state.error}</p> : null}
      {state.recoveryCodes ? (
        <section>
          <h2>Recovery codes</h2>
          <p className="muted">Shown once after two-factor setup.</p>
          <ul>
            {state.recoveryCodes.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h2>Pooled allowance</h2>
        <p className="muted">Each provider is one locked default subscription. Percentages remaining only.</p>
        <button type="button" disabled={busy} onClick={() => void run(refreshDashboard)}>
          Refresh usage
        </button>
        {state.subscriptions.length === 0 ? <p className="muted">No allowance meters yet.</p> : null}
        {state.subscriptions.map((subscription) => (
          <article key={subscription.provider} className="user-card">
            <strong>
              {subscription.label} · locked default subscription
            </strong>
            <div>{subscription.remainingPercent}% remaining</div>
            <ul>
              {subscription.meters.map((meter) => (
                <li key={meter.meterId}>
                  {meter.label}: {meter.remainingPercent}% remaining
                </li>
              ))}
            </ul>
          </article>
        ))}
      </section>

      <section>
        <h2>AI proxy usage</h2>
        <p className="muted">Reads GET /v1/usage with a DevSpace token. The session cookie is not sent.</p>
        <form onSubmit={(event) => void onLoadProxyUsage(event)}>
          <label className="field">
            DevSpace token
            <input value={proxyToken} onChange={(event) => setProxyToken(event.target.value)} />
          </label>
          <button type="submit" disabled={busy}>
            Load proxy usage
          </button>
        </form>
        {proxySubscriptions?.map((subscription) => (
          <article key={`proxy-${subscription.provider}`} className="user-card">
            <strong>
              {subscription.label} · locked default subscription
            </strong>
            <div>{subscription.remainingPercent}% remaining</div>
            <ul>
              {subscription.meters.map((meter) => (
                <li key={meter.meterId}>
                  {meter.label}: {meter.remainingPercent}% remaining
                </li>
              ))}
            </ul>
          </article>
        ))}
      </section>

      <section>
        <h2>DevSpace tokens</h2>
        <form onSubmit={(event) => void onCreateToken(event)}>
          <label className="field">
            Token name
            <input value={tokenName} onChange={(event) => setTokenName(event.target.value)} />
          </label>
          <button type="submit" disabled={busy}>
            Create token
          </button>
        </form>
        {state.issuedToken ? (
          <label className="field">
            New token secret (shown once)
            <input className="token-secret" readOnly value={state.issuedToken.secret} />
          </label>
        ) : null}
        <ul>
          {state.tokens.map((token) => (
            <li key={token.id}>
              {token.name} · {token.token_prefix}
              {token.revoked_at ? " · revoked" : ""}
              {!token.revoked_at ? (
                <button type="button" disabled={busy} onClick={() => void run(() => revokeToken(token.id))}>
                  Revoke
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </AppShell>
  );
}
