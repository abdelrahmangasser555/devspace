import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createAdminCore, visibleAdminSections } from "@devspace/admin-core";
import { createApiClient } from "@devspace/api-client";
import { createDashboardSession } from "@devspace/dashboard-core";
import { AppShell, SignInPanel } from "@devspace/ui";
import { getApiBase, setApiBase, tauriTransport } from "./transport.js";

export function App() {
  const client = useMemo(() => createApiClient(tauriTransport()), []);
  const admin = useMemo(() => createAdminCore(client), [client]);
  const session = useMemo(
    () =>
      createDashboardSession({
        kind: "admin",
        client,
        getApiBase,
        setApiBase,
      }),
    [client],
  );
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const [features, setFeatures] = useState<string>("");
  const [defaults, setDefaults] = useState<string>("");
  const [releases, setReleases] = useState<string>("");
  const [stubError, setStubError] = useState<string | null>(null);

  useEffect(() => {
    void session.load();
  }, [session]);

  useEffect(() => {
    if (state.status !== "signed-in" || !state.permissions) return;
    const sections = visibleAdminSections(state.permissions);
    void (async () => {
      try {
        if (sections.some((item) => item.id === "features")) {
          const listed = await admin.listFeatures();
          setFeatures(listed.features.map((item) => `${item.id}:${item.enabled ? "on" : "off"}`).join(", "));
        }
        if (sections.some((item) => item.id === "defaults")) {
          const loaded = await admin.defaults();
          setDefaults(
            `${loaded.defaults.apps.join("+")} · ${loaded.defaults.openbotInstance.displayName}`,
          );
        }
        if (sections.some((item) => item.id === "releases")) {
          const loaded = await admin.listReleases("t3code");
          setReleases(loaded.current ? loaded.current.version : "none");
        }
        setStubError(null);
      } catch (error) {
        setStubError(error instanceof Error ? error.message : "Could not load admin control data.");
      }
    })();
  }, [admin, state.permissions, state.status]);

  if (state.status !== "signed-in" || !state.user || !state.permissions) {
    return (
      <SignInPanel
        title="DevSpace admin"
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

  const sections = visibleAdminSections(state.permissions);

  return (
    <AppShell
      title="Admin"
      user={state.user}
      permissions={state.permissions}
      nav={sections}
      onSignOut={() => {
        void session.signOut();
      }}
    >
      <p className="muted">Admin control stubs. Designed screens wait for owner approval.</p>
      {stubError ? <p>{stubError}</p> : null}
      {features ? <p>Features: {features}</p> : null}
      {defaults ? <p>Defaults: {defaults}</p> : null}
      {releases ? <p>T3 Code release: {releases}</p> : null}
    </AppShell>
  );
}
