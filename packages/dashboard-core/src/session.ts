import { ApiError, type ApiClient } from "@devspace/api-client";
import {
  isTwoFactorChallenge,
  type MeUser,
  type PermissionsResponse,
} from "@devspace/contracts";
import { adminNav, devBoxNav, type NavItem } from "./nav.js";

export type DashboardKind = "admin" | "dev-box";

export type SessionStatus = "loading" | "signed-out" | "two-factor" | "setup-2fa" | "signed-in";

export type SessionState = {
  status: SessionStatus;
  apiBaseUrl: string;
  user: MeUser | null;
  permissions: PermissionsResponse | null;
  nav: NavItem[];
  challengeToken: string | null;
  setupSecret: string | null;
  error: string | null;
  busy: boolean;
};

export type DashboardSessionOptions = {
  kind: DashboardKind;
  client: ApiClient;
  defaultApiBaseUrl?: string;
  getApiBase?: () => Promise<string>;
  setApiBase?: (url: string) => Promise<string>;
};

export type DashboardSession = {
  getState(): SessionState;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  setApiBaseUrl(url: string): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  verifyTwoFactor(code: string): Promise<void>;
  startTwoFactorSetup(): Promise<void>;
  confirmTwoFactorSetup(code: string): Promise<void>;
  signOut(): Promise<void>;
};

function messageOf(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message;
  return "Request failed.";
}

export function createDashboardSession(options: DashboardSessionOptions): DashboardSession {
  const listeners = new Set<() => void>();
  let state: SessionState = {
    status: "loading",
    apiBaseUrl: options.defaultApiBaseUrl ?? "http://127.0.0.1:3001",
    user: null,
    permissions: null,
    nav: [],
    challengeToken: null,
    setupSecret: null,
    error: null,
    busy: false,
  };

  function emit(patch: Partial<SessionState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }

  function navFor(permissions: PermissionsResponse): NavItem[] {
    return options.kind === "admin" ? adminNav(permissions) : devBoxNav(permissions);
  }

  async function run(action: () => Promise<void>) {
    emit({ busy: true, error: null });
    try {
      await action();
    } catch (error) {
      emit({ error: messageOf(error) });
    } finally {
      emit({ busy: false });
    }
  }

  async function loadSession() {
    const me = await options.client.me();
    if (me.user.twoFactorSetupRequired) {
      emit({
        status: "setup-2fa",
        user: me.user,
        permissions: null,
        nav: [],
        challengeToken: null,
      });
      return;
    }
    const permissions = await options.client.permissions();
    emit({
      status: "signed-in",
      user: me.user,
      permissions,
      nav: navFor(permissions),
      challengeToken: null,
      setupSecret: null,
    });
  }

  return {
    getState() {
      return state;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async load() {
      emit({ status: "loading", error: null });
      try {
        if (options.getApiBase) {
          emit({ apiBaseUrl: await options.getApiBase() });
        }
        await loadSession();
      } catch {
        emit({
          status: "signed-out",
          user: null,
          permissions: null,
          nav: [],
        });
      }
    },
    async setApiBaseUrl(url: string) {
      const previous = state.apiBaseUrl;
      emit({ apiBaseUrl: url });
      if (!options.setApiBase) return;
      try {
        const saved = await options.setApiBase(url);
        if (saved !== previous) {
          emit({
            apiBaseUrl: saved,
            status: "signed-out",
            user: null,
            permissions: null,
            nav: [],
            challengeToken: null,
            setupSecret: null,
          });
        } else {
          emit({ apiBaseUrl: saved });
        }
      } catch (error) {
        emit({ error: messageOf(error) });
      }
    },
    async signIn(email: string, password: string) {
      await run(async () => {
        if (options.setApiBase) {
          const saved = await options.setApiBase(state.apiBaseUrl);
          emit({ apiBaseUrl: saved });
        }
        const result = await options.client.signIn(email, password);
        if (isTwoFactorChallenge(result)) {
          emit({ status: "two-factor", challengeToken: result.challengeToken, user: null, permissions: null });
          return;
        }
        await loadSession();
      });
    },
    async verifyTwoFactor(code: string) {
      await run(async () => {
        if (!state.challengeToken) return;
        await options.client.verifyTwoFactor(state.challengeToken, code);
        await loadSession();
      });
    },
    async startTwoFactorSetup() {
      await run(async () => {
        const setup = await options.client.setupTwoFactor();
        emit({ setupSecret: setup.secret, status: "setup-2fa" });
      });
    },
    async confirmTwoFactorSetup(code: string) {
      await run(async () => {
        await options.client.confirmTwoFactor(code);
        await loadSession();
      });
    },
    async signOut() {
      await run(async () => {
        await options.client.signOut();
        emit({
          status: "signed-out",
          user: null,
          permissions: null,
          nav: [],
          challengeToken: null,
          setupSecret: null,
        });
      });
    },
  };
}
