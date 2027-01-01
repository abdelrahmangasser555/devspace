import type { LauncherAppId } from "./launcher.js";

export type SplashStage = "starting" | "signing-in" | "loading" | "ready" | "error";

export type SplashPreferences = {
  theme: string;
  reducedMotion: boolean;
  highContrast: boolean;
  largeText: boolean;
  colors: Record<string, string>;
};

export const SPLASH_COLOR_KEYS = [
  "--ds-bg",
  "--ds-bg-deep",
  "--ds-text",
  "--ds-text-2",
  "--ds-accent",
  "--ds-line",
  "--ds-line-strong",
  "--ds-font-display",
  "--ds-font-sans",
  "--ds-font-mono",
] as const;

export const SPLASH_COOKIE = "devspace-launch-appearance";

export function sanitizeSplashPreferences(value: unknown): SplashPreferences | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const colors: Record<string, string> = {};
  const raw = v.colors && typeof v.colors === "object" ? (v.colors as Record<string, unknown>) : {};
  for (const key of SPLASH_COLOR_KEYS) {
    const c = raw[key];
    if (typeof c === "string" && c.length > 0 && c.length < 160 && /^[#\w\s.,%'"()\-/]+$/.test(c) && !/url\s*\(/i.test(c)) {
      colors[key] = c;
    }
  }
  return {
    theme: typeof v.theme === "string" && /^[a-z0-9-]{1,32}$/.test(v.theme) ? v.theme : "gaming",
    reducedMotion: v.reducedMotion === true,
    highContrast: v.highContrast === true,
    largeText: v.largeText === true,
    colors,
  };
}

export const SPLASH_TURBINE_SVG = (() => {
  const blades = Array.from({ length: 11 }, (_, i) => {
    return '<path transform="rotate(' + ((i * 360) / 11).toFixed(2) + ' 120 120)" d="M108 91 L105 57 L113 31 L126 25 L143 32 L133 43 L126 62 L132 91 Z" fill="url(#ds-ls-blade)" stroke="currentColor" stroke-opacity=".34" stroke-width=".8"/>' +
      '<path transform="rotate(' + ((i * 360) / 11).toFixed(2) + ' 120 120)" d="M119 38 L114 61" stroke="currentColor" stroke-opacity=".5" stroke-width="1.4"/>';
  }).join("");
  const ticks = Array.from({ length: 48 }, (_, i) =>
    '<path transform="rotate(' + i * 7.5 + ' 120 120)" d="M120 5v' + (i % 4 === 0 ? 7 : 3) + '" stroke="currentColor" stroke-opacity="' + (i % 4 === 0 ? ".55" : ".25") + '"/>',
  ).join("");
  return '<div class="ds-ls-turbine" aria-hidden="true">' +
    '<div class="ds-ls-layer ds-ls-static"><svg viewBox="0 0 240 240"><circle cx="120" cy="120" r="104" fill="none" stroke="currentColor" stroke-opacity=".18"/><circle cx="120" cy="120" r="101" fill="none" stroke="currentColor" stroke-opacity=".08" stroke-width="8"/>' + ticks + '</svg></div>' +
    '<div class="ds-ls-layer ds-ls-orbit"><svg viewBox="0 0 240 240"><circle cx="120" cy="120" r="109" fill="none" stroke="var(--ds-accent)" stroke-width="2.5" stroke-dasharray="92 250 24 319"/><circle cx="120" cy="120" r="117" fill="none" stroke="var(--ds-accent)" stroke-opacity=".45" stroke-dasharray="2 9 48 900"/></svg></div>' +
    '<div class="ds-ls-layer ds-ls-rotor"><svg viewBox="0 0 240 240"><defs><linearGradient id="ds-ls-blade" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#737987"/><stop offset=".45" stop-color="#303540"/><stop offset="1" stop-color="#15181e"/></linearGradient></defs>' + blades + '</svg></div>' +
    '<div class="ds-ls-hub"><span class="ds-ls-hub-mark">MARK</span></div>' +
    '</div>';
})();

export const SPLASH_CSS = [
  'html:root,.ds-ls-host,:host{--ds-bg:#06070a;--ds-bg-deep:#030406;--ds-text:#f2f4f8;--ds-text-2:#b7bdc9;--ds-accent:#ff1e3c;--ds-line:rgba(255,255,255,.1);--ds-line-strong:rgba(255,255,255,.18);--ds-font-display:"Chakra Petch","Rajdhani","Segoe UI",sans-serif;--ds-font-sans:"Geist","Inter","Segoe UI",system-ui,sans-serif;--ds-font-mono:"Geist Mono","JetBrains Mono",ui-monospace,monospace;--ls-scale:1}',
  '*{box-sizing:border-box}',
  '.ds-ls-screen{position:fixed!important;inset:0!important;z-index:2147483647!important;display:grid;grid-template-rows:auto 1fr auto;overflow:auto;background:radial-gradient(ellipse at 50% 38%,color-mix(in srgb,var(--ds-accent) 12%,var(--ds-bg)) 0%,var(--ds-bg) 52%,var(--ds-bg-deep) 100%);color:var(--ds-text);font-family:var(--ds-font-sans);text-align:left;line-height:1.4;isolation:isolate;transition:opacity 320ms ease;opacity:1;contain:layout style}',
  '.ds-ls-grid{position:absolute;inset:0;pointer-events:none;z-index:-1;background-image:linear-gradient(var(--ds-line) 1px,transparent 1px),linear-gradient(90deg,var(--ds-line) 1px,transparent 1px);background-size:64px 64px;opacity:.35;mask-image:radial-gradient(ellipse at center,black,transparent 72%);-webkit-mask-image:radial-gradient(ellipse at center,black,transparent 72%)}',
  '.ds-ls-corner{position:absolute;width:22px;height:22px;border-color:var(--ds-line-strong);border-style:solid;pointer-events:none}.ds-ls-c1{top:16px;left:16px;border-width:1px 0 0 1px}.ds-ls-c2{top:16px;right:16px;border-width:1px 1px 0 0}.ds-ls-c3{bottom:16px;left:16px;border-width:0 0 1px 1px}.ds-ls-c4{bottom:16px;right:16px;border-width:0 1px 1px 0}',
  '.ds-ls-top{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:34px 44px 0;font-family:var(--ds-font-mono);font-size:calc(11px * var(--ls-scale));letter-spacing:.16em;text-transform:uppercase;color:var(--ds-text-2)}',
  '.ds-ls-brand{display:flex;align-items:center;gap:10px;color:var(--ds-text);font-family:var(--ds-font-display);font-size:calc(14px * var(--ls-scale));font-weight:600;letter-spacing:.18em}.ds-ls-brand i{width:8px;height:8px;background:var(--ds-accent);transform:rotate(45deg)}',
  '.ds-ls-main{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:28px 24px;text-align:center;transition:opacity 320ms ease,transform 320ms ease}',
  '.ds-ls-turbine{position:relative;width:224px;height:224px;flex:none;color:var(--ds-text);margin-bottom:28px}.ds-ls-layer{position:absolute;inset:0}.ds-ls-layer svg{display:block;width:100%;height:100%}',
  '.ds-ls-orbit{animation:ds-ls-spin 9s linear infinite;will-change:transform}.ds-ls-rotor{animation:ds-ls-spin 5.5s linear infinite;will-change:transform}.ds-ls-static{opacity:.8}',
  '.ds-ls-hub{position:absolute;inset:77px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle at 35% 28%,#343944,#101218 65%,#07080b);border:1px solid #626977;box-shadow:0 0 0 6px var(--ds-bg),0 0 0 7px var(--ds-line-strong),0 8px 24px rgba(0,0,0,.5)}',
  '.ds-ls-hub-mark{font-family:var(--ds-font-display);font-weight:700;font-size:26px;letter-spacing:-.03em;color:#f2f4f8}',
  '.ds-ls-kicker{font-family:var(--ds-font-mono);font-size:calc(11px * var(--ls-scale));letter-spacing:.2em;text-transform:uppercase;color:var(--ds-text-2);margin:0 0 8px}',
  '.ds-ls-screen h1{font-family:var(--ds-font-display);font-size:calc(38px * var(--ls-scale));line-height:1.12;letter-spacing:-.025em;font-weight:600;margin:0 0 12px;color:var(--ds-text)}',
  '.ds-ls-status{margin:0;min-height:1.5em;max-width:460px;color:var(--ds-text-2);font-size:calc(14px * var(--ls-scale));line-height:1.5;overflow-wrap:anywhere}',
  '.ds-ls-progress{width:min(calc(420px * var(--ls-scale,1)),100%);margin-top:32px}.ds-ls-track{height:3px;background:var(--ds-line-strong);overflow:hidden;position:relative}',
  '.ds-ls-fill{height:100%;width:100%;background:var(--ds-accent);transform:scaleX(.2);transform-origin:left center;transition:transform 360ms ease}',
  '.ds-ls-steps{list-style:none;display:grid;grid-template-columns:repeat(3,1fr);padding:0;margin:14px 0 0;gap:12px;text-align:left;font-family:var(--ds-font-mono);font-size:calc(10px * var(--ls-scale));letter-spacing:0;color:var(--ds-text-2);text-transform:uppercase}',
  '.ds-ls-steps li{margin:0;padding:0;opacity:.55;transition:opacity 200ms ease}.ds-ls-steps li:nth-child(2){text-align:center}.ds-ls-steps li:nth-child(3){text-align:right}.ds-ls-steps b{display:block;font-weight:400;margin-bottom:4px;font-size:calc(10px * var(--ls-scale))}',
  '[data-stage="starting"] .ds-ls-steps li:nth-child(1),[data-stage="signing-in"] .ds-ls-steps li:nth-child(-n+2),[data-stage="loading"] .ds-ls-steps li,[data-stage="ready"] .ds-ls-steps li{opacity:1}',
  '[data-stage="starting"] .ds-ls-steps li:nth-child(1),[data-stage="signing-in"] .ds-ls-steps li:nth-child(2),[data-stage="loading"] .ds-ls-steps li:nth-child(3){color:var(--ds-text)}',
  '[data-stage="signing-in"] .ds-ls-fill{transform:scaleX(.55)}[data-stage="loading"] .ds-ls-fill{transform:scaleX(.82)}[data-stage="ready"] .ds-ls-fill{transform:scaleX(1)}',
  '.ds-ls-bottom{display:flex;justify-content:center;padding:0 32px 38px}.ds-ls-tip{display:flex;align-items:baseline;justify-content:center;gap:12px;max-width:680px;margin:0;color:var(--ds-text-2);font-size:calc(13px * var(--ls-scale));line-height:1.5;text-align:center}.ds-ls-tip strong{font-family:var(--ds-font-mono);font-size:calc(10px * var(--ls-scale));letter-spacing:.14em;color:var(--ds-text);font-weight:500;flex:none}.ds-ls-tip span{transition:opacity 200ms ease}',
  '.ds-ls-actions{display:none;gap:10px;justify-content:center;margin-top:28px;flex-wrap:wrap}.ds-ls-actions button,.ds-ls-actions a{appearance:none;border:1px solid var(--ds-line-strong);background:var(--ds-bg);color:var(--ds-text);font:500 calc(14px * var(--ls-scale)) var(--ds-font-sans);padding:10px 20px;border-radius:6px;cursor:pointer;text-decoration:none}.ds-ls-actions .ds-ls-retry{background:var(--ds-accent);border-color:var(--ds-accent);color:var(--ds-bg)}.ds-ls-actions :focus-visible{outline:3px solid var(--ds-text);outline-offset:3px}',
  '[data-stage="error"] .ds-ls-actions{display:flex}[data-stage="error"] .ds-ls-progress{display:none}[data-stage="error"] .ds-ls-layer{animation-play-state:paused}[data-stage="error"] .ds-ls-turbine{opacity:.65}',
  '[data-leaving="true"]>.ds-ls-screen{opacity:0;pointer-events:none}[data-leaving="true"] .ds-ls-main{opacity:0;transform:scale(1.025)}',
  '[data-paused="true"] .ds-ls-layer{animation-play-state:paused}',
  '[data-large="true"]{--ls-scale:1.3}',
  ':host([data-large="true"]){--ls-scale:1.3}',
  '@keyframes ds-ls-spin{to{transform:rotate(360deg)}}',
  '@media(max-height:620px){.ds-ls-turbine{width:140px;height:140px;margin-bottom:16px}.ds-ls-hub{inset:48px}.ds-ls-hub-mark{font-size:18px}.ds-ls-top{padding-top:24px}.ds-ls-bottom{padding-bottom:24px}.ds-ls-progress{margin-top:20px}.ds-ls-main{padding:16px 24px}}',
  '@media(max-width:560px){.ds-ls-top{padding:28px 24px 0}.ds-ls-top>span:last-child{display:none}.ds-ls-steps{font-size:calc(9px * var(--ls-scale));gap:6px}.ds-ls-tip{flex-direction:column;align-items:center;gap:6px}}',
  '[data-contrast="true"] .ds-ls-screen{background:var(--ds-bg);border:2px solid var(--ds-text)}[data-contrast="true"] .ds-ls-grid{display:none}[data-contrast="true"] .ds-ls-status,[data-contrast="true"] .ds-ls-tip,[data-contrast="true"] .ds-ls-kicker,[data-contrast="true"] .ds-ls-top,[data-contrast="true"] .ds-ls-steps{color:var(--ds-text)}[data-contrast="true"] .ds-ls-steps li{opacity:1}[data-contrast="true"][data-stage="starting"] .ds-ls-steps li:nth-child(1),[data-contrast="true"][data-stage="signing-in"] .ds-ls-steps li:nth-child(2),[data-contrast="true"][data-stage="loading"] .ds-ls-steps li:nth-child(3){text-decoration:underline;text-underline-offset:5px;text-decoration-thickness:2px}[data-contrast="true"] .ds-ls-actions button,[data-contrast="true"] .ds-ls-actions a{border:2px solid var(--ds-text)}[data-contrast="true"] .ds-ls-actions .ds-ls-retry{background:var(--ds-text);color:var(--ds-bg);border-color:var(--ds-text)}',
  '@media(forced-colors:active),(prefers-contrast:more){.ds-ls-grid{display:none}.ds-ls-status,.ds-ls-tip,.ds-ls-kicker,.ds-ls-top,.ds-ls-steps,.ds-ls-steps li{color:var(--ds-text);opacity:1}.ds-ls-screen{border:2px solid;border-color:var(--ds-text)}.ds-ls-fill{background:var(--ds-text)}}',
  '[data-reduced="true"] *,[data-reduced="true"] *::before,[data-reduced="true"] *::after{animation:none!important;transition:none!important}',
  '@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}',
].join("\n");

export function splashEscape(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function splashTips(appId: LauncherAppId): string[] {
  return appId === "g3-code"
    ? [
        "Open a folder from Explorer to start working on it in G3 Code.",
        "Closing this window keeps G3 Code running until it has been idle for five minutes.",
        "Right-click G3 Code in the Dock to view its logs or stop the process.",
      ]
    : [
        "Open a conversation from Brain to continue it directly in Devsist.",
        "Closing this window keeps Devsist running until it has been idle for five minutes.",
        "Right-click Devsist in the Dock to view its logs or stop the process.",
      ];
}

export function splashStageText(stage: SplashStage): string {
  switch (stage) {
    case "starting": return "Starting server…";
    case "signing-in": return "Signing in…";
    case "loading": return "Loading workspace…";
    case "ready": return "Workspace ready";
    case "error": return "The app could not be opened.";
  }
}

export function splashPreferencesFromCookie(cookie: string | undefined): SplashPreferences | null {
  if (!cookie) return null;
  for (const part of cookie.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === SPLASH_COOKIE) {
      try {
        return sanitizeSplashPreferences(JSON.parse(decodeURIComponent(rest.join("="))));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function splashAttributes(appId: LauncherAppId, stage: SplashStage, prefs?: SplashPreferences | null): string {
  const colors = Object.entries(prefs?.colors ?? {})
    .map(([k, v]) => k + ":" + v)
    .join(";");
  return (
    'data-launch-app="' + appId + '" data-stage="' + stage + '"' +
    ' data-theme="' + splashEscape(prefs?.theme ?? "gaming") + '"' +
    ' data-reduced="' + Boolean(prefs?.reducedMotion) + '"' +
    ' data-contrast="' + Boolean(prefs?.highContrast) + '"' +
    ' data-large="' + Boolean(prefs?.largeText) + '"' +
    (colors ? ' style="' + splashEscape(colors) + '"' : "")
  );
}

export function splashInnerHtml(appId: LauncherAppId, stage: SplashStage = "starting", destination = false): string {
  const name = appId === "g3-code" ? "G3 Code" : "Devsist";
  const mark = appId === "g3-code" ? "G3" : "DS";
  const label = appId === "g3-code" ? "Code workspace" : "Assistant";
  return '<div class="ds-ls-screen">' +
    '<div class="ds-ls-grid" aria-hidden="true"></div><div class="ds-ls-corner ds-ls-c1"></div><div class="ds-ls-corner ds-ls-c2"></div><div class="ds-ls-corner ds-ls-c3"></div><div class="ds-ls-corner ds-ls-c4"></div>' +
    '<header class="ds-ls-top"><span class="ds-ls-brand"><i aria-hidden="true"></i>DEVSPACE</span><span>' + label + '</span></header>' +
    '<main class="ds-ls-main">' + SPLASH_TURBINE_SVG.replace("MARK", mark) +
    '<p class="ds-ls-kicker">' + label + '</p><h1>' + name + '</h1>' +
    '<p class="ds-ls-status" role="status" aria-live="polite">' + splashStageText(stage) + '</p>' +
    '<div class="ds-ls-progress"><div class="ds-ls-track" role="progressbar" aria-label="Launch progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + (stage === "starting" ? 20 : stage === "signing-in" ? 55 : stage === "loading" ? 82 : 100) + '"><div class="ds-ls-fill"></div></div>' +
    '<ol class="ds-ls-steps"><li><b>01</b>Starting server</li><li><b>02</b>Signing in</li><li><b>03</b>Loading workspace</li></ol></div>' +
    '<div class="ds-ls-actions">' +
    (destination
      ? '<a class="ds-ls-retry" href="">Retry</a>'
      : '<button type="button" class="ds-ls-retry">Retry</button><button type="button" class="ds-ls-close">Close</button>') +
    '</div></main>' +
    '<footer class="ds-ls-bottom"><p class="ds-ls-tip"><strong>TIP</strong><span>' + splashEscape(splashTips(appId)[0]!) + '</span></p></footer>' +
    '</div>';
}

export function splashDocument(appId: LauncherAppId, prefs?: SplashPreferences | null, stage: SplashStage = "starting"): string {
  const name = appId === "g3-code" ? "G3 Code" : "Devsist";
  return '<!doctype html><html lang="en-GB" ' + splashAttributes(appId, stage, prefs) + '><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="' +
    (prefs?.theme === "sketchbook" ? "light" : "dark") + '"><title>Starting ' + name + ' - DevSpace</title><style>html,body{margin:0;min-height:100%;background:var(--ds-bg,#06070a)}' +
    SPLASH_CSS + '</style></head><body>' + splashInnerHtml(appId, stage) + '</body></html>';
}

/**
 * Destination overlay. It continues the initial splash inside the app document
 * and fades away once the workspace has rendered.
 */
export const DESTINATION_SPLASH_SCRIPT = [
"(function(){",
"var w=window,d=document,host=d.getElementById('devspace-launch-destination');",
"if(!host)return;",
"if(w.top!==w){host.remove();return;}",
"if(w.__devspaceLaunchDestination)return;w.__devspaceLaunchDestination=true;",
"var root=host.shadowRoot||host,wrap=root.querySelector('.ds-ls-host');",
"if(!wrap)return;",
"var finished=false,observer=null,timer=null,poll=null,stable=0;",
"var app=host.getAttribute('data-launch-app');",
"function notify(type){try{if(w.opener)w.opener.postMessage({type:type,appId:app},'*');}catch(e){}}",
"function cleanup(){if(observer)observer.disconnect();observer=null;clearTimeout(timer);clearTimeout(poll);clearTimeout(deadline);d.removeEventListener('DOMContentLoaded',schedule);w.removeEventListener('load',schedule);}",
"function fail(){if(finished)return;cleanup();wrap.setAttribute('data-stage','error');var s=root.querySelector('.ds-ls-status');if(s)s.textContent='The workspace is taking longer than expected. Try opening it again.';wrap.setAttribute('role','alert');notify('devspace:launch-error');}",
"function done(){if(finished)return;finished=true;cleanup();",
"wrap.setAttribute('data-stage','ready');var s=root.querySelector('.ds-ls-status');if(s)s.textContent='Workspace ready';var bar=root.querySelector('[role=progressbar]');if(bar)bar.setAttribute('aria-valuenow','100');",
"notify('devspace:launch-ready');",
"var reduced=wrap.getAttribute('data-reduced')==='true'||(w.matchMedia&&w.matchMedia('(prefers-reduced-motion: reduce)').matches);",
"if(reduced){host.remove();return;}",
"var inner=root.querySelector('.ds-ls-screen');if(inner){inner.inert=true;}",
"requestAnimationFrame(function(){wrap.setAttribute('data-leaving','true');setTimeout(function(){host.remove();},340);});}",
"function contentReady(){",
"if(d.readyState==='loading')return false;",
"var auth=d.body&&d.body.getAttribute('data-devspace-auth');",
"if(auth==='anonymous')return false;",
"if(d.body&&d.body.textContent&&d.querySelector('[data-devspace-needs-bootstrap]'))return false;",
"if(d.getElementById('boot-shell'))return false;",
"var r=d.getElementById('root')||d.getElementById('app');",
"if(r){return r.childElementCount>0&&((r.textContent||'').trim().length>0||!!r.querySelector('canvas,svg,img,input'));}",
"return true;}",
"function check(){poll=null;if(finished)return;",
"if(contentReady()){stable++;if(stable>=2){done();return;}poll=setTimeout(check,100);}else{stable=0;if(!poll)poll=setTimeout(check,250);}}",
"function schedule(){if(!finished&&!poll)poll=setTimeout(check,0);}",
"var deadline=setTimeout(fail,30000);",
"observer=new MutationObserver(schedule);observer.observe(d.documentElement,{childList:true,subtree:true});",
"d.addEventListener('DOMContentLoaded',schedule);w.addEventListener('load',schedule);schedule();",
"})();",
].join("\n");

export function destinationSplashHtml(
  appId: LauncherAppId,
  prefs?: SplashPreferences | null,
  mode: "script" | "css" = "script",
): string {
  const cssOnly =
    mode === "css"
      ? '.ds-ls-screen{animation:ds-ls-leave 320ms ease 450ms forwards}.ds-ls-main{animation:ds-ls-leave-main 320ms ease 450ms forwards}@keyframes ds-ls-leave{to{opacity:0;visibility:hidden}}@keyframes ds-ls-leave-main{to{opacity:0;transform:scale(1.025)}}@media(prefers-reduced-motion:reduce){.ds-ls-screen,.ds-ls-main{display:none!important}}[data-reduced="true"] .ds-ls-screen{display:none!important}'
      : "";
  return (
    '<div id="devspace-launch-destination" data-launch-app="' + appId + '"><template shadowrootmode="open"><style>' +
    SPLASH_CSS + cssOnly + '</style><div class="ds-ls-host" ' + splashAttributes(appId, "loading", prefs) + '>' +
    splashInnerHtml(appId, "loading", true) + '</div></template></div>' +
    (mode === "script" ? "<script>" + DESTINATION_SPLASH_SCRIPT + "</script>" : "")
  );
}
