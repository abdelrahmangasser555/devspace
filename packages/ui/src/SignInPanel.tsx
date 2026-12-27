import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import { SignInBrandHero } from "./SignInBrandHero.js";
import { SignInTypeTitle } from "./SignInTypeTitle.js";
import { DEFAULT_THEME_ID, getTheme, themeCssVariables } from "./theme/registry.js";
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
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [apiDraft, setApiDraft] = useState(props.apiBaseUrl);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    setApiDraft(props.apiBaseUrl);
  }, [props.apiBaseUrl]);

  function commitApiAddress() {
    if (!props.apiBaseEditable || !props.onApiBaseUrlChange) return;
    const next = apiDraft.trim();
    try {
      const parsed = new URL(next);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        setApiError("Use an http:// or https:// address.");
        return;
      }
      setApiError(null);
      props.onApiBaseUrlChange(parsed.origin + (parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/$/, "")));
    } catch {
      setApiError("Enter a complete API address before saving.");
    }
  }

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
      <div className="ds-signin-scrim" aria-hidden="true" />

      <div className="ds-signin-layout">
        <SignInBrandHero busy={props.busy} />

        <form className="ds-signin-card" onSubmit={(event) => void submit(event)} aria-labelledby="ds-signin-title">
          <div className="ds-signin-card-frame">
          <header className="ds-signin-card-head">
            <SignInTypeTitle />
          </header>

          {phase === "credentials" ? (
            <>
              {props.apiBaseEditable ? (
                <label className="ds-signin-field">
                  <span>API</span>
                  <span className="ds-signin-input-wrap">
                    <input
                      value={apiDraft}
                      onChange={(event) => setApiDraft(event.target.value)}
                      onBlur={() => commitApiAddress()}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          commitApiAddress();
                        }
                      }}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="http://127.0.0.1:3001"
                      aria-label="API address"
                    />
                  </span>
                  {apiError ? <span className="ds-signin-error">{apiError}</span> : null}
                </label>
              ) : null}
              <label className="ds-signin-field">
                <span>Email</span>
                <span className="ds-signin-input-wrap">
                  <input
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="username"
                    placeholder="you@example.com"
                    inputMode="email"
                  />
                </span>
              </label>
              <label className="ds-signin-field">
                <span>Password</span>
                <span className="ds-signin-input-wrap">
                  <input
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="current-password"
                  />
                </span>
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
                <span className="ds-signin-input-wrap">
                  <input
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    autoComplete="one-time-code"
                    inputMode="numeric"
                  />
                </span>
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
          </div>
        </form>
      </div>
    </div>
  );
}