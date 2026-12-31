/**
 * Quota 429 states coming back from the AI proxy (and anything that forwards its body).
 * Proxy body: { type: "error", error: { type: "allowance_exhausted" | "fair_share" | "in_flight_limit", message } }
 */

export type QuotaKind = "allowance_exhausted" | "fair_share" | "in_flight_limit";

export type QuotaNotice = {
  kind: QuotaKind;
  title: string;
  message: string;
  /** Seconds until a retry makes sense. */
  retryAfterSec: number;
  /** Epoch ms when the notice was raised. */
  since: number;
  provider?: string;
};

export const QUOTA_EVENT = "devspace:quota";

const COPY: Record<QuotaKind, { title: string; message: string; retryAfterSec: number }> = {
  allowance_exhausted: {
    title: "Allowance used up",
    message: "Your DevSpace allowance for this provider is used up. It becomes available again when the allowance resets.",
    retryAfterSec: 60,
  },
  fair_share: {
    title: "Fair-share pause",
    message: "You are using more than your fair share of the pooled subscription while others are busy. Requests resume shortly.",
    retryAfterSec: 20,
  },
  in_flight_limit: {
    title: "Too many requests at once",
    message: "Too many of your requests are already in progress. Wait for one to finish, then try again.",
    retryAfterSec: 5,
  },
};

export function isQuotaKind(value: unknown): value is QuotaKind {
  return value === "allowance_exhausted" || value === "fair_share" || value === "in_flight_limit";
}

/** Parse a 429 response body (object or JSON text) into a quota notice, or null if it is not a quota error. */
export function parseQuotaError(
  status: number,
  body: unknown,
  options: { retryAfterHeader?: string | null; provider?: string; now?: number } = {},
): QuotaNotice | null {
  if (status !== 429) return null;
  let parsed: unknown = body;
  if (typeof body === "string") {
    try {
      parsed = JSON.parse(body);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as { error?: unknown; type?: unknown; code?: unknown };
  const inner = record.error && typeof record.error === "object" ? (record.error as { type?: unknown; message?: unknown }) : null;
  const kind = inner?.type ?? (typeof record.error === "string" ? record.error : undefined) ?? record.code;
  if (!isQuotaKind(kind)) return null;
  const copy = COPY[kind];
  const header = Number(options.retryAfterHeader);
  const retryAfterSec = Number.isFinite(header) && header > 0 ? Math.ceil(header) : copy.retryAfterSec;
  return {
    kind,
    title: copy.title,
    message: copy.message,
    retryAfterSec,
    since: options.now ?? Date.now(),
    provider: options.provider,
  };
}

export function secondsLeft(notice: QuotaNotice, now = Date.now()): number {
  return Math.max(0, Math.ceil((notice.since + notice.retryAfterSec * 1000 - now) / 1000));
}

export function announceQuota(notice: QuotaNotice): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<QuotaNotice>(QUOTA_EVENT, { detail: notice }));
}

/** Call from request helpers when a response fails. Announces quota 429s and returns the notice. */
export function noteFailedResponse(status: number, bodyText: string, retryAfterHeader?: string | null): QuotaNotice | null {
  const notice = parseQuotaError(status, bodyText, { retryAfterHeader });
  if (notice) announceQuota(notice);
  return notice;
}

/** True when an error message came from a quota 429, which the quota banner already explains. */
export function isQuotaMessage(message: string): boolean {
  if (/allowance_exhausted|fair_share|in_flight_limit/.test(message)) return true;
  return Object.values(COPY).some((copy) => message === copy.message || message === copy.title);
}
