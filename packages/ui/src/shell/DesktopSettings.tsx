import { useState, type ReactNode } from "react";
import type { DesktopAppRenderContext } from "../shell/DesktopShell.js";
import { listActiveThemes, GAMING_ACCENTS } from "../theme/registry.js";
import { listScenes } from "../backdrop/scenes.js";
import { Segmented, Toggle } from "../shell/controls.js";
import { ShieldIcon } from "../icons/animated/index.js";
import { useSoundHaptics } from "../sound/SoundHapticsProvider.js";
import type { HapticKind } from "../sound/engine.js";
import { defaultWidgetLayout } from "../widgets/registry.js";
import { useToast } from "./ToastProvider.js";

export type SettingsSection = "appearance" | "accessibility" | "sound" | "desktop" | "policy" | "account";

const SECTION_LABELS: Record<SettingsSection, string> = {
  appearance: "Appearance",
  accessibility: "Comfort & A11y",
  sound: "Sound & Haptics",
  desktop: "Widgets & Desktop",
  policy: "Admin Policies",
  account: "Account & Security",
};

const TEST_SOUNDS: Array<{ kind: HapticKind; label: string }> = [
  { kind: "hover", label: "Hover" },
  { kind: "click", label: "Click" },
  { kind: "windowOpen", label: "Open" },
  { kind: "windowClose", label: "Close" },
  { kind: "toggleOn", label: "Toggle on" },
  { kind: "toggleOff", label: "Toggle off" },
  { kind: "powerStep", label: "Power step" },
  { kind: "widgetDrop", label: "Widget drop" },
  { kind: "success", label: "Success" },
  { kind: "error", label: "Error" },
];

const SHORTCUTS: Array<{ keys: string; desc: string }> = [
  { keys: "Ctrl+K / ⌘K", desc: "Open Command Palette (apps, files, skills, Brain, Studio)" },
  { keys: "Alt+M", desc: "Cycle window width (Standard → Wide → Maximised)" },
  { keys: "Esc", desc: "Close active dialog, palette or window" },
  { keys: "Tab", desc: "Move keyboard focus across controls" },
];

/**
 * Shared, sectioned desktop Settings used by both dev-box and admin-desktop.
 * Appearance, comfort/accessibility, sound haptics, widgets/desktop and the
 * read-only admin policy view are identical on both surfaces; each app passes
 * its own policy editor and account panel as slots.
 */
export function DesktopSettings(props: {
  ctx: DesktopAppRenderContext;
  surface: "dev-box" | "admin";
  policySlot?: ReactNode;
  accountSlot?: ReactNode;
  initialSection?: SettingsSection;
}) {
  const { ctx } = props;
  const sections: SettingsSection[] = ["appearance", "accessibility", "sound", "desktop", "policy", "account"];
  const [section, setSection] = useState<SettingsSection>(props.initialSection ?? "appearance");
  const sound = useSoundHaptics();
  const toast = useToast();
  const themes = listActiveThemes();
  const theme = themes.find((t) => t.id === ctx.config.themeId) ?? themes[0]!;
  const scenes = listScenes().filter((s) => s.themeIds.includes(theme.id));
  const accents = theme.accents ?? [];
  const accentId = ctx.prefs.accentByTheme?.[theme.id] ?? theme.defaultAccentId ?? accents[0]?.id;
  const allowed = ctx.config.allowedThemeIds;

  return (
    <div className="ds-settings ds-settings-full">
      <nav className="ds-settings-nav" aria-label="Settings sections">
        {sections.map((id) => (
          <button
            key={id}
            type="button"
            className={section === id ? "is-active" : ""}
            aria-current={section === id ? "page" : undefined}
            onClick={() => {
              sound.play("click");
              setSection(id);
            }}
          >
            {id === "policy" && props.surface === "admin" ? "DevBox Policy" : SECTION_LABELS[id]}
          </button>
        ))}
      </nav>
      <div className="ds-settings-body ds-settings-panel">
        {section === "appearance" ? (
          <>
            <div className="ds-settings-heading">
              <span>Theme</span>
              {ctx.config.themeLocked ? (
                <span className="ds-lock"><ShieldIcon size={12} /> ENFORCED BY ADMIN</span>
              ) : null}
            </div>
            <div className="ds-theme-cards" role="radiogroup" aria-label="Theme">
              {themes.map((t) => {
                const disabled = ctx.config.themeLocked || (allowed !== null && !allowed.includes(t.id));
                const active = t.id === theme.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={disabled}
                    className={"ds-theme-card" + (active ? " is-active" : "")}
                    data-preview={t.id}
                    onClick={() => {
                      sound.play("themeSwitch");
                      ctx.setPrefs({ themeId: t.id });
                      toast.info(`Switched to ${t.name} theme`);
                    }}
                  >
                    <span className="ds-theme-card-preview" aria-hidden="true">
                      <span className="ds-theme-card-dock" />
                    </span>
                    <strong>{t.name}</strong>
                    <small>{t.tagline}</small>
                    {disabled && !ctx.config.themeLocked ? <em>Not allowed</em> : null}
                  </button>
                );
              })}
            </div>

            {accents.length ? (
              <>
                <div className="ds-settings-heading"><span>{theme.name} accent colour</span></div>
                <div className="ds-swatches" role="radiogroup" aria-label="Accent colour">
                  {accents.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      role="radio"
                      aria-checked={a.id === accentId}
                      className={"ds-swatch" + (a.id === accentId ? " is-active" : "")}
                      onClick={() => {
                        sound.play("themeSwitch");
                        ctx.setPrefs({ accentByTheme: { ...(ctx.prefs.accentByTheme ?? {}), [theme.id]: a.id } });
                      }}
                    >
                      <span className="ds-swatch-dot" style={{ background: a.color, boxShadow: "0 0 14px " + a.color }} />
                      <span>{a.name}</span>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="ds-muted ds-settings-note">Accent colours are part of the Gaming theme. Switch to Gaming to pick one of {GAMING_ACCENTS.length} colours.</p>
            )}

            <div className="ds-settings-heading"><span>Background scene</span></div>
            <div className="ds-scene-cards" role="radiogroup" aria-label="Background scene">
              {scenes.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={s.id === ctx.config.sceneId}
                  className={"ds-scene-card" + (s.id === ctx.config.sceneId ? " is-active" : "")}
                  onClick={() => {
                    sound.play("click");
                    ctx.setPrefs({ sceneId: s.id });
                  }}
                >
                  <span className="ds-scene-thumb" data-scene={s.id} aria-hidden="true" />
                  <span>{s.name}</span>
                </button>
              ))}
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Animate background</span>
              <Toggle label="Animate background" checked={!ctx.prefs.backdropPaused} onChange={(on) => ctx.setPrefs({ backdropPaused: !on })} />
            </div>
          </>
        ) : null}

        {section === "accessibility" ? (
          <>
            <div className="ds-settings-heading"><span>Motion &amp; Readability</span></div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Reduced motion</span>
              <Segmented
                label="Reduced motion"
                value={ctx.config.reducedMotion}
                options={[
                  { value: "system", label: "System" },
                  { value: "on", label: "On" },
                  { value: "off", label: "Off" },
                ]}
                onChange={(reducedMotion) => {
                  ctx.setPrefs({ reducedMotion });
                  toast.info(reducedMotion === "on" ? "Reduced motion enabled" : reducedMotion === "off" ? "Full motion enabled" : "Following system motion preference");
                }}
              />
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">High contrast mode</span>
              <Toggle
                label="High contrast mode"
                checked={ctx.config.highContrast}
                onChange={(highContrast) => {
                  ctx.setPrefs({ highContrast });
                  toast.info(highContrast ? "High contrast mode enabled" : "Standard contrast restored");
                }}
              />
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Text size</span>
              <Segmented
                label="Text size"
                value={ctx.config.textScale}
                options={[
                  { value: "default", label: "Default" },
                  { value: "large", label: "Large" },
                ]}
                onChange={(textScale) => {
                  ctx.setPrefs({ textScale });
                  toast.info(textScale === "large" ? "Large text enabled" : "Default text size restored");
                }}
              />
            </div>
            <p className="ds-muted ds-settings-note">
              Reduced motion pauses decorative transitions and respects your operating system preference when set to System. High contrast strengthens borders, surfaces and focus rings across every theme.
            </p>

            <div className="ds-settings-heading"><span>Onboarding</span></div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Welcome tour</span>
              <button
                type="button"
                className="ds-btn"
                onClick={() => {
                  sound.play("click");
                  ctx.replayTour?.();
                }}
              >
                Replay welcome tour
              </button>
            </div>

            <div className="ds-settings-heading"><span>Keyboard shortcuts</span></div>
            <div className="ds-kbd-grid">
              {SHORTCUTS.map((s) => (
                <div key={s.keys} className="ds-kbd-row">
                  <kbd className="ds-kbd">{s.keys}</kbd>
                  <span>{s.desc}</span>
                </div>
              ))}
            </div>
          </>
        ) : null}

        {section === "sound" ? (
          <>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Sound haptics</span>
              <Toggle label="Sound haptics" checked={ctx.prefs.soundEnabled} onChange={(soundEnabled) => ctx.setPrefs({ soundEnabled })} />
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Master volume</span>
              <span className="ds-volume">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={ctx.prefs.soundVolume}
                  aria-label="Master volume"
                  disabled={!ctx.prefs.soundEnabled}
                  onChange={(e) => ctx.setPrefs({ soundVolume: Number(e.target.value) })}
                  onPointerUp={() => sound.play("click")}
                />
                <strong className="ds-mono">{ctx.prefs.soundVolume}%</strong>
              </span>
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Sound profile</span>
              <Segmented
                label="Sound profile"
                value={ctx.prefs.soundProfile}
                options={[
                  { value: "auto", label: "Auto" },
                  { value: "mechanical", label: "Mechanical" },
                  { value: "paper", label: "Paper Ink" },
                  { value: "glass", label: "Soft Glass" },
                ]}
                onChange={(soundProfile) => ctx.setPrefs({ soundProfile })}
              />
            </div>
            <p className="ds-muted ds-settings-note">
              Active profile: <strong>{sound.activeProfile}</strong>. Auto follows the theme: Gaming uses mechanical hardware clicks, Sketchbook uses paper taps and pencil ticks, Studio uses soft glass chimes.
            </p>
            <div className="ds-settings-heading"><span>Test sounds</span></div>
            <div className="ds-sound-test">
              {TEST_SOUNDS.map((t, i) => (
                <button
                  key={t.kind}
                  type="button"
                  className="ds-btn ds-sound-btn"
                  disabled={!ctx.prefs.soundEnabled}
                  onClick={() => sound.play(t.kind, t.kind === "powerStep" ? { step: 2 + (i % 8) } : undefined)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </>
        ) : null}

        {section === "desktop" ? (
          <>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Dock size</span>
              <Segmented
                label="Dock size"
                value={ctx.prefs.dockSize}
                options={[
                  { value: "compact", label: "Compact" },
                  { value: "regular", label: "Normal" },
                  { value: "large", label: "Large" },
                ]}
                onChange={(dockSize) => ctx.setPrefs({ dockSize })}
              />
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Compact status bar</span>
              <Toggle label="Compact status bar" checked={!ctx.prefs.showStatusLabels} onChange={(compact) => ctx.setPrefs({ showStatusLabels: !compact })} />
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Window sizes</span>
              <button
                type="button"
                className="ds-btn"
                disabled={Object.keys(ctx.config.windowLayoutByApp).length === 0}
                onClick={() => {
                  sound.play("click");
                  ctx.setPrefs({ windowLayoutByApp: {} });
                  toast.success("Reset remembered window sizes");
                }}
              >
                Reset remembered sizes
              </button>
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Desktop widgets</span>
              <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                <span className="ds-chip">{ctx.config.widgets.length} on desktop</span>
                <button
                  type="button"
                  className="ds-btn"
                  onClick={() => {
                    sound.play("click");
                    ctx.setPrefs({ widgets: [] });
                    toast.info("All desktop widgets hidden");
                  }}
                  disabled={ctx.config.widgets.length === 0}
                >
                  Hide all
                </button>
                <button
                  type="button"
                  className="ds-btn"
                  onClick={() => {
                    sound.play("widgetDrop");
                    ctx.setPrefs({ widgets: null });
                    toast.success("Desktop widget layout reset");
                  }}
                >
                  Reset layout
                </button>
              </span>
            </div>
            <p className="ds-muted ds-settings-note">
              Add widgets from the <strong>Widgets</strong> button in the top bar. Drag a widget by its body, resize it from the bottom-right corner, and remove it with the × that appears on hover. Starter layout has {defaultWidgetLayout(props.surface, 1280).length} widgets.
            </p>
            <div className="ds-settings-heading"><span>Dock apps</span></div>
            {ctx.config.availableApps.map((app) => {
              const pinned = ctx.prefs.pinnedAppIds;
              return (
                <div className="ds-setting-row" key={app.id}>
                  <span className="ds-setting-label">
                    <span style={{ width: 22, height: 22, display: "inline-flex" }}>{app.icon}</span>
                    {app.name}
                    {app.locked ? <span className="ds-lock"><ShieldIcon size={12} /> LOCKED</span> : null}
                  </span>
                  <Toggle
                    label={"Pin " + app.name}
                    checked={app.pinned}
                    disabled={app.locked || !app.userPinnable}
                    onChange={(next) => {
                      const base = pinned ?? ctx.config.availableApps.map((a) => a.id);
                      ctx.setPrefs({ pinnedAppIds: next ? [...new Set([...base, app.id])] : base.filter((id) => id !== app.id) });
                    }}
                  />
                </div>
              );
            })}
          </>
        ) : null}

        {section === "policy" ? (
          props.policySlot ?? (
            <>
              <p className="ds-muted ds-settings-note">These rules are set by your DevSpace admin for this dev-box. They are read-only here.</p>
              <div className="ds-setting-row"><span className="ds-setting-label">Allowed themes</span><strong>{ctx.policy.allowedThemeIds ? ctx.policy.allowedThemeIds.join(", ") : "All themes"}</strong></div>
              <div className="ds-setting-row"><span className="ds-setting-label">Enforced theme</span><strong>{ctx.policy.enforceThemeId ?? "None"}</strong></div>
              <div className="ds-setting-row"><span className="ds-setting-label">Enabled apps</span><strong>{ctx.policy.enabledAppIds ? ctx.policy.enabledAppIds.join(", ") : "All apps"}</strong></div>
              <div className="ds-setting-row"><span className="ds-setting-label">Locked apps</span><strong>{ctx.policy.lockedAppIds.join(", ") || "None"}</strong></div>
              <div className="ds-setting-row"><span className="ds-setting-label">Region</span><strong>{ctx.policy.regionLabel}</strong></div>
              {Object.entries(ctx.policy.featureFlags).map(([flag, on]) => (
                <div className="ds-setting-row" key={flag}><span className="ds-setting-label">{flag}</span><strong>{on ? "On" : "Off"}</strong></div>
              ))}
            </>
          )
        ) : null}

        {section === "account" ? props.accountSlot ?? <p className="ds-muted">No account details.</p> : null}
      </div>
    </div>
  );
}
