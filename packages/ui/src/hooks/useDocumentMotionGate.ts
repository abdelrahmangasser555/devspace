import { useEffect, useState } from "react";

/**
 * True when decorative motion should pause: hidden/minimized tab, or prefers-reduced-motion.
 * Does not pause on window blur while the page stays visible.
 */
export function useDocumentMotionGate() {
  const [hidden, setHidden] = useState(
    () => typeof document !== "undefined" && document.visibilityState === "hidden",
  );
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const onVisibility = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => setReduced(query.matches);
    onMotion();
    query.addEventListener("change", onMotion);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      query.removeEventListener("change", onMotion);
    };
  }, []);

  return { paused: hidden || reduced, hidden, reduced };
}