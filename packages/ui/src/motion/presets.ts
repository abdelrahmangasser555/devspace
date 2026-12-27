/** Shared motion tokens so panels, popovers, and dock transitions feel consistent. */
export const dsSpringLayout = { type: "spring", stiffness: 260, damping: 30, mass: 0.9 } as const;
export const dsSpringSurface = { type: "spring", stiffness: 240, damping: 30, mass: 0.9 } as const;
export const dsSpringPopover = { type: "spring", stiffness: 420, damping: 34 } as const;
export const dsSpringControl = { type: "spring", stiffness: 500, damping: 38 } as const;
export const dsSpringDock = { type: "spring", stiffness: 420, damping: 26 } as const;
export const dsSpringMeter = { type: "spring", stiffness: 520, damping: 22 } as const;

export const dsFadePanel = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0, transition: { delay: 0.12, duration: 0.28, ease: [0.22, 1, 0.36, 1] as const } },
  exit: { opacity: 0, transition: { duration: 0.1 } },
} as const;

export const dsPopoverMotion = {
  initial: { opacity: 0, y: -6, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -6, scale: 0.98 },
  transition: dsSpringPopover,
} as const;