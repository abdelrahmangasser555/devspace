import { useEffect, useState } from "react";
import { CloseIcon, SparklesIcon } from "../icons/animated/index.js";

export type OnboardingTourProps = {
  open: boolean;
  onComplete: () => void;
  onOpenCommandPalette?: () => void;
  onOpenSettings?: () => void;
};

type TourStep = {
  title: string;
  body: string;
  hint: string;
  actionLabel?: string;
  action?: "cmdk" | "settings";
};

const STEPS: TourStep[] = [
  {
    title: "Welcome to DevSpace",
    body: "Your Dev Box keeps your code, personal Brain, skills, and studio players in one fast desktop. Click any app in the dock below, or right-click an app icon for quick controls.",
    hint: "Tip: Hover widgets on the desktop to drag or customise your layout.",
  },
  {
    title: "Jump anywhere with Ctrl+K",
    body: "Press Ctrl+K (or ⌘K) at any time to search apps, Explorer projects, Skills, Brain notes, Studio decks and finance models, or run quick actions.",
    hint: "Shortcut: Ctrl+K · Esc to close",
    actionLabel: "Try Command Palette",
    action: "cmdk",
  },
  {
    title: "Personal Brain & Studio Players",
    body: "Track your daily briefing, projects, journal and EGP cashflow in Brain, and open videos, slide decks, spreadsheets and financial projections directly in the built-in players.",
    hint: "Double-click files in Explorer to open them in the right player.",
  },
  {
    title: "Themes, Window Modes & Comfort",
    body: "Switch between Gaming and Comfy themes, maximise any window with Alt+M, or enable Reduced Motion, High Contrast and Large Text in Settings.",
    hint: "You can replay this tour any time from Settings or Ctrl+K.",
    actionLabel: "Open Settings",
    action: "settings",
  },
];

export function OnboardingTour(props: OnboardingTourProps) {
  const { open, onComplete, onOpenCommandPalette, onOpenSettings } = props;
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onComplete();
      } else if (e.key === "ArrowRight") {
        setStep((s) => Math.min(STEPS.length - 1, s + 1));
      } else if (e.key === "ArrowLeft") {
        setStep((s) => Math.max(0, s - 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onComplete]);

  if (!open) return null;
  const current = STEPS[step]!;
  const isLast = step === STEPS.length - 1;

  return (
    <aside className="ds-tour" role="dialog" aria-label="Welcome tour" aria-live="polite">
      <div className="ds-tour-head">
        <span className="ds-tour-badge">
          <SparklesIcon size={12} />
          Step {step + 1} of {STEPS.length}
        </span>
        <button type="button" className="ds-tour-close" aria-label="Dismiss welcome tour" onClick={onComplete}>
          <CloseIcon size={14} />
        </button>
      </div>
      <h3 className="ds-tour-title">{current.title}</h3>
      <p className="ds-tour-body">{current.body}</p>
      <p className="ds-tour-hint">{current.hint}</p>

      <div className="ds-tour-dots" aria-hidden="true">
        {STEPS.map((_, idx) => (
          <span key={idx} className={`ds-tour-dot${idx === step ? " is-active" : ""}`} />
        ))}
      </div>

      <div className="ds-tour-actions">
        {current.action && current.actionLabel ? (
          <button
            type="button"
            className="ds-btn"
            onClick={() => {
              onComplete();
              if (current.action === "cmdk") onOpenCommandPalette?.();
              if (current.action === "settings") onOpenSettings?.();
            }}
          >
            {current.actionLabel}
          </button>
        ) : (
          <button type="button" className="ds-btn" onClick={onComplete}>
            Skip tour
          </button>
        )}
        <div className="ds-tour-nav">
          {step > 0 ? (
            <button type="button" className="ds-btn" onClick={() => setStep((s) => s - 1)}>
              Back
            </button>
          ) : null}
          <button
            type="button"
            className="ds-btn ds-btn-primary"
            onClick={() => (isLast ? onComplete() : setStep((s) => s + 1))}
          >
            {isLast ? "Get started" : "Next"}
          </button>
        </div>
      </div>
    </aside>
  );
}
