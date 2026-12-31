import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { ResolvedDesktopApp, UserDesktopPreferences } from "../config/types.js";
import { AnimatedIconHover } from "../icons/animated/index.js";
import { dsSpringDock } from "../motion/presets.js";
import { playHaptic } from "../sound/engine.js";

const SIZES: Record<UserDesktopPreferences["dockSize"], number> = { compact: 42, regular: 50, large: 58 };

export type DockAppBadgeState = "stopped" | "starting" | "ready" | "unhealthy" | "stopping" | "crashed";

export type DockContextMenuItem = {
  id: string;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

function DockItem(props: {
  app: ResolvedDesktopApp;
  size: number;
  active: boolean;
  running: boolean;
  badgeState?: DockAppBadgeState;
  hovered: boolean;
  neighbor: number;
  menuOpen: boolean;
  menuItems: DockContextMenuItem[] | null;
  onHover: (id: string | null) => void;
  onSelect: (app: ResolvedDesktopApp) => void;
  onOpenMenu: (id: string | null) => void;
}) {
  const lift = props.hovered ? -10 : props.neighbor === 1 ? -4 : 0;
  const scale = props.hovered ? 1.14 : props.neighbor === 1 ? 1.05 : 1;
  const state = props.badgeState;
  const isBusy = state === "starting" || state === "stopping";
  const isAlert = state === "crashed" || state === "unhealthy";
  const isReady = state === "ready";
  const dotClass = isReady
    ? "ds-dock-dot is-on is-ready"
    : isBusy
      ? "ds-dock-dot is-on is-starting"
      : isAlert
        ? "ds-dock-dot is-on is-crashed"
        : props.running
          ? "ds-dock-dot is-on"
          : "ds-dock-dot";

  const stateHint =
    state === "starting"
      ? "Starting…"
      : state === "stopping"
        ? "Stopping…"
        : state === "ready"
          ? "Running"
          : state === "crashed"
            ? "Crashed"
            : state === "unhealthy"
              ? "Unhealthy"
              : null;

  return (
    <div
      className="ds-dock-slot"
      data-app-id={props.app.id}
      data-launcher-state={state ?? "idle"}
      onPointerEnter={() => {
        playHaptic("hover");
        props.onHover(props.app.id);
      }}
      onPointerLeave={() => props.onHover(null)}
    >
      <AnimatePresence>
        {props.hovered && !props.menuOpen ? (
          <motion.span
            className="ds-dock-tip"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.14 }}
          >
            {props.app.name}
            {stateHint ? <span className="ds-dock-tip-state"> · {stateHint}</span> : null}
            {props.app.kind === "external" && !stateHint ? <span className="ds-dock-tip-ext">↗</span> : null}
          </motion.span>
        ) : null}
      </AnimatePresence>
      {props.menuOpen && props.menuItems && props.menuItems.length > 0 ? (
        <div
          className="ds-dock-menu"
          role="menu"
          aria-label={`${props.app.name} actions`}
        >
          <div className="ds-dock-menu-head">
            <span className="ds-dock-menu-title">{props.app.name}</span>
            {state ? <span className={`ds-dock-menu-pill is-${state}`}>{state}</span> : null}
          </div>
          {props.menuItems.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className={`ds-dock-menu-item ${item.danger ? "is-danger" : ""}`}
              disabled={item.disabled}
              onClick={() => {
                props.onOpenMenu(null);
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
      <AnimatedIconHover>
        <motion.button
          type="button"
          className={`ds-dock-item ${props.active ? "is-active" : ""}`}
          style={{ width: props.size, height: props.size }}
          aria-label={props.app.kind === "external" ? `Launch ${props.app.name}` : `Open ${props.app.name}`}
          aria-pressed={props.app.kind === "builtin" ? props.active : undefined}
          aria-haspopup={props.menuItems ? "menu" : undefined}
          aria-expanded={props.menuItems ? props.menuOpen : undefined}
          data-dock-app={props.app.id}
          onClick={() => {
            if (props.menuOpen) props.onOpenMenu(null);
            props.onSelect(props.app);
          }}
          onContextMenu={(event) => {
            if (!props.menuItems || props.menuItems.length === 0) return;
            event.preventDefault();
            playHaptic("click");
            props.onOpenMenu(props.menuOpen ? null : props.app.id);
          }}
          onKeyDown={(event) => {
            if (!props.menuItems || props.menuItems.length === 0) return;
            if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
              event.preventDefault();
              props.onOpenMenu(props.menuOpen ? null : props.app.id);
            }
          }}
          animate={{ y: lift, scale }}
          whileTap={{ scale: 0.94 }}
          transition={dsSpringDock}
        >
          <span className="ds-dock-logo" style={{ width: props.size - 6, height: props.size - 6 }}>
            {props.app.icon}
          </span>
          {isBusy ? (
            <span className="ds-dock-state-badge is-starting" aria-hidden="true" title={stateHint ?? undefined}>
              <span className="ds-dock-spinner" />
            </span>
          ) : isAlert ? (
            <span className="ds-dock-state-badge is-crashed" aria-hidden="true" title={stateHint ?? undefined}>
              !
            </span>
          ) : props.app.kind === "external" && !isReady ? (
            <span className="ds-dock-ext" aria-hidden="true">
              <svg width="9" height="9" viewBox="0 0 10 10">
                <path d="M3 1.5 H8.5 V7" fill="none" stroke="currentColor" strokeWidth="1.4" />
                <path d="M8.5 1.5 L3.5 6.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
              </svg>
            </span>
          ) : null}
        </motion.button>
      </AnimatedIconHover>
      <span className={dotClass} />
    </div>
  );
}

export function DesktopDock(props: {
  mainApps: ResolvedDesktopApp[];
  companionApps: ResolvedDesktopApp[];
  activeAppId: string | null;
  openAppIds: string[];
  launchedExternalIds: string[];
  appStates?: Record<string, DockAppBadgeState>;
  getContextMenu?: (app: ResolvedDesktopApp) => DockContextMenuItem[] | null;
  size: UserDesktopPreferences["dockSize"];
  onSelect: (app: ResolvedDesktopApp) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [menuAppId, setMenuAppId] = useState<string | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const size = SIZES[props.size];
  const hoveredIndex = props.mainApps.findIndex((app) => app.id === hovered);

  useEffect(() => {
    if (!menuAppId) return;
    const onPointerDown = (event: PointerEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setMenuAppId(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuAppId(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuAppId]);

  const renderItem = (app: ResolvedDesktopApp, neighbor: number) => {
    const badgeState = props.appStates?.[app.id];
    const menuItems = props.getContextMenu ? props.getContextMenu(app) : null;
    const isRunning =
      badgeState === "ready" ||
      badgeState === "starting" ||
      props.openAppIds.includes(app.id) ||
      props.launchedExternalIds.includes(app.id);
    return (
      <DockItem
        key={app.id}
        app={app}
        size={size}
        active={props.activeAppId === app.id}
        running={isRunning}
        badgeState={badgeState}
        hovered={hovered === app.id}
        neighbor={neighbor}
        menuOpen={menuAppId === app.id}
        menuItems={menuItems}
        onHover={setHovered}
        onSelect={props.onSelect}
        onOpenMenu={setMenuAppId}
      />
    );
  };

  return (
    <nav className="ds-dock-wrap" aria-label="Dock" ref={navRef}>
      <div className="ds-dock" data-size={props.size}>
        <span className="ds-dock-edge" aria-hidden="true" />
        <span className="ds-dock-fill" aria-hidden="true" />
        <span className="ds-dock-ticks" aria-hidden="true" />
        {props.mainApps.map((app, index) =>
          renderItem(app, hoveredIndex >= 0 ? Math.abs(index - hoveredIndex) : 99),
        )}
      </div>
      {props.companionApps.map((app) => (
        <div className="ds-companion ds-companion-bare" key={app.id} data-app={app.id}>
          <span className="ds-companion-aura" aria-hidden="true" />
          {renderItem(app, 99)}
        </div>
      ))}
    </nav>
  );
}
