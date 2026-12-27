import { useEffect, useRef, useState } from "react";
import { unlockSoundHaptics } from "../sound/engine.js";
import { BOOT_TIMINGS } from "./bootTimings.js";

export function GamingBootOverlay(props: {
  userName?: string | null;
  fading?: boolean;
  onTerminalDone: () => void;
}) {
  const command = props.userName
    ? `initiate_devspace().for("${props.userName.replace(/"/g, "")}")`
    : "initiate_devspace()";
  const [text, setText] = useState("");
  const [showCursor, setShowCursor] = useState(true);

  const onDoneRef = useRef(props.onTerminalDone);
  onDoneRef.current = props.onTerminalDone;

  useEffect(() => {
    let index = 0;
    let hold: ReturnType<typeof setTimeout>;
    const step = () => {
      if (index <= command.length) {
        setText(command.slice(0, index));
        index += 1;
        hold = setTimeout(step, BOOT_TIMINGS.terminalTypeCharMs);
      } else {
        hold = setTimeout(() => onDoneRef.current(), BOOT_TIMINGS.terminalHoldMs);
      }
    };
    step();
    return () => clearTimeout(hold);
  }, [command]);

  useEffect(() => {
    const blink = setInterval(() => setShowCursor((v) => !v), 520);
    return () => clearInterval(blink);
  }, []);

  return (
    <div
      className={`ds-boot-terminal${props.fading ? " is-fade-out" : ""}`}
      aria-live="polite"
      onPointerDown={() => unlockSoundHaptics()}
    >
      <div className="ds-boot-terminal-inner">
        <span className="ds-boot-terminal-text">{text}</span>
        <span className={`ds-boot-terminal-cursor${showCursor ? " is-on" : ""}`} aria-hidden="true" />
      </div>
    </div>
  );
}