//! System "Now Playing" integration: macOS Control Center + media keys, Windows media
//! overlay (SMTC) + media keys, Linux MPRIS. All via souvlaki, which picks the native
//! backend at compile time, so nothing here is Mac-only.
//!
//! The UI owns the streamer connection. It calls `media_update` whenever the track or
//! play state changes, and listens for `media-control` events ("toggle", "next", ...).

use std::cell::RefCell;
use std::time::Duration;

use serde::Deserialize;
use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig};
use tauri::{AppHandle, Emitter, Manager};

thread_local! {
    // MediaControls isn't Send on every platform, so it lives on the main thread only.
    static CONTROLS: RefCell<Option<MediaControls>> = const { RefCell::new(None) };
}

/// Create the controls. Must run on the main thread (call from `setup`).
pub fn init(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    let hwnd = app
        .get_webview_window("main")
        .and_then(|w| w.hwnd().ok())
        .map(|h| h.0 as *mut std::ffi::c_void);
    #[cfg(not(target_os = "windows"))]
    let hwnd = None;

    let config = PlatformConfig {
        display_name: "StreamMagic",
        dbus_name: "io.github.gabrieljaquish.streammagicdesktop",
        hwnd,
    };
    let mut controls = match MediaControls::new(config) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("media controls unavailable: {e:?}");
            return;
        }
    };
    let handle = app.clone();
    let attached = controls.attach(move |event| {
        let name = match event {
            MediaControlEvent::Play => "play".to_string(),
            MediaControlEvent::Pause => "pause".to_string(),
            MediaControlEvent::Toggle => "toggle".to_string(),
            MediaControlEvent::Next => "next".to_string(),
            MediaControlEvent::Previous => "previous".to_string(),
            MediaControlEvent::Stop => "stop".to_string(),
            MediaControlEvent::SetPosition(MediaPosition(d)) => format!("seek:{}", d.as_secs()),
            MediaControlEvent::SetVolume(v) => format!("volume:{}", (v * 100.0).round() as i64),
            MediaControlEvent::Raise => {
                if let Some(w) = handle.get_webview_window("main") {
                    let _ = w.show();
                    let _ = w.set_focus();
                }
                return;
            }
            _ => return,
        };
        let _ = handle.emit("media-control", name);
    });
    if let Err(e) = attached {
        eprintln!("media controls attach failed: {e:?}");
        return;
    }
    CONTROLS.with(|c| *c.borrow_mut() = Some(controls));
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct NowPlaying {
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    art_url: Option<String>,
    duration: Option<u64>,
    position: Option<u64>,
    /// "playing", "paused" or "stopped"
    state: String,
}

#[tauri::command]
pub fn media_update(app: AppHandle, now: NowPlaying) {
    let _ = app.run_on_main_thread(move || {
        CONTROLS.with(|c| {
            let mut c = c.borrow_mut();
            let Some(controls) = c.as_mut() else { return };
            let _ = controls.set_metadata(MediaMetadata {
                title: now.title.as_deref(),
                artist: now.artist.as_deref(),
                album: now.album.as_deref(),
                cover_url: now.art_url.as_deref(),
                duration: now.duration.map(Duration::from_secs),
            });
            let progress = now.position.map(|p| MediaPosition(Duration::from_secs(p)));
            let _ = controls.set_playback(match now.state.as_str() {
                "playing" => MediaPlayback::Playing { progress },
                "paused" => MediaPlayback::Paused { progress },
                _ => MediaPlayback::Stopped,
            });
        });
    });
}
