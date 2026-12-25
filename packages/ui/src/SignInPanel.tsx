import { useState, type FormEvent } from "react";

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
  const [email, setEmail] = useState("admin@devspace.local");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");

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

  return (
    <form className="panel" onSubmit={(event) => void submit(event)}>
      <h1>{props.title}</h1>
      <p className="muted">Sign in with the DevSpace account. The server checks every permission.</p>
      {props.apiBaseEditable ? (
        <label className="field">
          API address
          <input
            value={props.apiBaseUrl}
            onChange={(event) => props.onApiBaseUrlChange?.(event.target.value)}
            autoComplete="url"
          />
        </label>
      ) : (
        <p className="muted">API: {props.apiBaseUrl}</p>
      )}
      {!props.twoFactor && !props.setupRequired ? (
        <>
          <label className="field">
            Email
            <input value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" />
          </label>
          <label className="field">
            Password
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
          {props.setupRequired ? (
            <>
              <p>Two-factor authentication must be set up before this account can continue.</p>
              {props.setupSecret ? <p>Secret: {props.setupSecret}</p> : (
                <button type="button" onClick={() => void props.onStartSetup?.()}>
                  Start two-factor setup
                </button>
              )}
            </>
          ) : (
            <p>Enter the 6-digit code from your authenticator app.</p>
          )}
          <label className="field">
            Code
            <input value={code} onChange={(event) => setCode(event.target.value)} autoComplete="one-time-code" />
          </label>
        </>
      )}
      {props.error ? <p className="error">{props.error}</p> : null}
      <div className="actions">
        <button type="submit" disabled={props.busy}>
          {props.busy ? "Working…" : props.twoFactor || props.setupRequired ? "Verify" : "Sign in"}
        </button>
      </div>
    </form>
  );
}
