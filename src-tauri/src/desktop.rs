use serde::{Deserialize, Serialize};
use std::{
    fs,
    sync::{
        atomic::{AtomicBool, AtomicU8, Ordering},
        Mutex,
    },
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager,
};
use tauri_plugin_autostart::ManagerExt;

const MEMORY_LEVEL_UNSET: u8 = 0;
const MEMORY_LEVEL_NORMAL: u8 = 1;
const MEMORY_LEVEL_LOW: u8 = 2;
static EXIT_LISTENER_READY: AtomicBool = AtomicBool::new(false);
static EXIT_PENDING: AtomicBool = AtomicBool::new(false);

fn request_exit(app: &tauri::AppHandle) {
    if EXIT_LISTENER_READY.load(Ordering::Acquire) {
        if app.emit_to("main", "ack-prepare-exit", ()).is_err() {
            show_window(app, None);
            return;
        }
        if !EXIT_PENDING.swap(true, Ordering::AcqRel) {
            let handle = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(2500));
                if EXIT_PENDING.swap(false, Ordering::AcqRel) {
                    crate::phone::send_offline_beacon(&handle);
                    handle.exit(0);
                }
            });
        }
    } else {
        // Startup failed before the application could accept edits.
        app.exit(0);
    }
}

static LAST_WEBVIEW_MEMORY_LEVEL: AtomicU8 = AtomicU8::new(MEMORY_LEVEL_UNSET);

pub fn should_use_low_memory(visible: bool) -> bool {
    !visible
}

fn set_webview_memory_usage(window: &tauri::WebviewWindow, low_memory: bool) {
    let desired = if low_memory {
        MEMORY_LEVEL_LOW
    } else {
        MEMORY_LEVEL_NORMAL
    };
    if LAST_WEBVIEW_MEMORY_LEVEL.load(Ordering::Relaxed) == desired {
        return;
    }

    #[cfg(windows)]
    {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows::core::Interface;

        let level = if low_memory {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };

        let result = window.with_webview(move |webview| unsafe {
            if let Ok(core) = webview.controller().CoreWebView2() {
                if let Ok(core19) = core.cast::<ICoreWebView2_19>() {
                    let _ = core19.SetMemoryUsageTargetLevel(level);
                }
            }
        });
        if result.is_ok() {
            LAST_WEBVIEW_MEMORY_LEVEL.store(desired, Ordering::Relaxed);
        }
    }

    #[cfg(not(windows))]
    {
        let _ = window;
        LAST_WEBVIEW_MEMORY_LEVEL.store(desired, Ordering::Relaxed);
    }
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DesktopPreferences {
    #[serde(default)]
    pub close_to_tray: bool,
    #[serde(default)]
    pub start_in_tray: bool,
}
pub struct DesktopState {
    pub preferences: Mutex<DesktopPreferences>,
    pub pending_page: Mutex<Option<String>>,
    pub readable: bool,
    pub tray_ready: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopStatus {
    preferences: DesktopPreferences,
    auto_start: bool,
    visible: bool,
    tray_ready: bool,
    version: String,
}
pub fn show_window(app: &tauri::AppHandle, page: Option<&str>) {
    if let Some(window) = app.get_webview_window("main") {
        set_webview_memory_usage(&window, should_use_low_memory(true));
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_always_on_top(true);
        let _ = window.set_focus();
        let _ = window.set_always_on_top(false);
        let _ = window.emit("ack-visibility", true);
        if let Some(page) = page {
            if let Some(state) = app.try_state::<DesktopState>() {
                if let Ok(mut pending) = state.pending_page.lock() {
                    *pending = Some(page.into());
                }
            }
            let _ = window.emit("ack-navigate", page);
        }
    }
}
pub fn restore_page_for_hidden_reopen(was_hidden: bool) -> Option<&'static str> {
    if was_hidden {
        Some("home")
    } else {
        None
    }
}
pub fn show_window_on_relaunch(app: &tauri::AppHandle) {
    let was_hidden = app
        .get_webview_window("main")
        .is_some_and(|window| !window.is_visible().unwrap_or(false));
    show_window(app, restore_page_for_hidden_reopen(was_hidden));
}
#[tauri::command]
pub fn show_main_window(app: tauri::AppHandle, target: Option<String>) {
    EXIT_PENDING.store(false, Ordering::Release);
    show_window(&app, target.as_deref());
}
pub fn clear_windows_notifications(app_id: &str) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let script = format!(
            "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null; \
            try {{ [Windows.UI.Notifications.ToastNotificationManager]::History.Clear('{app_id}') }} catch {{}}; \
            try {{ [Windows.UI.Notifications.ToastNotificationManager]::History.Clear('com.alican.ackdeck') }} catch {{}}; \
            try {{ [Windows.UI.Notifications.ToastNotificationManager]::History.Clear('ACKDeck') }} catch {{}};"
        );
        let _ = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &script])
            .creation_flags(0x08000000)
            .spawn();
    }
}
#[tauri::command]
pub fn clear_notifications(app: tauri::AppHandle) {
    clear_windows_notifications(&app.config().identifier);
}
#[tauri::command]
pub fn notify_desktop(
    app: tauri::AppHandle,
    title: String,
    body: String,
    target: Option<String>,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        let handle = app.clone();
        let target_clone = target.clone();
        tauri_winrt_notification::Toast::new(&app.config().identifier)
            .title(&title)
            .text1(&body)
            .on_activated(move |_| {
                show_window(&handle, target_clone.as_deref());
                Ok(())
            })
            .show()
            .map_err(|err| format!("Windows bildirimi gösterilemedi: {err}"))?;
    }
    #[cfg(not(windows))]
    {
        use tauri_plugin_notification::NotificationExt;
        app.notification()
            .builder()
            .title(&title)
            .body(&body)
            .show()
            .map_err(|err| format!("Bildirim gösterilemedi: {err}"))?;
    }
    Ok(())
}
pub fn should_start_hidden(
    autostart_launch: bool,
    enabled: bool,
    preferences: &DesktopPreferences,
) -> bool {
    autostart_launch && enabled && preferences.start_in_tray
}
pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let path = app
        .path()
        .app_config_dir()?
        .join("desktop-preferences.v1.json");
    let (preferences, readable) = match fs::read(&path) {
        Ok(bytes) => match serde_json::from_slice(&bytes) {
            Ok(value) => (value, true),
            Err(_) => (DesktopPreferences::default(), false),
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            (DesktopPreferences::default(), true)
        }
        Err(_) => (DesktopPreferences::default(), false),
    };
    clear_windows_notifications(&app.config().identifier);
    let open = MenuItem::with_id(app, "open", "ACKDeck'i Aç", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Çıkış", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut tray = TrayIconBuilder::with_id("ackdeck-tray")
        .tooltip("ACKDeck")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "quit" => {
                request_exit(app);
            }
            "open" => show_window(app, Some("home")),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::DoubleClick {
                    button: MouseButton::Left,
                    ..
                }
            ) {
                show_window(tray.app_handle(), Some("home"));
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    let enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let hidden = should_start_hidden(
        std::env::args().any(|arg| arg == "--autostart"),
        enabled,
        &preferences,
    );
    app.manage(DesktopState {
        preferences: Mutex::new(preferences),
        pending_page: Mutex::new(None),
        readable,
        tray_ready: true,
    });
    crate::reminders::setup(app.handle())?;
    crate::backup::setup_ticker(app.handle());
    if !hidden {
        show_window(app.handle(), None);
    } else if let Some(window) = app.get_webview_window("main") {
        set_webview_memory_usage(&window, should_use_low_memory(false));
    }
    Ok(())
}
pub fn window_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    if window.label() != "main" {
        return;
    }
    let Some(state) = window.app_handle().try_state::<DesktopState>() else {
        return;
    };
    match event {
        tauri::WindowEvent::CloseRequested { api, .. } => {
            if state.tray_ready
                && state
                    .preferences
                    .lock()
                    .map(|prefs| prefs.close_to_tray)
                    .unwrap_or(false)
            {
                // Do not intercept closing if hiding fails: the window must remain reachable.
                if window.hide().is_ok() {
                    api.prevent_close();
                    if let Some(webview) = window.app_handle().get_webview_window("main") {
                        set_webview_memory_usage(&webview, should_use_low_memory(false));
                    }
                    let _ = window.emit("ack-visibility", false);
                    return;
                }
            }
            api.prevent_close();
            request_exit(window.app_handle());
        }
        tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Focused(true) => {
            let visible =
                window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false);
            if let Some(webview) = window.app_handle().get_webview_window("main") {
                set_webview_memory_usage(&webview, should_use_low_memory(visible));
            }
            let _ = window.emit("ack-visibility", visible);
        }
        _ => {}
    }
}
#[tauri::command]
pub fn desktop_status(
    app: tauri::AppHandle,
    state: tauri::State<DesktopState>,
) -> Result<DesktopStatus, String> {
    if !state.readable {
        return Err("Windows tercihleri okunamadı. Mevcut veriler korunuyor.".into());
    }
    let preferences = state
        .preferences
        .lock()
        .map_err(|_| "Windows tercihleri alınamadı.")?
        .clone();
    let auto_start = app
        .autolaunch()
        .is_enabled()
        .map_err(|_| "Windows başlangıç durumu alınamadı.")?;
    let visible = app.get_webview_window("main").is_some_and(|window| {
        window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false)
    });
    Ok(DesktopStatus {
        preferences,
        auto_start,
        visible,
        tray_ready: state.tray_ready,
        version: app.package_info().version.to_string(),
    })
}
#[tauri::command]
pub fn desktop_ready(state: tauri::State<DesktopState>) -> Option<String> {
    EXIT_LISTENER_READY.store(true, Ordering::Release);
    state.pending_page.lock().ok()?.take()
}
#[tauri::command]
pub fn save_desktop_preferences(
    app: tauri::AppHandle,
    state: tauri::State<DesktopState>,
    preferences: DesktopPreferences,
    auto_start: bool,
) -> Result<(), String> {
    if !state.readable {
        return Err("Windows tercihleri okunamadı; kaydetme kapatıldı.".into());
    }
    let old_enabled = app
        .autolaunch()
        .is_enabled()
        .map_err(|_| "Windows başlangıç durumu alınamadı.")?;
    let mut current = state
        .preferences
        .lock()
        .map_err(|_| "Windows tercihleri kaydedilemedi.")?;
    let path = app
        .path()
        .app_config_dir()
        .map_err(|_| "Windows tercihleri kaydedilemedi.")?
        .join("desktop-preferences.v1.json");
    if old_enabled != auto_start {
        if cfg!(debug_assertions) && auto_start {
            return Err("Otomatik başlatma kurulu production sürümünde açılabilir.".into());
        }
        (if auto_start {
            app.autolaunch().enable()
        } else {
            app.autolaunch().disable()
        })
        .map_err(|_| "Windows otomatik başlatma ayarı değiştirilemedi.")?;
    }
    let save = (|| -> Result<(), Box<dyn std::error::Error>> {
        fs::create_dir_all(path.parent().unwrap())?;
        let temp = path.with_extension("tmp");
        fs::write(&temp, serde_json::to_vec(&preferences)?)?;
        fs::rename(temp, path)?;
        Ok(())
    })();
    if save.is_err() {
        if old_enabled != auto_start {
            let reverted = if old_enabled {
                app.autolaunch().enable()
            } else {
                app.autolaunch().disable()
            };
            if reverted.is_err() {
                return Err(
                    "Tercihler kaydedilemedi. Windows başlangıç durumunu yeniden kontrol edin."
                        .into(),
                );
            }
        }
        return Err("Windows tercihleri kaydedilemedi.".into());
    }
    *current = preferences;
    Ok(())
}

#[tauri::command]
pub fn window_minimize(window: tauri::WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())?;
    set_webview_memory_usage(&window, should_use_low_memory(false));
    Ok(())
}

#[tauri::command]
pub fn window_toggle_maximize(window: tauri::WebviewWindow) -> Result<bool, String> {
    let is_max = window.is_maximized().map_err(|e| e.to_string())?;
    if is_max {
        window.unmaximize().map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        window.maximize().map_err(|e| e.to_string())?;
        Ok(true)
    }
}

#[tauri::command]
pub fn window_close(
    flushed: Option<bool>,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, DesktopState>,
) -> Result<(), String> {
    if flushed == Some(true) {
        EXIT_PENDING.store(false, Ordering::Release);
        crate::phone::send_offline_beacon(window.app_handle());
        window.app_handle().exit(0);
        return Ok(());
    }
    if state.tray_ready
        && state
            .preferences
            .lock()
            .map(|prefs| prefs.close_to_tray)
            .unwrap_or(false)
    {
        if window.hide().is_ok() {
            set_webview_memory_usage(&window, should_use_low_memory(false));
            let _ = window.emit("ack-visibility", false);
            return Ok(());
        }
    }
    request_exit(window.app_handle());
    Ok(())
}

#[tauri::command]
pub fn window_start_dragging(window: tauri::WebviewWindow) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn fetch_dorm_menu(force: Option<bool>) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| e.to_string())?;

    let urls = [
        "https://ack-deck-phone.ack-deck-cloud.workers.dev/api/dorm-menu",
        "https://altinkalemkarabuk.com/icerik/icerik.json",
    ];

    for url in urls {
        let target = if force == Some(true) && url.contains("/api/dorm-menu") {
            format!("{url}?force=1")
        } else {
            url.to_string()
        };
        if let Ok(resp) = client
            .get(&target)
            .header(
                "User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            )
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(text) = resp.text().await {
                    return Ok(text);
                }
            }
        }
    }

    Err("Yemek menüsü alınamadı".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hidden_start_requires_all_three_conditions() {
        let prefs = DesktopPreferences {
            close_to_tray: true,
            start_in_tray: true,
        };
        assert!(should_start_hidden(true, true, &prefs));
        assert!(!should_start_hidden(false, true, &prefs));
        assert!(!should_start_hidden(true, false, &prefs));
        assert!(!should_start_hidden(
            true,
            true,
            &DesktopPreferences::default()
        ));
    }

    #[test]
    fn hidden_reopen_navigates_to_home() {
        assert_eq!(restore_page_for_hidden_reopen(true), Some("home"));
        assert_eq!(restore_page_for_hidden_reopen(false), None);
    }

    #[test]
    fn low_memory_mode_tracks_window_visibility() {
        assert!(should_use_low_memory(false));
        assert!(!should_use_low_memory(true));
    }
}
