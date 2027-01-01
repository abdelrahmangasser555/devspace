import type { Plugin } from "vite";
// Relative imports so Vite's config bundler inlines these TypeScript sources.
// The package entry is externalised and Node cannot resolve its .js specifiers.
import { SPLASH_CSS, splashInnerHtml, splashTips } from "../../packages/contracts/src/launcher-splash.ts";
import { LAUNCHER_APP_IDS, launcherAppName } from "../../packages/contracts/src/launcher.ts";

const runtime = `
var root=document.documentElement,current=null,tipIndex=0;
function action(name){location.href=location.pathname+"?devspace-action="+name;}
document.addEventListener("click",function(e){
 var t=e.target;
 if(t&&t.closest){
   if(t.closest(".ds-ls-retry")) action("retry");
   else if(t.closest(".ds-ls-close")) action("close");
 }
});
window.__devspaceSplashUpdate=function(input){
 var app=apps[input.appId];if(!app)return;
 var p=input.preferences||{};
 if(current!==input.appId){document.body.innerHTML=app.html;current=input.appId;tipIndex=0;}
 root.setAttribute("data-launch-app",input.appId);
 root.setAttribute("data-stage",input.stage);
 root.setAttribute("data-theme",p.theme||"gaming");
 root.setAttribute("data-reduced",String(!!p.reducedMotion));
 root.setAttribute("data-contrast",String(!!p.highContrast));
 root.setAttribute("data-large",String(!!p.largeText));
 var colors=p.colors||{};
 Object.keys(colors).forEach(function(k){if(k.indexOf("--ds-")===0)root.style.setProperty(k,colors[k]);});
 var status=document.querySelector(".ds-ls-status");
 if(status){status.textContent=input.message;status.setAttribute("role",input.stage==="error"?"alert":"status");}
 var values={"starting":20,"signing-in":55,"loading":82,"ready":100,"error":20};
 var bar=document.querySelector("[role=progressbar]");
 if(bar)bar.setAttribute("aria-valuenow",String(values[input.stage]||20));
 document.title=(input.stage==="error"?"Could not open ":"Starting ")+app.name+" - DevSpace";
};
document.addEventListener("visibilitychange",function(){root.setAttribute("data-paused",String(document.hidden));});
setInterval(function(){
 if(!current||document.hidden)return;
 var app=apps[current];tipIndex=(tipIndex+1)%app.tips.length;
 var el=document.querySelector(".ds-ls-tip span");if(el)el.textContent=app.tips[tipIndex];
},6000);
})();
`;

/** Local, CSP-compatible splash page for Tauri, generated from the browser splash. */
export function launcherSplashPlugin(): Plugin {
  const html = () =>
    '<!doctype html><html lang="en-GB" data-stage="starting"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    "<title>Starting app - DevSpace</title>" +
    "<style>html,body{margin:0;min-height:100%;background:var(--ds-bg,#06070a)}" +
    SPLASH_CSS +
    '</style><script src="/launcher-splash.js" defer></script></head><body></body></html>';
  const js = () => {
    const apps = Object.fromEntries(
      LAUNCHER_APP_IDS.map((id) => [id, { name: launcherAppName(id), html: splashInnerHtml(id), tips: splashTips(id) }]),
    );
    return "(function(){var apps=" + JSON.stringify(apps) + ";" + String.fromCharCode(10) + runtime;
  };
  return {
    name: "devspace-launcher-splash",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        if (url === "/launcher-splash.html") {
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(html());
        } else if (url === "/launcher-splash.js") {
          res.setHeader("Content-Type", "text/javascript; charset=utf-8");
          res.end(js());
        } else next();
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "launcher-splash.html", source: html() });
      this.emitFile({ type: "asset", fileName: "launcher-splash.js", source: js() });
    },
  };
}