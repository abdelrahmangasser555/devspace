import { useEffect, useMemo, useState } from "react";
import { ApiError, cookieTransport, createApiClient } from "@devspace/api-client";
import { isTwoFactorChallenge, type MeUser, type PermissionsResponse } from "@devspace/contracts";
import { AppShell, SignInPanel, type NavItem } from "@devspace/ui";

const apiBaseUrl = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:3001";

function navFor(permissions: PermissionsResponse): NavItem[] {
  const items: NavItem[] = [];
  if (permissions.devboxEnabled) items.push({ id: "devbox", label: "Devbox" });
  if (permissions.admin) items.push({ id: "admin-note", label: "Admin access is on the desktop app" });
  return items;
}

export function App() {
  const client = useMemo(() => createApiClient(cookieTransport(apiBaseUrl)), []);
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

  if (!user || !permissions) {
    return (
      <SignInPanel
        title="DevSpace developer"
        apiBaseUrl={apiBaseUrl}
        busy={busy}
        error={error}
        twoFactor={Boolean(challenge)}
        setupRequired={Boolean(user?.twoFactorSetupRequired)}
        setupSecret={setupSecret}
        onSignIn={(email, password) =>
          run(async () => {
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
      title="Developer"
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
