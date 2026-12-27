import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import { browserPreferencesStorage, loadUserPreferences, saveUserPreferences } from "./config/resolve.js";
import type { DesktopSurface } from "./config/types.js";
import { SignInAssistant } from "./SignInAssistant.js";
import { getTheme, listThemes, themeCssVariables } from "./theme/registry.js";
import { DesktopBackdrop, DEFAULT_SCENE_ID } from "./backdrop/DesktopBackdrop.js";
import { findAccent } from "./theme/accents.js";

type SignInPanelProps = {
  title: string;
  apiBaseUrl: string;
  apiBaseEditable?: boolean;
  busy?: boolean;
  error?: string | null;
  twoFactor?: boolean;
  setupRequired?: boolean;
  setupSecret?: string | null;
  surface?: DesktopSurface;
  onApiBaseUrlChange?: (value: string) => void;
  onSignIn: (email: string, password: string) => Promise<void> | void;
  onVerifyTwoFactor: (code: string) => Promise<void> | void;
  onStartSetup?: () => Promise<void> | void;
  onConfirmSetup?: (code: string) => Promise<void> | void;
};

export function SignInPanel(props: SignInPanelProps) {
  const storage = useMemo(() => browserPreferencesStorage(), []);
  const prefsKey = props.surface ? `devspace.desktop.prefs.${props.surface}` : "devspace.desktop.prefs.dev-box";
  const [themeId, setThemeId] = useState(() => loadUserPreferences(storage, prefsKey).themeId);
  const [accentByTheme, setAccentByTheme] = useState(() => loadUserPreferences(storage, prefsKey).accentByTheme);
  const [email, setEmail] = useState("admin@devspace.local");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");

  const theme = useMemo(() => getTheme(themeId), [themeId]);
  const accent = findAccent(theme.accents, accentByTheme[themeId] ?? theme.defaultAccentId);
  const sceneId = theme.defaultSceneId ?? DEFAULT_SCENE_ID;

  const shellStyle = useMemo(
    () =>
      ({
        ...themeCssVariables(theme, accent?.id),
        "--ds-signin-accent": accent?.color ?? "var(--ds-accent)",
      }) as CSSProperties,
    [theme, accent],
  );

  const persistTheme = useCallback(
    (nextThemeId: string) => {
      setThemeId(nextThemeId);
      const current = loadUserPreferences(storage, prefsKey);
      saveUserPreferences(storage, prefsKey, { ...current, themeId: nextThemeId });
      setAccentByTheme(current.accentByTheme);
    },
    [storage, prefsKey],
  );

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", themeId);
    return () => {
      document.documentElement.removeAttribute("data-theme");
    };
  }, [themeId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (props.setupRequired) {
      await props.onConfirmSetup?.(code);
      return;
    }
    if (props.twoFactor) {
      await props.onVerifyTwoFactor(code);
      return;
    }
    await props.onSignIn(email, password);
  }

  const phase = props.setupRequired ? "setup" : props.twoFactor ? "2fa" : "credentials";
  const submitLabel =
    props.busy ? "Working…" : phase === "2fa" || phase === "setup" ? "Verify" : "Sign in";

  return (
    <div className="ds-signin" data-theme={themeId} style={shellStyle}>
      <DesktopBackdrop sceneId={sceneId} paused={false} />
      <div className="ds-signin-scrim" aria-hidden="true" />

      <div className="ds-signin-layout">
        <section className="ds-signin-hero" aria-label="Devsist">
          <SignInAssistant themeId={themeId} busy={props.busy} />
          <p className="ds-signin-assistant-name">Devsist</p>
          <p className="ds-signin-assistant-hint">
            {themeId === "gaming" ? "Eyes on you. Sign in when ready." : "Your assistant on this box."}
          </p>
        </section>

        <form className="ds-signin-card" onSubmit={(event) => void submit(event)} aria-labelledby="ds-signin-title">
          <header className="ds-signin-card-head">
            <h1 id="ds-signin-title">{props.title}</h1>
            <span className="ds-signin-theme-pill">{theme.name}</span>
          </header>

          {props.apiBaseEditable ? (
            <label className="ds-signin-field">
              <span>API</span>
              <input
                value={props.apiBaseUrl}
                onChange={(event) => props.onApiBaseUrlChange?.(event.target.value)}
                autoComplete="url"
                spellCheck={false}
              />
            </label>
          ) : (
            <p className="ds-signin-meta">API · {props.apiBaseUrl.replace(/^https?:\/\//, "")}</p>
          )}

          {phase === "credentials" ? (
            <>
              <label className="ds-signin-field">
                <span>Email</span>
                <input value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" />
              </label>
              <label className="ds-signin-field">
                <span>Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                />
              </label>
            </>
          ) : (
            <>
              {phase === "setup" ? (
                <div className="ds-signin-callout">
                  {props.setupSecret ? (
                    <p className="ds-signin-meta">Authenticator secret · {props.setupSecret}</p>
                  ) : (
                    <button type="button" className="ds-btn" onClick={() => void props.onStartSetup?.()}>
                      Start two-factor setup
                    </button>
                  )}
                </div>
              ) : (
                <p className="ds-signin-meta">Authenticator code</p>
              )}
              <label className="ds-signin-field">
                <span>Code</span>
                <input value={code} onChange={(event) => setCode(event.target.value)} autoComplete="one-time-code" inputMode="numeric" />
              </label>
            </>
          )}

          {props.error ? <p className="ds-signin-error" role="alert">{props.error}</p> : null}

          <div className="ds-signin-actions">
            <button type="submit" className="ds-btn ds-btn-primary" disabled={props.busy}>
              {submitLabel}
            </button>
          </div>

          <div className="ds-signin-themes" role="group" aria-label="Theme preview">
            {listThemes().map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`ds-signin-theme-btn ${entry.id === themeId ? "is-active" : ""}`}
                aria-pressed={entry.id === themeId}
                onClick={() => persistTheme(entry.id)}
              >
                {entry.name}
              </button>
            ))}
          </div>
        </form>
      </div>
    </div>
  );
}