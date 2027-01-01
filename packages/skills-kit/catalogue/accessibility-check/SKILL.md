---
name: accessibility-check
description: Check a UI for keyboard access, names, contrast, and motion. Use when the user asks for an accessibility review, a11y pass, or to fix focus and labels.
category: quality
tags:
  - accessibility
  - a11y
---

# Accessibility check

Check the screens that changed. Prefer native semantics over extra ARIA.

## Steps

1. Identify the interactive surfaces in the diff (buttons, dialogs, lists, forms).
2. Keyboard: every action is reachable, focus order matches the layout, Esc closes overlays, and focus returns.
3. Names: buttons and inputs have an accessible name. Images that convey meaning have text alternatives; decorative images do not.
4. Contrast and motion: text meets a reasonable contrast on the real theme tokens. Honour `prefers-reduced-motion` where the app already pauses animation.
5. Report issues with a locator (role + name) and a fix. Do not restyle the whole app.

## Done when

- Blocking keyboard and naming issues are fixed or listed with a reason.
- Reduced-motion behaviour is unchanged or improved, not removed.
