import type { CSSProperties, ReactNode } from "react";
import { GLITCH_CYCLE_S, GLITCH_REVEAL_S, GLITCH_STROKE_WIPE_S } from "./brand/glitchConfig.js";

type BootLine = { line: number; code: ReactNode };

const BOOT_LINES: BootLine[] = [
  {
    line: 1,
    code: (
      <>
        <span className="ds-signin-syn-kw">await</span> mesh<span className="ds-signin-syn-op">.</span>handshake
        <span className="ds-signin-syn-pn">(</span>
        <span className="ds-signin-syn-str">&apos;identity&apos;</span>
        <span className="ds-signin-syn-pn">)</span>
      </>
    ),
  },
  {
    line: 2,
    code: (
      <>
        <span className="ds-signin-syn-kw">await</span> fs<span className="ds-signin-syn-op">.</span>mount
        <span className="ds-signin-syn-pn">(</span>
        <span className="ds-signin-syn-str">&apos;/workspaces&apos;</span>
        <span className="ds-signin-syn-pn">)</span>
      </>
    ),
  },
  {
    line: 3,
    code: (
      <>
        <span className="ds-signin-syn-kw">const</span> proxy <span className="ds-signin-syn-op">=</span> route
        <span className="ds-signin-syn-pn">(</span>
        <span className="ds-signin-syn-str">&apos;ai-proxy&apos;</span>
        <span className="ds-signin-syn-op">,</span> <span className="ds-signin-syn-num">8080</span>
        <span className="ds-signin-syn-pn">)</span>
      </>
    ),
  },
  {
    line: 4,
    code: (
      <>
        <span className="ds-signin-syn-kw">await</span> pod<span className="ds-signin-syn-op">.</span>wake
        <span className="ds-signin-syn-pn">([</span>
        <span className="ds-signin-syn-str">&apos;g3-code&apos;</span>
        <span className="ds-signin-syn-op">,</span> <span className="ds-signin-syn-str">&apos;devsist&apos;</span>
        <span className="ds-signin-syn-pn">])</span>
      </>
    ),
  },
  {
    line: 5,
    code: (
      <>
        <span className="ds-signin-syn-kw">await</span> shell<span className="ds-signin-syn-op">.</span>enter
        <span className="ds-signin-syn-pn">(</span>
        <span className="ds-signin-syn-str">&apos;dev-space&apos;</span>
        <span className="ds-signin-syn-pn">)</span>
        <span className="ds-signin-syn-cursor" aria-hidden="true" />
      </>
    ),
  },
];

export function SignInBrandHero(props: { busy?: boolean }) {
  return (
    <section
      className={`ds-signin-brand${props.busy ? " is-busy" : ""}`}
      aria-label="Enter DevSpace"
      style={
        {
          "--ds-glitch-cycle": `${GLITCH_CYCLE_S}s`,
          "--ds-glitch-reveal": `${GLITCH_REVEAL_S}s`,
          "--ds-glitch-stroke": `${GLITCH_STROKE_WIPE_S}s`,
        } as CSSProperties
      }
    >
      <p className="ds-signin-brand-tag">
        <span className="ds-signin-brand-tag-dot" aria-hidden="true" />
        workspace · unsigned
      </p>

      <h2 className="ds-signin-brand-head">
        <span className="ds-signin-brand-enter">// entering</span>
        <span className="ds-signin-brand-glitch-wrap" aria-label="Dev-Space">
          <span className="ds-signin-brand-core is-ghost" aria-hidden="true">
            Dev-Space
          </span>
          <span className="ds-signin-brand-core is-chroma-a" aria-hidden="true">
            Dev-Space
          </span>
          <span className="ds-signin-brand-core is-chroma-b" aria-hidden="true">
            Dev-Space
          </span>
          <span className="ds-signin-brand-core is-main">Dev-Space</span>
        </span>
      </h2>

      <div className="ds-signin-brand-ide" aria-hidden="true">
        <div className="ds-signin-brand-ide-tabs">
          <span className="is-active">
            <span className="ds-signin-brand-tab-icon" />
            bootstrap.ts
          </span>
          <span>devspace.env</span>
        </div>
        <div className="ds-signin-brand-ide-editor">
          <ol className="ds-signin-brand-gutter">
            {BOOT_LINES.map((row) => (
              <li key={row.line}>{row.line}</li>
            ))}
          </ol>
          <ol className="ds-signin-brand-log">
            {BOOT_LINES.map((row, index) => (
              <li
                key={row.line}
                className={`ds-signin-brand-log-line${index === BOOT_LINES.length - 1 ? " is-active" : ""}`}
                style={{ animationDelay: `${0.25 + index * 0.42}s` }}
              >
                {row.code}
              </li>
            ))}
          </ol>
        </div>
        <div className="ds-signin-brand-ide-status">
          <span>TypeScript</span>
          <span>UTF-8</span>
          <span className="ds-signin-brand-ide-status-accent">Ln {BOOT_LINES.length}</span>
          <span>devspace@local</span>
        </div>
      </div>
    </section>
  );
}