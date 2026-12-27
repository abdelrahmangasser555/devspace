import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import { SignInAssistant } from "./SignInAssistant.js";
import { DEFAULT_THEME_ID, getTheme, themeCssVariables } from "./theme/registry.js";
import { DesktopBackdrop } from "./backdrop/DesktopBackdrop.js";
import { findAccent } from "./theme/accents.js";

/** Sign-in is always Gaming; desktop theming starts after authentication. */
const SIGN_IN_THEME_ID = DEFAULT_THEME_ID;

type SignInPanelProps = {
  title: string;
  apiBaseUrl: string;
  apiBaseEditable?: boolean;
  busy?: boolean;
  error?: string | null;
  twoFactor?: boolean;
  setupRequired?: boolean;
  setupSecret?: string | null;
  onApiBaseUrlChange?: (value: string) => void;
  onSignIn: (email: string, password: string) => Promise<void> | void;
  onVerifyTwoFactor: (code: string) => Promise<void> | void;
  onStartSetup?: () => Promise<void> | void;
  onConfirmSetup?: (code: string) => Promise<void> | void;
};

export function SignInPanel(props: SignInPanelProps) {
  const theme = useMemo(() => getTheme(SIGN_IN_THEME_ID), []);
  const accent = findAccent(theme.accents, theme.defaultAccentId);
  const sceneId = theme.defaultSceneId ?? "gaming-turbo-rig";
  const accentColor = accent?.color ?? "#FF1E3C";

  const [email, setEmail] = useState("admin@devspace.local");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");

  const shellStyle = useMemo(
    () => themeCssVariables(theme, accent?.id) as CSSProperties,
    [theme, accent],
  );

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", SIGN_IN_THEME_ID);
    return () => {
      document.documentElement.removeAttribute("data-theme");
    };
  }, []);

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
    <div className="ds-signin ds-signin--gaming" data-theme={SIGN_IN_THEME_ID} style={shellStyle}>
      <DesktopBackdrop sceneId={sceneId} paused={false} />
      <div className="ds-signin-scrim" aria-hidden="true" />

      <div className="ds-signin-layout">
        <section className="ds-signin-hero" aria-label="Devsist">
          <SignInAssistant accentColor={accentColor} busy={props.busy} />
          <p className="ds-signin-assistant-name">Devsist</p>
          <p className="ds-signin-assistant-hint">Eyes on you. Sign in when ready.</p>
        </section>

        <form className="ds-signin-card" onSubmit={(event) => void submit(event)} aria-labelledby="ds-signin-title">
          <header className="ds-signin-card-head">
            <h1 id="ds-signin-title">{props.title}</h1>
            <span className="ds-signin-theme-pill">Gaming</span>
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
                    <button type="button" className="ds-signin-btn ds-signin-btn-ghost" onClick={() => void props.onStartSetup?.()}>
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
            <button type="submit" className="ds-signin-btn ds-signin-btn-primary" disabled={props.busy}>
              <span className="ds-signin-btn-glow" aria-hidden="true" />
              <span className="ds-signin-btn-label">{submitLabel}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}