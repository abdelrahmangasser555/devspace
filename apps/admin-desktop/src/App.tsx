import { useEffect, useMemo, useState } from "react";
import { ApiError, createApiClient } from "@devspace/api-client";
import { isTwoFactorChallenge, type MeUser, type PermissionsResponse } from "@devspace/contracts";
import { AppShell, SignInPanel, type NavItem } from "@devspace/ui";
import { getApiBase, setApiBase, tauriTransport } from "./transport.js";

function navFor(permissions: PermissionsResponse): NavItem[] {
  const items: NavItem[] = [];
  const held = new Set(permissions.permissions.map((grant) => grant.permission));
  if (permissions.isOwner || held.has("users.view")) items.push({ id: "users", label: "Users" });
  if (permissions.isOwner || held.has("roles.view")) items.push({ id: "roles", label: "Roles" });
  if (permissions.isOwner || held.has("usage.view")) items.push({ id: "usage", label: "Usage" });
  if (permissions.isOwner || held.has("history.view")) items.push({ id: "history", label: "History" });
  if (permissions.isOwner || held.has("servers.view")) items.push({ id: "servers", label: "Servers" });
  return items;
}

export function App() {
  const client = useMemo(() => createApiClient(tauriTransport()), []);
  const [apiBaseUrl, setApiBaseUrl] = useState("http://127.0.0.1:3001");
  const [user, setUser] = useState<MeUser | null>(null);
  const [permissions, setPermissions] = useState<PermissionsResponse | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [setupSecret, setSetupSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadSession() {
    const me = await client.me();
    setUser(me.user);
    if (me.user.twoFactorSetupRequired) return;
    setPermissions(await client.permissions());
  }

  useEffect(() => {
    void getApiBase()
      .then(setApiBaseUrl)
      .catch(() => undefined);
    void loadSession().catch(() => {
      setUser(null);
      setPermissions(null);
    });
  }, [client]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!user || user.twoFactorSetupRequired || !permissions) {
    return (
      <SignInPanel
        title="DevSpace admin"
        apiBaseUrl={apiBaseUrl}
        apiBaseEditable
        busy={busy}
        error={error}
        twoFactor={Boolean(challenge)}
        setupRequired={Boolean(user?.twoFactorSetupRequired)}
        setupSecret={setupSecret}
        onApiBaseUrlChange={(value) => {
          setApiBaseUrl(value);
          void setApiBase(value).catch((err: unknown) => {
            setError(err instanceof Error ? err.message : "Could not save the API address.");
          });
        }}
        onSignIn={(email, password) =>
          run(async () => {
            await setApiBase(apiBaseUrl);
            const result = await client.signIn(email, password);
            if (isTwoFactorChallenge(result)) {
              setChallenge(result.challengeToken);
              return;
            }
            await loadSession();
          })
        }
        onVerifyTwoFactor={(code) =>
          run(async () => {
            if (!challenge) return;
            await client.verifyTwoFactor(challenge, code);
            setChallenge(null);
            await loadSession();
          })
        }
        onStartSetup={() =>
          run(async () => {
            const setup = await client.setupTwoFactor();
            setSetupSecret(setup.secret);
          })
        }
        onConfirmSetup={(code) =>
          run(async () => {
            await client.confirmTwoFactor(code);
            await loadSession();
          })
        }
      />
    );
  }

  return (
    <AppShell
      title="Admin"
      user={user}
      permissions={permissions}
      nav={navFor(permissions)}
      onSignOut={() =>
        run(async () => {
          await client.signOut();
          setUser(null);
          setPermissions(null);
        })
      }
    />
  );
}
