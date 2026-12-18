mod discovery;
mod media;
mod ssdp;

use tauri::{Manager, WindowEvent};
#[cfg(target_os = "macos")]
use tauri::RunEvent;

/// The UI talks to the streamer through tauri-plugin-websocket, which opens the
/// socket from Rust. That avoids the webview's CORS and mixed-content rules and
/// lets us send the Origin header the device requires. Global search uses
/// tauri-plugin-http the same way: SOAP to media servers and the streamer's UPnP
/// player, and the radio directory, none of which a webview could reach itself.
///
/// Closing the window only hides it, so the menu-bar player (created from the UI,
/// see apps/ui/src/tray.ts) keeps working. Quit from the menu-bar menu or Cmd+Q.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_websocket::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![media::media_update, discovery::discover_streamers, ssdp::discover_media_servers])
        .setup(|app| {
            media::init(app.handle());
            #[cfg(target_os = "macos")]
            app_menu::install(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    let _ = window.hide();
                    api.prevent_close();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building StreamSorcerer")
        .run(|app, event| {
            // macOS: clicking the Dock icon brings the hidden window back.
            #[cfg(target_os = "macos")]
            if let RunEvent::Reopen { .. } = event {
                show_main(app);
            }
            let _ = (app, event);
        });
}

/// macOS app menu. "About StreamSorcerer" opens the app's own About panel (in the UI),
/// because the native macOS About panel can't show clickable links.
#[cfg(target_os = "macos")]
mod app_menu {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
    use tauri::{AppHandle, Emitter};

    pub fn install(app: &AppHandle) -> tauri::Result<()> {
        let about = MenuItem::with_id(app, "about", "About StreamSorcerer", true, None::<&str>)?;
        let sep = || PredefinedMenuItem::separator(app);
        let app_sub = Submenu::with_items(app, "StreamSorcerer", true, &[
            &about, &sep()?,
            &PredefinedMenuItem::services(app, None)?, &sep()?,
            &PredefinedMenuItem::hide(app, None)?, &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?, &sep()?,
            &PredefinedMenuItem::quit(app, None)?,
        ])?;
        let edit = Submenu::with_items(app, "Edit", true, &[
            &PredefinedMenuItem::undo(app, None)?, &PredefinedMenuItem::redo(app, None)?, &sep()?,
            &PredefinedMenuItem::cut(app, None)?, &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?, &PredefinedMenuItem::select_all(app, None)?,
        ])?;
        let window = Submenu::with_items(app, "Window", true, &[
            &PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::maximize(app, None)?,
            &sep()?, &PredefinedMenuItem::close_window(app, None)?,
        ])?;
        app.set_menu(Menu::with_items(app, &[&app_sub, &edit, &window])?)?;
        app.on_menu_event(|app, event| {
            if event.id() == "about" {
                super::show_main(app);
                let _ = app.emit("show-about", ());
            }
        });
        Ok(())
    }
}

#[allow(dead_code)]
fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}
