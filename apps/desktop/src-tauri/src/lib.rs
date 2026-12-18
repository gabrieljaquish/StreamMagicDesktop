mod discovery;
mod media;

use tauri::{Manager, WindowEvent};
#[cfg(target_os = "macos")]
use tauri::RunEvent;

/// The UI talks to the streamer through tauri-plugin-websocket, which opens the
/// socket from Rust. That avoids the webview's CORS and mixed-content rules and
/// lets us send the Origin header the device requires.
///
/// Closing the window only hides it, so the menu-bar player (created from the UI,
/// see apps/ui/src/tray.ts) keeps working. Quit from the menu-bar menu or Cmd+Q.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_websocket::init())
        .invoke_handler(tauri::generate_handler![media::media_update, discovery::discover_streamers])
        .setup(|app| {
            media::init(app.handle());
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
        .expect("error while building StreamMagic Desktop")
        .run(|app, event| {
            // macOS: clicking the Dock icon brings the hidden window back.
            #[cfg(target_os = "macos")]
            if let RunEvent::Reopen { .. } = event {
                show_main(app);
            }
            let _ = (app, event);
        });
}

#[allow(dead_code)]
fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}
