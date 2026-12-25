import { useEffect, useState } from "react";
import { DesktopShell, SignInPanel, ActivityIcon, CpuIcon, WifiIcon, RadialMeterChart, MicroSparkline } from "@devspace/ui";
import {
  confirmTwoFactorSetup,
  createToken,
  loadCore,
  refreshDashboard,
  revokeToken,
  setCoreApiBase,
  signIn,
  signOut,
  startTwoFactorSetup,
  verifyTwoFactor,
  type CoreSnapshot,
} from "./transport.js";
import { devBoxApps, devBoxPolicy } from "./desktop-apps.js";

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

  async function run(action: () => Promise<CoreSnapshot>) {
    setBusy(true);
    try {
      setState(await action());
    } catch (error) {
      setState((current) => ({
        ...current,
        status: current.status === "loading" ? "signed-out" : current.status,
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

  const subs = state.subscriptions;
  const remaining = subs.length ? Math.round(subs.reduce((sum, s) => sum + s.remainingPercent, 0) / subs.length) : 0;
  const apps = devBoxApps({
    userName: state.user.name,
    userEmail: state.user.email,
    region: state.user.regionId,
    subscriptions: subs,
    tokens: state.tokens,
    issuedSecret: state.issuedToken?.secret ?? null,
    busy,
    error: state.error,
    onRefresh: () => void run(refreshDashboard),
    onCreateToken: async (name) => {
      await run(() => createToken(name));
    },
    onRevokeToken: async (id) => {
      await run(() => revokeToken(id));
    },
  });

  return (
    <DesktopShell
      surface="dev-box"
      workspaceSuffix="DEV-BOX"
      apps={apps}
      policy={devBoxPolicy(state.user.regionId)}
      userName={state.user.name}
      onSignOut={() => void run(signOut)}
      info="DevSpace dev-box desktop. Built-in apps open over the live background. G3 Code and OpenBot launch as native apps."
      indicators={[
        {
          id: "health",
          label: "System",
          value: "OK",
          tone: "ok",
          glyph: <CpuIcon size={15} />,
          popover: (
            <>
              <div className="ds-kv"><span>Box</span><strong>online</strong></div>
              <div className="ds-kv"><span>Session</span><strong>active</strong></div>
            </>
          ),
        },
        {
          id: "network",
          label: "Network",
          value: "API",
          tone: state.error ? "warn" : "ok",
          glyph: <WifiIcon size={15} />,
          popover: (
            <>
              <div className="ds-kv"><span>API</span><strong>{state.apiBaseUrl.replace(/^https?:\/\//, "")}</strong></div>
              <div className="ds-kv"><span>Proxy</span><strong>{state.proxyBaseUrl.replace(/^https?:\/\//, "")}</strong></div>
            </>
          ),
        },
        {
          id: "quota",
          label: "Allowance",
          value: `${remaining}%`,
          tone: remaining < 20 ? "warn" : "neutral",
          meter: remaining,
          glyph: <ActivityIcon size={15} />,
          popover: (
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <RadialMeterChart
                size={96}
                items={subs.length ? subs.map((s) => ({ label: s.label, value: s.remainingPercent })) : [{ label: "none", value: 0 }]}
                centerValue={`${remaining}%`}
              />
              <div style={{ flex: 1 }}>
                {subs.map((s) => (
                  <div className="ds-kv" key={s.provider}>
                    <span>{s.label}</span>
                    <strong>{s.remainingPercent}%</strong>
                  </div>
                ))}
                <div style={{ marginTop: 8 }}>
                  <MicroSparkline values={subs.map((s) => s.remainingPercent).concat([remaining])} width={120} />
                </div>
              </div>
            </div>
          ),
        },
      ]}
    />
  );
}
