import { useEffect, useState } from "react";

const PHRASES = ["sign in", "Handshake"] as const;

/** Fast type/delete; long hold on each phrase before switching. */
const TYPE_MS = 42;
const DELETE_MS = 26;
const HOLD_MS = 3200;
const BETWEEN_MS = 520;

export function SignInTypeTitle() {
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [text, setText] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const target = PHRASES[phraseIndex] ?? PHRASES[0];
    let timeout: ReturnType<typeof setTimeout>;

    if (!deleting && text === target) {
      timeout = setTimeout(() => setDeleting(true), HOLD_MS);
      return () => clearTimeout(timeout);
    }

    if (deleting && text === "") {
      timeout = setTimeout(() => {
        setDeleting(false);
        setPhraseIndex((index) => (index + 1) % PHRASES.length);
      }, BETWEEN_MS);
      return () => clearTimeout(timeout);
    }

    timeout = setTimeout(() => {
      setText((current) => {
        if (deleting) return target.slice(0, Math.max(0, current.length - 1));
        return target.slice(0, Math.min(target.length, current.length + 1));
      });
    }, deleting ? DELETE_MS : TYPE_MS);

    return () => clearTimeout(timeout);
  }, [text, deleting, phraseIndex]);

  return (
    <h1 id="ds-signin-title" className="ds-signin-type-title">
      <span className="ds-signin-type-sep">//</span>
      <span className="ds-signin-type-text" aria-live="polite">
        {text}
        <span className="ds-signin-type-cursor" aria-hidden="true" />
      </span>
    </h1>
  );
}