import { useEffect, useMemo, useSyncExternalStore } from "react";
import { createApiClient } from "@devspace/api-client";
import { createDashboardSession } from "@devspace/dashboard-core";
import { AppShell, SignInPanel } from "@devspace/ui";
import { getApiBase, setApiBase, tauriTransport } from "./transport.js";

export function App() {
  const session = useMemo(
    () =>
      createDashboardSession({
        kind: "dev-box",
        client: createApiClient(tauriTransport()),
        getApiBase,
        setApiBase,
      }),
    [],
  );
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);

  useEffect(() => {
    void session.load();
  }, [session]);

  if (state.status !== "signed-in" || !state.user || !state.permissions) {
    return (
      <SignInPanel
        title="DevSpace dev-box"
        apiBaseUrl={state.apiBaseUrl}
        apiBaseEditable
        busy={state.busy || state.status === "loading"}
        error={state.error}
        twoFactor={state.status === "two-factor"}
        setupRequired={state.status === "setup-2fa"}
        setupSecret={state.setupSecret}
        onApiBaseUrlChange={(value) => {
          void session.setApiBaseUrl(value);
        }}
        onSignIn={(email, password) => session.signIn(email, password)}
        onVerifyTwoFactor={(code) => session.verifyTwoFactor(code)}
        onStartSetup={() => session.startTwoFactorSetup()}
        onConfirmSetup={(code) => session.confirmTwoFactorSetup(code)}
      />
    );
  }

  return (
    <AppShell
      title="Dev Box"
      user={state.user}
      permissions={state.permissions}
      nav={state.nav}
      onSignOut={() => {
        void session.signOut();
      }}
    />
  );
}
