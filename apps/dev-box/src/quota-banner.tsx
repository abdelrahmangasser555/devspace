import { useEffect, useState } from "react";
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
  const left = useCountdown(notice);

  useEffect(() => {
    const onQuota = (event: Event) => {
      const detail = (event as CustomEvent<QuotaNotice>).detail;
      if (!detail) return;
      setNotice(detail);
      toast.warn(detail.title + ": " + detail.message, 5000);
    };
    window.addEventListener(QUOTA_EVENT, onQuota);
    return () => window.removeEventListener(QUOTA_EVENT, onQuota);
  }, [toast]);

  if (!notice) return null;
  const tone = notice.kind === "allowance_exhausted" ? "danger" : "warn";
  return (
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
  );
}
