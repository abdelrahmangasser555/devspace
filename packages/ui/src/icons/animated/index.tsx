/**
 * Animate UI hover-animated icons (https://animate-ui.com, MIT License,
 * Copyright (c) Animate UI). The icon geometry and hover choreography are
 * adapted from the Animate UI registry; the wrapper is a small DevSpace
 * re-implementation of Animate UI's icon context so the icons animate on
 * hover of the surrounding control (button, dock tile, row) with short,
 * Discord-like spring micro-motion.
 */
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { motion, useAnimation, useReducedMotion, type LegacyAnimationControls } from "motion/react";

type HoverState = { hovered: boolean; tick: number };

const HoverContext = createContext<HoverState | null>(null);

/**
 * Wrap any control so the Animate UI icon inside it plays its hover animation
 * when the pointer enters the control (not only the icon itself).
 */
export function AnimatedIconHover(props: { children: ReactNode; className?: string; style?: CSSProperties }) {
  const [state, setState] = useState<HoverState>({ hovered: false, tick: 0 });
  return (
    <HoverContext.Provider value={state}>
      <span
        className={props.className}
        style={{ display: "contents", ...props.style }}
        onPointerEnter={() => setState((s) => ({ hovered: true, tick: s.tick + 1 }))}
        onPointerLeave={() => setState((s) => ({ ...s, hovered: false }))}
      >
        {props.children}
      </span>
    </HoverContext.Provider>
  );
}

export type AnimatedIconProps = {
  size?: number;
  strokeWidth?: number;
  className?: string;
  /** Force the animation to play (for example while a refresh is running). */
  active?: boolean;
  title?: string;
};

type Controls = LegacyAnimationControls;

function useHoverControls(active?: boolean): { controls: Controls; playing: boolean } {
  const controls = useAnimation();
  const hover = useContext(HoverContext);
  const reduce = useReducedMotion();
  const hovered = hover ? hover.hovered : false;
  const tick = hover?.tick ?? 0;
  const playing = Boolean(active) || hovered;

  useEffect(() => {
    if (reduce) {
      void controls.start("initial");
      return;
    }
    if (playing) void controls.start("animate");
    else void controls.start("initial");
  }, [playing, tick, reduce, controls]);

  return { controls, playing };
}

function Frame(props: AnimatedIconProps & { render: (controls: Controls) => ReactNode }) {
  const hover = useContext(HoverContext);
  const { controls } = useHoverControls(props.active);
  const size = props.size ?? 18;
  return (
    <motion.svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={props.strokeWidth ?? 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={props.className}
      aria-hidden="true"
      data-hover-scope={hover ? "parent" : "self"}
      style={{ display: "block", overflow: "visible", flex: "none" }}
    >
      {props.render(controls)}
    </motion.svg>
  );
}

const spring = { type: "spring", stiffness: 260, damping: 18 } as const;
const smooth = { duration: 0.45, ease: [0.22, 1, 0.36, 1] } as const;

export function SettingsIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <motion.g
          style={{ originX: "12px", originY: "12px" }}
          initial="initial"
          animate={c}
          variants={{ initial: { rotate: 0 }, animate: { rotate: 90, transition: { ...spring, damping: 14 } } }}
        >
          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
          <circle cx={12} cy={12} r={3} />
        </motion.g>
      )}
    />
  );
}

export function RefreshIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <motion.g
          style={{ originX: "12px", originY: "12px" }}
          initial="initial"
          animate={c}
          variants={{
            initial: { rotate: 0 },
            animate: { rotate: 180, transition: { type: "spring", stiffness: 120, damping: 16 } },
          }}
        >
          <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
          <path d="M21 3v5h-5" />
          <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
          <path d="M8 16H3v5" />
        </motion.g>
      )}
    />
  );
}

export function TerminalIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          <motion.path
            d="m4 17 6-6-6-6"
            initial="initial"
            animate={c}
            variants={{ initial: { x: 0 }, animate: { x: 2, transition: spring } }}
          />
          <motion.path
            d="M12 19h8"
            initial="initial"
            animate={c}
            variants={{
              initial: { opacity: 1 },
              animate: { opacity: [1, 0.15, 1, 0.15, 1], transition: { duration: 0.9, ease: "linear" } },
            }}
          />
        </>
      )}
    />
  );
}

export function BellIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <motion.g
          style={{ originX: "12px", originY: "3px" }}
          initial="initial"
          animate={c}
          variants={{
            initial: { rotate: 0 },
            animate: { rotate: [0, -14, 12, -8, 5, 0], transition: { duration: 0.7, ease: "easeInOut" } },
          }}
        >
          <path d="M10.268 21a2 2 0 0 0 3.464 0" />
          <path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />
        </motion.g>
      )}
    />
  );
}

export function PowerIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          <motion.path
            d="M12 2v10"
            initial="initial"
            animate={c}
            variants={{ initial: { y: 0 }, animate: { y: [0, 2, 0], transition: { duration: 0.45 } } }}
          />
          <motion.path
            d="M18.4 6.6a9 9 0 1 1-12.77.04"
            initial="initial"
            animate={c}
            variants={{ initial: { opacity: 1 }, animate: { opacity: [1, 0.45, 1], transition: { duration: 0.5 } } }}
          />
        </>
      )}
    />
  );
}

export function SlidersIcon(props: AnimatedIconProps) {
  const knob = (dx: number) => ({
    initial: { x: 0 },
    animate: { x: dx, transition: spring },
  });
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          <line x1="3" y1="5" x2="10" y2="5" />
          <motion.g initial="initial" animate={c} variants={knob(4)}>
            <line x1="14" y1="3" x2="14" y2="7" />
          </motion.g>
          <line x1="14" y1="5" x2="21" y2="5" />
          <line x1="3" y1="12" x2="8" y2="12" />
          <motion.g initial="initial" animate={c} variants={knob(-3)}>
            <line x1="8" y1="10" x2="8" y2="14" />
          </motion.g>
          <line x1="12" y1="12" x2="21" y2="12" />
          <line x1="3" y1="19" x2="12" y2="19" />
          <motion.g initial="initial" animate={c} variants={knob(3)}>
            <line x1="16" y1="17" x2="16" y2="21" />
          </motion.g>
          <line x1="16" y1="19" x2="21" y2="19" />
        </>
      )}
    />
  );
}

function CornerFrame(props: AnimatedIconProps & { outward: boolean }) {
  const d = props.outward ? 1.6 : -1.6;
  const corners = [
    { path: props.outward ? "M8 3H5a2 2 0 0 0-2 2v3" : "M8 3v3a2 2 0 0 1-2 2H3", x: -d, y: -d },
    { path: props.outward ? "M21 8V5a2 2 0 0 0-2-2h-3" : "M21 8h-3a2 2 0 0 1-2-2V3", x: d, y: -d },
    { path: props.outward ? "M3 16v3a2 2 0 0 0 2 2h3" : "M3 16h3a2 2 0 0 1 2 2v3", x: -d, y: d },
    { path: props.outward ? "M16 21h3a2 2 0 0 0 2-2v-3" : "M16 21v-3a2 2 0 0 1 2-2h3", x: d, y: d },
  ];
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          {corners.map((corner) => (
            <motion.path
              key={corner.path}
              d={corner.path}
              initial="initial"
              animate={c}
              variants={{ initial: { x: 0, y: 0 }, animate: { x: corner.x, y: corner.y, transition: spring } }}
            />
          ))}
        </>
      )}
    />
  );
}

export function MaximizeIcon(props: AnimatedIconProps) {
  return <CornerFrame {...props} outward />;
}

export function MinimizeIcon(props: AnimatedIconProps) {
  return <CornerFrame {...props} outward={false} />;
}

export function CloseIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <motion.g
          style={{ originX: "12px", originY: "12px" }}
          initial="initial"
          animate={c}
          variants={{ initial: { rotate: 0 }, animate: { rotate: 90, transition: spring } }}
        >
          <line x1={6} y1={18} x2={18} y2={6} />
          <line x1={6} y1={6} x2={18} y2={18} />
        </motion.g>
      )}
    />
  );
}

export function SearchIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <motion.g
          initial="initial"
          animate={c}
          variants={{
            initial: { x: 0, y: 0 },
            animate: { x: [0, 0, -1.5, 0], y: [0, -2, 0, 0], transition: { duration: 0.8, ease: "easeInOut" } },
          }}
        >
          <path d="m21 21-4.34-4.34" />
          <circle cx={11} cy={11} r={8} />
        </motion.g>
      )}
    />
  );
}

export function InfoIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          <circle cx={12} cy={12} r={10} />
          <motion.g
            style={{ originX: "12px", originY: "12px" }}
            initial="initial"
            animate={c}
            variants={{ initial: { scale: 1 }, animate: { scale: [1, 1.25, 1], transition: { duration: 0.45 } } }}
          >
            <path d="M12 8h.01" />
            <path d="M12 16v-4" />
          </motion.g>
        </>
      )}
    />
  );
}

export function ShieldIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <motion.g
          style={{ originX: "12px", originY: "12px" }}
          initial="initial"
          animate={c}
          variants={{ initial: { scale: 1 }, animate: { scale: [1, 1.08, 1], transition: { duration: 0.4 } } }}
        >
          <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
          <motion.path
            d="m9 12 2 2 4-4"
            initial="initial"
            animate={c}
            variants={{
              initial: { pathLength: 1, opacity: 1 },
              animate: { pathLength: [0, 1], opacity: [0.2, 1], transition: { duration: 0.45, delay: 0.05 } },
            }}
          />
        </motion.g>
      )}
    />
  );
}

export function PlusIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <motion.g
          style={{ originX: "12px", originY: "12px" }}
          initial="initial"
          animate={c}
          variants={{ initial: { rotate: 0 }, animate: { rotate: 90, transition: spring } }}
        >
          <line x1={12} y1={19} x2={12} y2={5} />
          <line x1={5} y1={12} x2={19} y2={12} />
        </motion.g>
      )}
    />
  );
}

export function TrashIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          <motion.g
            style={{ originX: "5px", originY: "6px" }}
            initial="initial"
            animate={c}
            variants={{ initial: { rotate: 0, y: 0 }, animate: { rotate: -14, y: -1.5, transition: spring } }}
          >
            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
            <path d="M3 6h18" />
          </motion.g>
          <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
          <line x1={10} x2={10} y1={11} y2={17} />
          <line x1={14} x2={14} y1={11} y2={17} />
        </>
      )}
    />
  );
}

export function CopyIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          <motion.rect
            x={8}
            y={8}
            width={14}
            height={14}
            rx={2}
            ry={2}
            initial="initial"
            animate={c}
            variants={{ initial: { x: 0, y: 0 }, animate: { x: -1.5, y: -1.5, transition: spring } }}
          />
          <motion.path
            d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"
            initial="initial"
            animate={c}
            variants={{ initial: { x: 0, y: 0 }, animate: { x: 1.5, y: 1.5, transition: spring } }}
          />
        </>
      )}
    />
  );
}

export function CheckIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <motion.path
          d="m4 12 5 5L20 6"
          initial="initial"
          animate={c}
          variants={{
            initial: { pathLength: 1 },
            animate: { pathLength: [0, 1], transition: { duration: 0.4, ease: "easeOut" } },
          }}
        />
      )}
    />
  );
}

export function ExternalLinkIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          <motion.g
            initial="initial"
            animate={c}
            variants={{ initial: { x: 0, y: 0 }, animate: { x: 1.5, y: -1.5, transition: spring } }}
          >
            <path d="M15 3h6v6" />
            <path d="M10 14 21 3" />
          </motion.g>
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        </>
      )}
    />
  );
}

export function ChevronIcon(props: AnimatedIconProps & { direction?: "down" | "up" | "left" | "right" }) {
  const rotate = { down: 0, left: 90, up: 180, right: 270 }[props.direction ?? "down"];
  const shift = { down: { y: 2 }, up: { y: -2 }, left: { x: -2 }, right: { x: 2 } }[props.direction ?? "down"];
  return (
    <Frame
      {...props}
      render={(c) => (
        <motion.g style={{ rotate, originX: "12px", originY: "12px" }}>
          <motion.path
            d="m6 9 6 6 6-6"
            initial="initial"
            animate={c}
            variants={{ initial: { x: 0, y: 0 }, animate: { ...shift, transition: spring } }}
          />
        </motion.g>
      )}
    />
  );
}

export function ActivityIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <motion.path
          d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"
          initial="initial"
          animate={c}
          variants={{
            initial: { pathLength: 1, opacity: 1 },
            animate: { pathLength: [0, 1], opacity: [0.3, 1], transition: { duration: 0.6, ease: "easeInOut" } },
          }}
        />
      )}
    />
  );
}

export function CpuIcon(props: AnimatedIconProps) {
  const pins = [
    "M9 2v2",
    "M15 2v2",
    "M9 20v2",
    "M15 20v2",
    "M2 9h2",
    "M2 15h2",
    "M20 9h2",
    "M20 15h2",
  ];
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          <rect x={4} y={4} width={16} height={16} rx={2} />
          <motion.rect
            x={9}
            y={9}
            width={6}
            height={6}
            rx={1}
            initial="initial"
            animate={c}
            variants={{ initial: { opacity: 1 }, animate: { opacity: [1, 0.3, 1], transition: { duration: 0.6 } } }}
          />
          {pins.map((d, index) => (
            <motion.path
              key={d}
              d={d}
              initial="initial"
              animate={c}
              variants={{
                initial: { opacity: 1 },
                animate: { opacity: [1, 0.25, 1], transition: { duration: 0.5, delay: index * 0.04 } },
              }}
            />
          ))}
        </>
      )}
    />
  );
}

export function WifiIcon(props: AnimatedIconProps) {
  const arcs = ["M12 20h.01", "M8.5 16.429a5 5 0 0 1 7 0", "M5 12.859a10 10 0 0 1 14 0", "M2 8.82a15 15 0 0 1 20 0"];
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          {arcs.map((d, index) => (
            <motion.path
              key={d}
              d={d}
              initial="initial"
              animate={c}
              variants={{
                initial: { opacity: 1 },
                animate: { opacity: [0.15, 1], transition: { duration: 0.3, delay: index * 0.1 } },
              }}
            />
          ))}
        </>
      )}
    />
  );
}

export function UsersIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx={9} cy={7} r={4} />
          <motion.g
            initial="initial"
            animate={c}
            variants={{ initial: { x: 0, opacity: 1 }, animate: { x: [3, 0], opacity: [0.4, 1], transition: smooth } }}
          >
            <path d="M16 3.128a4 4 0 0 1 0 7.744" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          </motion.g>
        </>
      )}
    />
  );
}

export function LayersIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          <motion.path
            d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"
            initial="initial"
            animate={c}
            variants={{ initial: { y: 0 }, animate: { y: -1.5, transition: spring } }}
          />
          <path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12" />
          <motion.path
            d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"
            initial="initial"
            animate={c}
            variants={{ initial: { y: 0 }, animate: { y: 1.5, transition: spring } }}
          />
        </>
      )}
    />
  );
}

export function SparklesIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          <motion.path
            d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"
            style={{ originX: "12px", originY: "12px" }}
            initial="initial"
            animate={c}
            variants={{ initial: { rotate: 0, scale: 1 }, animate: { rotate: 12, scale: 1.06, transition: spring } }}
          />
          <motion.path
            d="M20 2v4 M22 4h-4"
            initial="initial"
            animate={c}
            variants={{ initial: { opacity: 1, scale: 1 }, animate: { opacity: [1, 0.2, 1], transition: { duration: 0.6 } } }}
          />
          <motion.circle
            cx="4"
            cy="20"
            r="2"
            initial="initial"
            animate={c}
            variants={{ initial: { scale: 1 }, animate: { scale: [1, 1.4, 1], transition: { duration: 0.6 } } }}
          />
        </>
      )}
    />
  );
}

export function PauseIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <>
          <motion.rect
            x={14}
            y={4}
            width={4}
            height={16}
            rx={1}
            initial="initial"
            animate={c}
            variants={{ initial: { scaleY: 1 }, animate: { scaleY: 0.8, transition: spring } }}
            style={{ originY: "12px" }}
          />
          <motion.rect
            x={6}
            y={4}
            width={4}
            height={16}
            rx={1}
            initial="initial"
            animate={c}
            variants={{ initial: { scaleY: 1 }, animate: { scaleY: 0.8, transition: spring } }}
            style={{ originY: "12px" }}
          />
        </>
      )}
    />
  );
}

export function PlayIcon(props: AnimatedIconProps) {
  return (
    <Frame
      {...props}
      render={(c) => (
        <motion.polygon
          points="7 4 20 12 7 20 7 4"
          initial="initial"
          animate={c}
          variants={{ initial: { x: 0 }, animate: { x: 1.5, transition: spring } }}
        />
      )}
    />
  );
}

export const ANIMATED_ICON_NAMES = [
  "settings",
  "refresh",
  "terminal",
  "bell",
  "power",
  "sliders",
  "maximize",
  "minimize",
  "close",
  "search",
  "info",
  "shield",
  "plus",
  "trash",
  "copy",
  "check",
  "external-link",
  "chevron",
  "activity",
  "cpu",
  "wifi",
  "users",
  "layers",
  "sparkles",
  "pause",
  "play",
] as const;

export type AnimatedIconName = (typeof ANIMATED_ICON_NAMES)[number];

export const ANIMATED_ICONS: Record<AnimatedIconName, (props: AnimatedIconProps) => ReactNode> = {
  settings: SettingsIcon,
  refresh: RefreshIcon,
  terminal: TerminalIcon,
  bell: BellIcon,
  power: PowerIcon,
  sliders: SlidersIcon,
  maximize: MaximizeIcon,
  minimize: MinimizeIcon,
  close: CloseIcon,
  search: SearchIcon,
  info: InfoIcon,
  shield: ShieldIcon,
  plus: PlusIcon,
  trash: TrashIcon,
  copy: CopyIcon,
  check: CheckIcon,
  "external-link": ExternalLinkIcon,
  chevron: ChevronIcon,
  activity: ActivityIcon,
  cpu: CpuIcon,
  wifi: WifiIcon,
  users: UsersIcon,
  layers: LayersIcon,
  sparkles: SparklesIcon,
  pause: PauseIcon,
  play: PlayIcon,
};

export function AnimatedIcon(props: AnimatedIconProps & { name: AnimatedIconName }) {
  const { name, ...rest } = props;
  const Component = ANIMATED_ICONS[name] as (p: AnimatedIconProps) => ReactNode;
  return <>{Component(rest)}</>;
}

