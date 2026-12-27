import { useSyncExternalStore, type CSSProperties } from "react";
import {
  getDevToolState,
  requestBootReplay,
  setDevToolCorner,
  setDevToolOpen,
  subscribeDevTool,
  type DevToolCorner,
} from "./devToolStore.js";

const CORNERS: DevToolCorner[] = ["bottom-right", "bottom-left", "top-right", "top-left"];

export function DevSpaceDevTool() {
  const state = useSyncExternalStore(subscribeDevTool, getDevToolState, getDevToolState);

  const rootStyle = { ["--ds-devtool-corner" as string]: state.corner } as CSSProperties;

  return (
    <div className="ds-devtool-root" style={rootStyle} data-corner={state.corner}>
      <button
        type="button"
        className={`ds-devtool-fab${state.open ? " is-open" : ""}`}
        onClick={() => setDevToolOpen(!state.open)}
        aria-expanded={state.open}
        aria-label="DevSpace developer tools"
      >
        dev
      </button>
      {state.open ? (
        <div className="ds-devtool-panel" role="dialog" aria-label="Developer tools">
          <header className="ds-devtool-head">
            <strong>DevSpace dev</strong>
            <button type="button" className="ds-devtool-close" onClick={() => setDevToolOpen(false)} aria-label="Close">
              ×
            </button>
          </header>

          <section className="ds-devtool-module">
            <h3>Placement</h3>
            <div className="ds-devtool-seg">
              {CORNERS.map((corner) => (
                <button
                  key={corner}
                  type="button"
                  className={state.corner === corner ? "is-active" : ""}
                  onClick={() => setDevToolCorner(corner)}
                >
                  {corner.replace("-", " ")}
                </button>
              ))}
            </div>
          </section>

          <section className="ds-devtool-module">
            <h3>Reanimate boot</h3>
            <p className="ds-devtool-hint">Replay the engine boot intro.</p>
            <button type="button" className="ds-devtool-action" onClick={() => requestBootReplay()}>
              Run boot sequence
            </button>
          </section>
        </div>
      ) : null}
    </div>
  );
}