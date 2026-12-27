/** Full intro stays under 10s. Page fades in only after the machine is live. */
export const BOOT_TIMINGS = {
  terminalTypeCharMs: 38,
  terminalHoldMs: 320,
  terminalFadeMs: 900,
  backdropIdleHoldMs: 700,
  fanSpinupMs: 5600,
  contentFadeMs: 1800,
  contentStartDelayMs: 3800,
} as const;