# DevSpace product evaluation — desktop shell v4

Written after the v4 build of the shared OS desktop for `dev-box` and `admin-desktop` (PR #13, branch `feat/os-desktop-gaming-shell`). It is a candid review from the point of view of the developer who opens the dev-box every morning and the admin who runs the fleet, plus what automated end-user testing found.

## What a developer wants to see first

A developer opening the dev-box in the morning mostly wants four answers, fast:

1. **Can I start working?** Is my box healthy, is the API reachable, are my workspaces synced?
2. **How much AI do I have left?** Allowance remaining per provider, and whether I am burning it faster than usual.
3. **Where did I leave off?** Which workspace and branch, and a one-click way back into G3 Code.
4. **Is anything broken for me?** Connections expired, sync conflicts, uncommitted work.

The home desktop answers most of this without opening anything: the top bar shows box health, API status and the allowance meter; the Work Activity widget shows today's coding time and the branch per workspace; AI Consumption shows remaining allowance per provider; Quick Launch lists workspaces with their branches and G3 Code / OpenBot shortcuts. That is the right shape. The weak spot is that the most important action, *open this workspace in G3 Code*, is still a notice rather than a real launch (see gaps).

## What works well

- **The desktop feels like a place, not a dashboard.** Apps open framelessly over the live background with a light blur, and the dock stays put. Moving between apps is one click and Escape.
- **Themes are genuinely different.** Gaming (rough-edged twin turbines, chamfered dock, five accents), Sketchbook (paper, hand-drawn icons, taped widgets, pencil dock) and Studio (quiet dark glass) each change fonts, icons, dock shape, backdrop and sound profile. Adding a fourth theme is a registry entry.
- **Widgets are useful and behave.** Drag, resize, remove, add from the top-bar drawer, reset layout, and the layout survives a reload.
- **Sound haptics** give clicks, toggles, power-bar steps and widget drops a tactile response, tuned per theme, with volume and profile controls and a test row in Settings.
- **Admin Users** is now the best admin screen: one pod per user, in-place expansion, segmented power-bar quota meters per provider, region pills, access toggles, role and region permissions, and a 7-day usage chart.
- **Device X-Ray** turns Cluster into hardware blades that expand into per-core load, GPU/thermal, storage/network, pinned pods and a live telemetry stream.
- **RBAC is enforced on the server**, not just hidden in the UI: roles, region scope and capabilities are checked by the API, and user creation, role changes, quota changes, release promote/rollback and policy edits go through real routes.

## What a developer may not like

- **G3 Code and OpenBot do not launch yet.** Clicking them, or "Open in G3 Code" on a workspace, shows a notice until the native Tauri launcher is wired. For a daily driver this is the biggest missing piece.
- **Some numbers are estimates.** When no usage has been recorded, `/v1/usage/history` returns a deterministic estimate and the Usage page labels it "estimated · no recorded usage yet". Device X-Ray GPU, NVMe, thermal, wattage and history values come from node telemetry when present and are derived for display otherwise; hardware specs are a per-node table. These must be replaced by real node-agent sensors before anyone trusts them for decisions.
- **Work Activity is thin.** It shows time and branches but not commits, sessions or what changed. A developer would want "what did I do yesterday" at a glance.
- **Density.** The Gaming top bar packs many small readouts; on a laptop screen some labels are tiny. Sketchbook is the most readable of the three.
- **Preferences are local.** Theme, accent, sound and widget layout live in browser storage, so they do not follow the user to another machine yet (the preferences API exists but the desktop keeps layout locally).

## Bugs and friction found by end-user testing, and fixed

The Playwright end-user suite (`/workspace/ds25/e2e.py`, 28 checks across both apps against the live API) and visual review of the screenshots found:

| Issue | Effect for a real user | Fix |
| --- | --- | --- |
| Widget remove button could be covered by an overlapping neighbour | Clicking × on a widget sometimes hit the widget underneath, so the wrong widget was targeted or nothing happened | Hovered, focused or dragged widgets now rise above neighbours (`z-index`), so their remove and resize controls stay reachable |
| Quick Launch content overflowed in Sketchbook; long branch names wrapped and clipped | Rows looked cut off | Taller default Quick Launch widget; branch names stay on one line with an ellipsis |
| Logs stream ran under the dock | Last log lines were hidden | Logs page fills the app body and scrolls inside it |
| Device X-Ray telemetry chart was cramped and the fleet strip could cover the expanded view | Chart hard to read | X-Ray covers the fleet strip while open, chart gets the remaining height, panel scrolls if needed |
| Mouse cursor left over content in screenshots | Review images hid details | Cursor moved aside before capture |

Final run: **28/28 checks passed, zero page errors.** Covered: boot into Gaming, widget drawer/add/drag/resize/persist/reload/remove, accent switch, Sketchbook and Studio, Explorer, Usage, Connections, Settings, admin users from the RBAC API, user creation, RBAC editor, power-bar quota step, Device X-Ray, logs ERROR filter, release promote and rollback, admin policy editor.

Unit evals in `packages/ui/src/desktop-evals.test.ts` cover the theme registry, the five Gaming accents, sound profile resolution, preference persistence and fallback, admin theme enforcement, and widget clamping and placement.

## Roadmap and completion

Percentages are estimates of the whole first-version product described in `docs/roadmap.md`, judged from the code and tests in this branch, not from real hardware.

| Area | Roadmap | Done | Left | Needs real-world testing |
| --- | --- | --- | --- | --- |
| Foundation, identity, permissions | M1 | ~90% | Production deployment hardening | Real GitHub OAuth sign-in |
| Desktop shell, themes, widgets, sound | M0/M3 | ~90% | Final app icon art, owner review of Sketchbook and Studio | Daily use on the owner's machine; sound on real speakers; reduced-motion and small screens |
| Dev-box apps (Explorer, Usage, Connections, Settings) | M3 | ~75% | Real G3 Code / OpenBot launch; sync actions against real repos | Real workspaces and connections |
| Admin apps (Users, Cluster, Logs, Releases, Settings) | M3 | ~80% | Real sensor data for X-Ray; region moves | Real nodes reporting telemetry |
| Users and RBAC | M1/M3 | ~85% | Setup-link onboarding flow polish | Permission matrix with real users in each role and region |
| Real AI accounts and usage recording | M2 | ~30% | Real pooled Claude/Codex accounts; recorded usage instead of estimates | Streaming real replies; usage accuracy |
| G3 Code (T3 Code) and OpenBot forks | M4/M5 | ~15% | Forks, DevSpace machine, native launcher from the dock | Opening each app from the dock |
| Connections gateway | M6 | ~40% | Connect once, use in both forks | Google Drive connect/disconnect |
| Cluster, installer, live servers | M7/M8 | ~25% | k3s pods, installer crate, live node agents | One real Linux PC, then five |
| Phone sign-in, harnesses, trial users | M9–M11 | ~10% | Most of these milestones | Load and restore tests |

**Overall: roughly 45–50% of the first version.** The desktop UI and admin control surface are close to done as a product experience; the platform underneath (real AI accounts, native app launches, cluster and node agents) is the larger remaining half.

## Still to test

- Native Tauri builds of both desktops on the owner's machine (everything so far ran in Chromium against the Vite dev servers).
- Sound haptics audibly, on real hardware, including autoplay restrictions.
- Widget drag/resize with touch and on smaller laptop screens.
- RBAC with real accounts: a Developer, an Operator and a Region Admin each signing in and confirming what they can and cannot change.
- Real usage data flowing from the AI proxy into Usage and the widgets, replacing estimates.
- Real node telemetry from the PCs into Cluster and Device X-Ray.
