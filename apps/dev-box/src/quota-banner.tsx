import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useToast } from "@devspace/ui";
import { QUOTA_EVENT, secondsLeft, type QuotaNotice } from "./quota.js";

function useCountdown(notice: QuotaNotice | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!notice) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [notice]);
  return notice ? secondsLeft(notice, now) : 0;
}

/** Inline banner + toast for quota 429s, with a retry-after countdown. */
export function QuotaBanner() {
  const toast = useToast();
  const [notice, setNotice] = useState<QuotaNotice | null>(null);
  const lastToast = useRef<string | null>(null);
  const lastToastAt = useRef(0);
  const left = useCountdown(notice);

  useEffect(() => {
    const onQuota = (event: Event) => {
      const detail = (event as CustomEvent<QuotaNotice>).detail;
      if (!detail) return;
      setNotice(detail);
      // One refresh can fail twice (summary + history); show one toast per notice.
      const key = detail.kind + ":" + detail.since;
      if (lastToast.current === detail.kind && Date.now() - lastToastAt.current < 1500) return;
      lastToast.current = detail.kind;
      lastToastAt.current = Date.now();
      void key;
      toast.warn(detail.title + ": " + detail.message, 5000);
    };
    window.addEventListener(QUOTA_EVENT, onQuota);
    return () => window.removeEventListener(QUOTA_EVENT, onQuota);
  }, [toast]);

  if (!notice) return null;
  const tone = notice.kind === "allowance_exhausted" ? "danger" : "warn";
  return createPortal(
    <div
      className={"ds-quota-banner is-" + tone}
      role="status"
      aria-live="polite"
      data-quota-kind={notice.kind}
      data-testid="quota-banner"
    >
      <span className="ds-quota-dot" aria-hidden="true" />
      <div className="ds-quota-copy">
        <strong>{notice.title}</strong>
        <span>{notice.message}</span>
      </div>
      <span className="ds-quota-countdown" data-testid="quota-countdown">
        {left > 0 ? "Retry in " + left + " s" : "You can retry now"}
      </span>
      <button type="button" className="ds-quota-dismiss" aria-label="Dismiss quota notice" onClick={() => setNotice(null)}>
        ×
      </button>
    </div>
  ,
    document.body,
  );
}
