import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { ResolvedDesktopApp, UserDesktopPreferences } from "../config/types.js";
import { AnimatedIconHover } from "../icons/animated/index.js";
import { dsSpringDock, dsSpringLayout } from "../motion/presets.js";
import { playHaptic } from "../sound/engine.js";

const SIZES: Record<UserDesktopPreferences["dockSize"], number> = { compact: 42, regular: 50, large: 58 };

function DockItem(props: {
  app: ResolvedDesktopApp;
  size: number;
  active: boolean;
  running: boolean;
  hovered: boolean;
  neighbor: number;
  onHover: (id: string | null) => void;
  onSelect: (app: ResolvedDesktopApp) => void;
}) {
  const lift = props.hovered ? -10 : props.neighbor === 1 ? -4 : 0;
  const scale = props.hovered ? 1.14 : props.neighbor === 1 ? 1.05 : 1;
  return (
    <div
      className="ds-dock-slot"
      onPointerEnter={() => {
        playHaptic("hover");
        props.onHover(props.app.id);
      }}
      onPointerLeave={() => props.onHover(null)}
    >
      <AnimatePresence>
        {props.hovered ? (
          <motion.span
            className="ds-dock-tip"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.14 }}
          >
            {props.app.name}
            {props.app.kind === "external" ? <span className="ds-dock-tip-ext">↗</span> : null}
          </motion.span>
        ) : null}
      </AnimatePresence>
      <AnimatedIconHover>
        <motion.button
          type="button"
          className={`ds-dock-item ${props.active ? "is-active" : ""}`}
          style={{ width: props.size, height: props.size }}
          aria-label={props.app.kind === "external" ? `Launch ${props.app.name}` : `Open ${props.app.name}`}
          aria-pressed={props.app.kind === "builtin" ? props.active : undefined}
          onClick={() => props.onSelect(props.app)}
          animate={{ y: lift, scale }}
          whileTap={{ scale: 0.94 }}
          transition={dsSpringDock}
        >
          {props.app.kind === "builtin" && !props.active ? (
            <motion.span
              layoutId={`ds-surface-${props.app.id}`}
              className="ds-dock-surface"
              transition={dsSpringLayout}
            />
          ) : null}
          <span className="ds-dock-logo" style={{ width: props.size - 6, height: props.size - 6 }}>
            {props.app.icon}
          </span>
          {props.app.kind === "external" ? (
            <span className="ds-dock-ext" aria-hidden="true">
              <svg width="9" height="9" viewBox="0 0 10 10">
                <path d="M3 1.5 H8.5 V7" fill="none" stroke="currentColor" strokeWidth="1.4" />
                <path d="M8.5 1.5 L3.5 6.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
              </svg>
            </span>
          ) : null}
        </motion.button>
      </AnimatedIconHover>
      <span className={`ds-dock-dot ${props.running ? "is-on" : ""}`} />
    </div>
  );
}

export function DesktopDock(props: {
  mainApps: ResolvedDesktopApp[];
  companionApps: ResolvedDesktopApp[];
  activeAppId: string | null;
  openAppIds: string[];
  launchedExternalIds: string[];
  size: UserDesktopPreferences["dockSize"];
  onSelect: (app: ResolvedDesktopApp) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const size = SIZES[props.size];
  const hoveredIndex = props.mainApps.findIndex((app) => app.id === hovered);

  const renderItem = (app: ResolvedDesktopApp, neighbor: number) => (
    <DockItem
      key={app.id}
      app={app}
      size={size}
      active={props.activeAppId === app.id}
      running={props.openAppIds.includes(app.id) || props.launchedExternalIds.includes(app.id)}
      hovered={hovered === app.id}
      neighbor={neighbor}
      onHover={setHovered}
      onSelect={props.onSelect}
    />
  );

  return (
    <nav className="ds-dock-wrap" aria-label="Dock">
      <div className="ds-dock" data-size={props.size}>
        <span className="ds-dock-edge" aria-hidden="true" />
        <span className="ds-dock-fill" aria-hidden="true" />
        <span className="ds-dock-ticks" aria-hidden="true" />
        {props.mainApps.map((app, index) =>
          renderItem(app, hoveredIndex >= 0 ? Math.abs(index - hoveredIndex) : 99),
        )}
      </div>
      {props.companionApps.map((app) => (
        <div className="ds-companion" key={app.id} data-app={app.id}>
          <span className="ds-dock-edge" aria-hidden="true" />
          <span className="ds-dock-fill" aria-hidden="true" />
          <span className="ds-dock-ticks" aria-hidden="true" />
          <span className="ds-companion-aura" aria-hidden="true" />
          {renderItem(app, 99)}
        </div>
      ))}
    </nav>
  );
}
