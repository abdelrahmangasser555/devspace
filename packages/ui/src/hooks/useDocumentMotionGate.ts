import { useEffect, useState } from "react";

/**
 * True when decorative motion (backdrop fans, pulses, drift bands) should pause:
 * hidden tab, unfocused window, or prefers-reduced-motion.
 */
export function useDocumentMotionGate() {
  const [hidden, setHidden] = useState(
    () => typeof document !== "undefined" && document.visibilityState === "hidden",
  );
  const [focused, setFocused] = useState(() => (typeof document !== "undefined" ? document.hasFocus() : true));
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const onVisibility = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => setReduced(query.matches);
    onMotion();
    query.addEventListener("change", onMotion);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      query.removeEventListener("change", onMotion);
    };
  }, []);

  const paused = hidden || !focused || reduced;
  return { paused, hidden, focused, reduced };
}