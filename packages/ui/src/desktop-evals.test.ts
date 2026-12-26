import assert from "node:assert/strict";
import { test } from "node:test";
import { GAMING_ACCENTS, accentVariables, findAccent } from "./theme/accents.js";
import { listThemes, getTheme, themeCssVariables } from "./theme/registry.js";
import { SCENE_REGISTRY } from "./backdrop/scenes.js";
import { resolveSoundProfile, SOUND_PROFILES } from "./sound/engine.js";
import {
  DEFAULT_USER_PREFERENCES,
  loadUserPreferences,
  saveUserPreferences,
  resolveDesktopConfig,
  DEFAULT_ADMIN_POLICY,
} from "./config/resolve.js";
import { clampWidget, defaultWidgetLayout, placeWidget, WIDGET_REGISTRY, listWidgets } from "./widgets/registry.js";
import { APP_LOGOS, DevsistLogo, OpenBotLogo } from "./icons/apps/index.js";

test("three curated themes are registered with their own dock shapes and scenes", () => {
  const ids = listThemes().map((t) => t.id).sort();
  assert.deepEqual(ids, ["gaming", "sketchbook", "studio"]);
  assert.equal(getTheme("gaming").dockShape, "chamfered");
  assert.equal(getTheme("sketchbook").dockShape, "sketch");
  assert.equal(getTheme("studio").dockShape, "rounded");
  for (const theme of listThemes()) {
    assert.ok(SCENE_REGISTRY[theme.defaultSceneId], theme.id + " default scene exists");
    assert.ok(SCENE_REGISTRY[theme.defaultSceneId]!.themeIds.includes(theme.id));
  }
});

test("gaming ships five accent colors and each maps to CSS variables", () => {
  assert.deepEqual(GAMING_ACCENTS.map((a) => a.id), ["crimson", "cyan", "lime", "amber", "violet"]);
  assert.equal(GAMING_ACCENTS[0]!.color, "#FF1E3C");
  for (const accent of GAMING_ACCENTS) {
    const vars = accentVariables(accent);
    assert.equal(vars["--ds-accent"], accent.color);
    assert.equal(vars["--ds-accent-rgb"], accent.rgb.join(", "));
  }
  assert.equal(findAccent(GAMING_ACCENTS, "cyan")!.name, "Volt Cyan");
  assert.equal(findAccent(GAMING_ACCENTS, "nope")!.id, "crimson");
  const cyan = themeCssVariables(getTheme("gaming"), "cyan");
  assert.equal(cyan["--ds-accent"], "#00E5FF");
});

test("sound profiles follow the theme in auto mode and honor manual overrides", () => {
  assert.equal(resolveSoundProfile("auto", "gaming"), "mechanical");
  assert.equal(resolveSoundProfile("auto", "sketchbook"), "paper");
  assert.equal(resolveSoundProfile("auto", "studio"), "glass");
  assert.equal(resolveSoundProfile("paper", "gaming"), "paper");
  assert.deepEqual(Object.keys(SOUND_PROFILES).sort(), ["glass", "mechanical", "paper"]);
});

test("preferences persist sound and widget settings and fall back safely", () => {
  const store = new Map<string, string>();
  const storage = { read: (k: string) => store.get(k) ?? null, write: (k: string, v: string) => void store.set(k, v) };
  const prefs = {
    ...DEFAULT_USER_PREFERENCES,
    soundEnabled: false,
    soundVolume: 35,
    soundProfile: "glass" as const,
    accentByTheme: { gaming: "lime" },
    widgets: [],
  };
  saveUserPreferences(storage, "k", prefs);
  const loaded = loadUserPreferences(storage, "k");
  assert.equal(loaded.soundEnabled, false);
  assert.equal(loaded.soundVolume, 35);
  assert.equal(loaded.soundProfile, "glass");
  assert.equal(loaded.accentByTheme.gaming, "lime");
  assert.deepEqual(loaded.widgets, []);
  store.set("bad", "{not json");
  assert.equal(loadUserPreferences(storage, "bad").themeId, DEFAULT_USER_PREFERENCES.themeId);
});

test("admin policy can restrict themes and the resolved accent follows the theme", () => {
  const prefs = { ...DEFAULT_USER_PREFERENCES, themeId: "sketchbook", accentByTheme: { gaming: "violet" } };
  const themeDefaults = Object.fromEntries(listThemes().map((t) => [t.id, t.defaultSceneId]));
  const base = {
    prefs,
    apps: [],
    surface: "dev-box" as const,
    themeDefaults,
    knownThemeIds: listThemes().map((t) => t.id),
    knownSceneIds: Object.keys(SCENE_REGISTRY),
    sceneThemes: Object.fromEntries(Object.values(SCENE_REGISTRY).map((s) => [s.id, s.themeIds])),
    fallbackSceneId: "gaming-turbo-rig",
  };
  const free = resolveDesktopConfig({ ...base, policy: DEFAULT_ADMIN_POLICY });
  assert.equal(free.themeId, "sketchbook");
  const enforced = resolveDesktopConfig({ ...base, policy: { ...DEFAULT_ADMIN_POLICY, enforceThemeId: "gaming" } });
  assert.equal(enforced.themeId, "gaming");
  assert.equal(enforced.accentId, "violet");
  assert.equal(enforced.themeLocked, true);
});

test("widget layouts stay inside the canvas and respect per-widget size limits", () => {
  const canvas = { w: 1280, h: 640 };
  for (const surface of ["dev-box", "admin"] as const) {
    const layout = defaultWidgetLayout(surface, 1280);
    assert.ok(layout.length >= 3);
    for (const w of layout) {
      assert.ok(WIDGET_REGISTRY[w.type], w.type + " registered");
      assert.ok(w.x >= 0 && w.y >= 0 && w.x + w.w <= canvas.w + 1 && w.y + w.h <= canvas.h + 1, w.type + " inside canvas");
    }
  }
  assert.ok(listWidgets("admin").some((w) => w.type === "fleet-pulse" || w.name.includes("Fleet")));
  assert.ok(!listWidgets("dev-box").some((w) => w.name.includes("Fleet")));

  const huge = clampWidget({ id: "a", type: layoutType(), x: 5000, y: -40, w: 5000, h: 5 }, canvas);
  const def = WIDGET_REGISTRY[huge.type]!;
  assert.ok(huge.w <= def.maxSize.w && huge.h >= def.minSize.h);
  assert.ok(huge.x >= 0 && huge.x + huge.w <= canvas.w);
  assert.ok(huge.y >= 0);

  const existing = defaultWidgetLayout("dev-box", 1280);
  const added = placeWidget(layoutType(), existing, canvas);
  assert.equal(added.type, layoutType());
  assert.ok(added.x + added.w <= canvas.w && added.y + added.h <= canvas.h);
});

function layoutType() {
  return Object.keys(WIDGET_REGISTRY)[0]!;
}

test("Devsist branding is wired with backwards-compatible OpenBot alias", () => {
  assert.equal(APP_LOGOS.devsist, DevsistLogo);
  assert.equal(APP_LOGOS.openbot, DevsistLogo);
  assert.equal(OpenBotLogo, DevsistLogo);
  assert.match(WIDGET_REGISTRY["quick-launch"]!.description, /Devsist/);
});
