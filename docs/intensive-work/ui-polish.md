# UI Polish Loop — Audit & Pass Criteria

Branch: `intensive-work-02b-ui-polish` (branched from `intensive-work`, merged back with `--no-ff`).
Scope: All new UI surfaces introduced on `intensive-work` across **Gaming**, **Sketchbook ("Comfy")**, and **Studio** at **1440×900** and **1280×720**:
- Phase 1 translucent dark-glass desktop chrome (top bar, dock, widgets, windows, companion)
- Pure-SVG `MicroSparkline` and `RadialMeterChart` in `packages/ui/src/charts/micro.tsx`
- Lazy-load fallback (`ds-app-loading`) and Usage / analytics app (`UsageApp`)
- Phase 2 Skills app (`apps/dev-box/src/skills-app.tsx`, `skills-app.css`), `SkillsLogo` dock icon
- Admin Desktop Skills moderation queue (`apps/admin-desktop/src/skills-moderation.tsx`, `skills-moderation.css`)

---

## 1. Baseline Audit (Round 0)

Captured across 33 screen/theme/viewport combinations (all 3 themes × 1440×900 & 1280×720) using Playwright + `@axe-core/playwright` (WCAG 2.0 A & AA).
Media archive: `/workspace/devspace-intensive-media/ui-polish/round0-baseline/`.

### A. Readability & Contrast (WCAG AA 4.5:1 text / 3:1 UI)
18 automated `color-contrast` violations on baseline:
1. **Gaming (`skills-upload`)**: `.ds-btn.primary` renders `#ffffff` on `#ff1e3c` (**3.81:1** < 4.5:1).
2. **Sketchbook / Comfy (`skills-market`, `skills-drawer`, `skills-mine`, `skills-upload`)**: `.ds-btn.primary` renders `#fffdf8` on `#d9603b` (**3.63:1** < 4.5:1).
3. **Sketchbook / Comfy (`skills-drawer`)**: `--ds-text-3` (`#7a7266`) on warm card fill `#eee8db` in `.ds-skills-adapters` / `.ds-skills-adapter-path` yields **3.88:1** (< 4.5:1).
4. **Studio (`skills-drawer`)**: `--ds-text-3` (`#74808f`) on `#1a1e25` in `.ds-skills-adapter-path` yields **4.16:1** (< 4.5:1).

### B. Typography & Minimum Readable Size
- **18 to 110 visible text nodes per screen below 11px**:
  - Desktop widgets: `.ds-wg-code` (9.5px), `.ds-widget-meta` (9.5px), `.ds-widget-title` (10–10.5px), `.ds-wg-hud-chip` (10px), `.ds-region-pill` (10.5px), `RadialMeterChart` centre label `POOL` (10px).
  - Usage / analytics: Recharts & polar chart ticks at 10px; KPI units (`u/day`, `days`, `%`) sit flush against numbers with no spacing and inconsistent formatting.
  - Skills app & Admin moderation: `.ds-skill-pill`, `.ds-skills-kbd`, `.ds-skill-agent-tag` at 10.5px.
- **Sketchbook ("Comfy")**: `Patrick Hand` at small sizes (10–12px) in dense metadata pills and numeric cells reduces scannability; tabular monospace for numbers/codes and a 12px floor for UI text keeps the warm sketchbook feel while making it crisp.

### C. Icon Consistency
- Baseline audit recorded **13 distinct rendered SVG icon sizes** across new screens (`9`, `12`, `13`, `14`, `15`, `16`, `18`, `24`, `28`, `32`, `44`, `46`, `50`).
- `skills-app.tsx` mixes `13`, `14`, `15`, `16`, `18` ad-hoc; `skills-moderation.tsx` mixes `14`, `15`, `16`, `24`.
- Dock icon parity: main dock apps use `46px` prop while rendering `44px` in dock slots; companion `DevsistLogo` uses `48px`.

### D. Spacing Rhythm & Viewport Overflow
- **Sketchbook dock overflow**: `.ds-dock` reports `scrollWidth: 354, clientWidth: 348` (**+6px horizontal overflow**) on every Sketchbook screen at both 1440×900 and 1280×720.
- Ad-hoc pixel paddings and gaps (`5px`, `7px`, `9px`, `11px`, `13px`, `15px`, `18px`) across `skills-app.css`, `skills-moderation.css`, and `desktop.css` instead of a shared 4px spacing token scale.
- Usage app at 1280×720: left column fixed at inline `280px`; `Activity Rhythm` bottom hours (`10`–`14`) clip at the card bottom edge; bottom of scrollable Skills shelf sits close to the dock.

### E. Analytics & Chart Experience
1. **Desktop AI Consumption widget (`RadialMeterChart`)**: At `size={96}`, the centre `65%` / `POOL` text overlaps the inner radial ring.
2. **Desktop Work Activity widget (`MicroSparkline`)**: No unit/range context, no subtle baseline/peak cue, and no accessible `aria-label`.
3. **Usage App (`UsageApp`)**:
   - `Requests` chart header shows the placeholder text `"dotted"` instead of a real metric with units (e.g. `180 total · req/day`).
   - `Consumption` Y-axis lacks unit suffix (`u`), `By Provider` and `Requests` charts lack Y-axis ticks/units, and tooltips lack consistent `en-GB` number formatting with explicit units.
   - `Activity Rhythm` polar chart clips hours `10`–`14` at the bottom edge of its card.
   - Burn-rate KPIs lack spacing between value and unit (`2,416u/day`, `80.9days`) and lack `en-GB` formatting consistency.
   - Loading and empty states render flat zero lines or bare `"—"` instead of clean loading/empty messaging.

### F. Theme Compatibility
- Hard-coded rgba/hex borders and subtle fills in `skills-app.css` and `skills-moderation.css` should derive from theme tokens so Gaming, Sketchbook ("Comfy"), and Studio remain cohesive.
- Admin moderation `0 pending` status badge in Sketchbook has weak contrast and visual tension against the notebook lines.

---

## 2. Pass Criteria

Every criterion below must pass before merging `intensive-work-02b-ui-polish` into `intensive-work`:

| # | Criterion | Target |
|---|---|---|
| 1 | **WCAG AA contrast (automated)** | **0** `@axe-core/playwright` `wcag2a` / `wcag2aa` violations across all new screens in Gaming, Sketchbook, and Studio at 1440×900 and 1280×720, enforced in CI (`pnpm test:ui-a11y`). |
| 2 | **Spacing scale via tokens** | Shared spacing tokens (`--ds-space-1` through `--ds-space-6`: 4, 8, 12, 16, 20, 24px) defined in `packages/ui/src/desktop.css` and adopted across Skills app, Admin Skills moderation, Usage app, and desktop widget headers/chrome. |
| 3 | **Fixed icon size set** | All UI icons in new surfaces use the fixed scale: `12`, `16`, `20`, `24`, `32`, `44` (dock apps), `48` (companion), with consistent stroke alignment. |
| 4 | **Minimum readable font size** | **0** visible UI text nodes below `11px` (minimum `11px` for compact chart ticks/micro-codes, `12px+` for all pills, labels, inputs, and body copy) in all 3 themes. |
| 5 | **Zero horizontal overflow / clipping** | **0** horizontal overflow containers (`scrollWidth <= clientWidth + 1`) at both 1440×900 and 1280×720 across all 3 themes (including Sketchbook `.ds-dock`), `RadialMeterChart` centre text clear of rings, and `Activity Rhythm` polar chart fully unclipped. |
| 6 | **Analytics & chart readability** | All Usage charts and desktop widgets show clear units, `en-GB` number formatting, meaningful subtitles (no `"dotted"` placeholder), informative tooltips, and clean loading/empty states. |
| 7 | **Performance unchanged** | `pnpm perf:check` passes with existing budgets untouched (no loosened budgets), all 3 themes remain ~60 fps. |
| 8 | **All quality gates pass** | `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:skills-ui`, `pnpm test:ui-a11y`, and `pnpm perf:check` all pass. |

---

## 3. Round-by-Round Log

*(Updated after each polish round.)*
