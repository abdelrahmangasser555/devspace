use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use crate::launcher_window::{bounds_store_path, launcher_window_label, load_bounds};

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplashInput {
    pub app_id: String,
    pub action: String,
    pub stage: String,
    pub message: String,
    #[serde(default)]
    pub preferences: serde_json::Value,
}

fn states() -> &'static Mutex<HashMap<String, SplashInput>> {
    static STATES: OnceLock<Mutex<HashMap<String, SplashInput>>> = OnceLock::new();
    STATES.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn splash_label(app_id: &str) -> Result<String, String> {
    launcher_window_label(app_id)?;
    Ok(format!("launcher-splash-{app_id}"))
}

fn app_name(app_id: &str) -> &'static str {
    if app_id == "g3-code" {
        "G3 Code"
    } else {
        "Devsist"
    }
}

fn update_script(input: &SplashInput) -> String {
    let json = serde_json::to_string(input).unwrap_or_else(|_| "null".to_string());
    format!(
        "if(window.location.pathname.endsWith('/launcher-splash.html')&&window.__devspaceSplashUpdate){{window.__devspaceSplashUpdate({json});}}"
    )
}

pub fn close_splash(app: &AppHandle, app_id: &str) {
    if let Ok(mut map) = states().lock() {
        map.remove(app_id);
    }
    if let Ok(label) = splash_label(app_id) {
        if let Some(window) = app.get_webview_window(&label) {
            let _ = window.destroy();
        }
    }
}

pub fn has_splash(app: &AppHandle, app_id: &str) -> bool {
    splash_label(app_id)
        .ok()
        .and_then(|label| app.get_webview_window(&label))
        .is_some()
}

pub fn focus_splash(app: &AppHandle, app_id: &str) -> bool {
    if let Ok(label) = splash_label(app_id) {
        if let Some(window) = app.get_webview_window(&label) {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
            return true;
        }
    }
    false
}

#[tauri::command]
pub fn launcher_splash_window(app: AppHandle, input: SplashInput) -> Result<(), String> {
    let label = splash_label(&input.app_id)?;
    match input.action.as_str() {
        "close" => {
            close_splash(&app, &input.app_id);
            return Ok(());
        }
        "show" | "update" => {}
        _ => return Err("Unsupported splash action.".to_string()),
    }

    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.eval(update_script(&input));
        if let Ok(mut map) = states().lock() {
            map.insert(input.app_id.clone(), input);
        }
        return Ok(());
    }
    if input.action == "update" {
        return Ok(());
    }

    if let Ok(mut map) = states().lock() {
        map.insert(input.app_id.clone(), input.clone());
    }
    let saved = load_bounds(
        &bounds_store_path(&app),
        &launcher_window_label(&input.app_id)?,
    );
    let load_id = input.app_id.clone();
    let nav_id = input.app_id.clone();
    let nav_app = app.clone();

    let mut builder =
        WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("launcher-splash.html".into()))
            .title(format!("Starting {} - DevSpace", app_name(&input.app_id)))
            .inner_size(saved.width, saved.height)
            .resizable(true)
            .background_color(tauri::window::Color(6, 7, 10, 255))
            .on_page_load(move |window, payload| {
                if payload.event() == PageLoadEvent::Finished {
                    let state = states()
                        .lock()
                        .ok()
                        .and_then(|map| map.get(&load_id).cloned());
                    if let Some(state) = state {
                        let _ = window.eval(update_script(&state));
                    }
                }
            })
            .on_navigation(move |url| {
                if !url.path().ends_with("/launcher-splash.html") {
                    return false;
                }
                if let Some((_, action)) =
                    url.query_pairs().find(|(key, _)| key == "devspace-action")
                {
                    if action == "retry" || action == "close" {
                        let _ = nav_app.emit_to(
                            "main",
                            "launcher-splash-action",
                            serde_json::json!({ "appId": nav_id, "action": action.as_ref() }),
                        );
                    }
                    return false;
                }
                true
            });
    if let (Some(x), Some(y)) = (saved.x, saved.y) {
        builder = builder.position(x, y);
    } else {
        builder = builder.center();
    }
    let window = match builder.build() {
        Ok(window) => window,
        Err(err) => {
            if let Ok(mut map) = states().lock() {
                map.remove(&input.app_id);
            }
            return Err(format!("Failed to create launch window: {err}"));
        }
    };
    let event_app = app.clone();
    let event_id = input.app_id.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
            let removed = states()
                .lock()
                .ok()
                .and_then(|mut map| map.remove(&event_id));
            if removed.is_some() {
                let _ = event_app.emit_to(
                    "main",
                    "launcher-splash-action",
                    serde_json::json!({ "appId": event_id, "action": "closed" }),
                );
            }
        }
    });
    let _ = window.set_focus();
    Ok(())
}

/// Carry the user's appearance preferences into the destination app's overlay.
pub fn destination_preferences_script(origin: &str, preferences: &serde_json::Value) -> String {
    let origin = serde_json::to_string(origin).unwrap_or_else(|_| "\"\"".to_string());
    let prefs = serde_json::to_string(preferences).unwrap_or_else(|_| "null".to_string());
    format!(
        r#"(function(){{
 if(window.location.origin!=={origin})return;
 var p={prefs};if(!p)return;
 var observer=new MutationObserver(apply);
 function apply(){{
   var h=document.getElementById("devspace-launch-destination");
   var w=h&&h.shadowRoot&&h.shadowRoot.querySelector(".ds-ls-host");
   if(!w)return;
   w.setAttribute("data-theme",p.theme||"gaming");
   w.setAttribute("data-reduced",String(!!p.reducedMotion));
   w.setAttribute("data-contrast",String(!!p.highContrast));
   w.setAttribute("data-large",String(!!p.largeText));
   var c=p.colors||{{}};
   Object.keys(c).forEach(function(k){{if(k.indexOf("--ds-")===0)w.style.setProperty(k,c[k]);}});
   observer.disconnect();
 }}
 observer.observe(document,{{childList:true,subtree:true}});
 window.addEventListener("load",function(){{apply();observer.disconnect();}},{{once:true}});
}})();"#
    )
}

/// Show the application window and remove its splash once, whichever comes first:
/// the application page finishing or the fallback timer.
pub fn reveal_app(app: &AppHandle, app_id: &str, revealed: &std::sync::atomic::AtomicBool) {
    if revealed.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    if let Ok(label) = launcher_window_label(app_id) {
        if let Some(window) = app.get_webview_window(&label) {
            if let Ok(splash) = splash_label(app_id) {
                if let Some(s) = app.get_webview_window(&splash) {
                    if let Ok(position) = s.outer_position() {
                        let _ = window.set_position(position);
                    }
                    if let Ok(size) = s.inner_size() {
                        let _ = window.set_size(size);
                    }
                }
            }
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
    close_splash(app, app_id);
}
