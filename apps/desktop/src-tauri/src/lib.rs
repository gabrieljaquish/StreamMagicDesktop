/// The UI talks to the streamer through tauri-plugin-websocket, which opens the
/// socket from Rust. That avoids the webview's CORS and mixed-content rules and
/// lets us send the Origin header the device expects.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_websocket::init())
        .run(tauri::generate_context!())
        .expect("error while running StreamMagic Desktop");
}
