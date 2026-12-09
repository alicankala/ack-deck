use serde::Serialize;
use std::sync::atomic::{AtomicI64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static SHUTDOWN_AT_MS: AtomicI64 = AtomicI64::new(0);

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeckNowPlaying {
    pub title: String,
    pub artist: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeckState {
    pub volume: u32,
    pub muted: bool,
    pub now_playing: Option<DeckNowPlaying>,
    pub shutdown_at: Option<i64>,
    pub updated_at: i64,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn current_shutdown_at() -> Option<i64> {
    let ts = SHUTDOWN_AT_MS.load(Ordering::Relaxed);
    if ts > now_ms() {
        Some(ts)
    } else {
        if ts != 0 {
            SHUTDOWN_AT_MS.store(0, Ordering::Relaxed);
        }
        None
    }
}

fn friendly_source_name(raw: &str) -> Option<String> {
    let lower = raw.to_ascii_lowercase();
    if lower.is_empty() {
        return None;
    }
    if lower.contains("spotify") {
        Some("Spotify".into())
    } else if lower.contains("chrome") {
        Some("Chrome".into())
    } else if lower.contains("msedge") || lower.contains("edge") {
        Some("Edge".into())
    } else if lower.contains("firefox") || lower.contains("308046b0af4a39cb") {
        Some("Firefox".into())
    } else if lower.contains("brave") {
        Some("Brave".into())
    } else if lower.contains("opera") {
        Some("Opera".into())
    } else if lower.contains("vlc") {
        Some("VLC".into())
    } else if lower.contains("applemusic") || lower.contains("itunes") {
        Some("Apple Music".into())
    } else if lower.contains("music") || lower.contains("zune") {
        Some("Medya Oynatıcı".into())
    } else {
        let base = raw
            .rsplit(['\\', '/', '!'])
            .next()
            .unwrap_or(raw)
            .trim_end_matches(".exe")
            .trim();
        if base.is_empty() {
            None
        } else if base.len() >= 12 && base.chars().all(|c| c.is_ascii_hexdigit()) {
            Some("Tarayıcı".into())
        } else {
            Some(base.chars().take(32).collect())
        }
    }
}

#[cfg(target_os = "windows")]
mod win {
    use super::{friendly_source_name, now_ms, DeckNowPlaying, SHUTDOWN_AT_MS};
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    use std::sync::atomic::Ordering;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM, LUID, WPARAM};
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::Security::{
        AdjustTokenPrivileges, LookupPrivilegeValueW, LUID_AND_ATTRIBUTES, SE_PRIVILEGE_ENABLED,
        SE_SHUTDOWN_NAME, TOKEN_ADJUST_PRIVILEGES, TOKEN_PRIVILEGES, TOKEN_QUERY,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
    };
    use windows::Win32::System::Power::SetSuspendState;
    use windows::Win32::System::Shutdown::LockWorkStation;
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VIRTUAL_KEY,
        VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        PostMessageW, HWND_BROADCAST, SC_MONITORPOWER, WM_SYSCOMMAND,
    };

    const CREATE_NO_WINDOW: u32 = 0x08000000;

    struct ComGuard(bool);
    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.0 {
                unsafe {
                    CoUninitialize();
                }
            }
        }
    }

    fn with_endpoint_volume<T, F>(f: F) -> Result<T, String>
    where
        F: FnOnce(&IAudioEndpointVolume) -> Result<T, String>,
    {
        unsafe {
            let _com_guard = ComGuard(CoInitializeEx(None, COINIT_MULTITHREADED).is_ok());
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|_| "Ses aygıtı yöneticisine erişilemedi.".to_string())?;
            let device = enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .map_err(|_| "Varsayılan ses çıkış aygıtı bulunamadı.".to_string())?;
            let volume: IAudioEndpointVolume = device
                .Activate(CLSCTX_ALL, None)
                .map_err(|_| "Ses kontrol arayüzü açılamadı.".to_string())?;
            f(&volume)
        }
    }

    pub fn read_volume() -> (u32, bool) {
        with_endpoint_volume(|vol| unsafe {
            let scalar = vol.GetMasterVolumeLevelScalar().unwrap_or(0.5);
            let muted = vol.GetMute().map(|b| b.as_bool()).unwrap_or(false);
            let pct = (scalar * 100.0).round().clamp(0.0, 100.0) as u32;
            Ok((pct, muted))
        })
        .unwrap_or((50, false))
    }

    pub fn set_volume(percent: u32) -> Result<(), String> {
        let clamped = percent.min(100);
        with_endpoint_volume(|vol| unsafe {
            vol.SetMasterVolumeLevelScalar((clamped as f32) / 100.0, std::ptr::null())
                .map_err(|_| "Ses seviyesi ayarlanamadı.".to_string())?;
            if clamped > 0 {
                let _ = vol.SetMute(false, std::ptr::null());
            }
            Ok(())
        })
    }

    pub fn toggle_mute() -> Result<(), String> {
        with_endpoint_volume(|vol| unsafe {
            let current = vol.GetMute().map(|b| b.as_bool()).unwrap_or(false);
            vol.SetMute(!current, std::ptr::null())
                .map_err(|_| "Sessize alma durumu değiştirilemedi.".to_string())?;
            Ok(())
        })
    }

    pub fn send_media_key(kind: &str) -> Result<(), String> {
        let vk: VIRTUAL_KEY = match kind {
            "play_pause" => VK_MEDIA_PLAY_PAUSE,
            "next" => VK_MEDIA_NEXT_TRACK,
            "prev" => VK_MEDIA_PREV_TRACK,
            _ => return Err("Geçersiz medya komutu.".into()),
        };
        let inputs = [
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: vk,
                        wScan: 0,
                        dwFlags: Default::default(),
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: vk,
                        wScan: 0,
                        dwFlags: KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            },
        ];
        unsafe {
            let sent = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
            if sent == 0 {
                return Err("Medya tuşu gönderilemedi.".into());
            }
        }
        Ok(())
    }

    pub fn read_now_playing() -> Option<DeckNowPlaying> {
        let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
            .ok()?
            .join()
            .ok()?;
        let session = manager.GetCurrentSession().ok()?;
        let info = session.GetPlaybackInfo().ok();
        let status = match info.and_then(|i| i.PlaybackStatus().ok()) {
            Some(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing) => "playing",
            Some(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Paused) => "paused",
            _ => "stopped",
        };
        let props = session.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
        let title = props.Title().ok().map(|s| s.to_string()).unwrap_or_default();
        let artist = props.Artist().ok().map(|s| s.to_string()).unwrap_or_default();
        let title = title.trim().chars().take(180).collect::<String>();
        let artist = artist.trim().chars().take(140).collect::<String>();
        if title.is_empty() && artist.is_empty() {
            return None;
        }
        let source = session
            .SourceAppUserModelId()
            .ok()
            .and_then(|s| friendly_source_name(&s.to_string()));
        Some(DeckNowPlaying {
            title,
            artist,
            status: status.into(),
            source,
        })
    }

    pub fn lock_screen() -> Result<(), String> {
        unsafe {
            LockWorkStation().map_err(|_| "Ekran kilitlenemedi.".to_string())?;
        }
        Ok(())
    }

    pub fn monitor_off(hwnd_raw: Option<isize>) -> Result<(), String> {
        unsafe {
            let target = hwnd_raw
                .filter(|&h| h != 0)
                .map(|h| HWND(h as *mut std::ffi::c_void))
                .unwrap_or(HWND_BROADCAST);
            PostMessageW(
                Some(target),
                WM_SYSCOMMAND,
                WPARAM(SC_MONITORPOWER as usize),
                LPARAM(2),
            )
            .map_err(|_| "Monitör kapatılamadı.".to_string())?;
        }
        Ok(())
    }

    pub(super) fn enable_shutdown_privilege() -> Result<(), String> {
        unsafe {
            let mut token = HANDLE::default();
            OpenProcessToken(
                GetCurrentProcess(),
                TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY,
                &mut token,
            )
            .map_err(|_| "İşlem belirteci açılamadı.".to_string())?;

            let mut luid = LUID::default();
            let lookup = LookupPrivilegeValueW(None, SE_SHUTDOWN_NAME, &mut luid);
            if lookup.is_err() {
                let _ = CloseHandle(token);
                return Err("Uyku yetkisi bulunamadı.".to_string());
            }

            let tp = TOKEN_PRIVILEGES {
                PrivilegeCount: 1,
                Privileges: [LUID_AND_ATTRIBUTES {
                    Luid: luid,
                    Attributes: SE_PRIVILEGE_ENABLED,
                }],
            };

            let adjust = AdjustTokenPrivileges(token, false, Some(&tp), 0, None, None);
            let _ = CloseHandle(token);
            adjust.map_err(|_| "Uyku yetkisi etkinleştirilemedi.".to_string())?;
        }
        Ok(())
    }

    pub fn sleep_pc() -> Result<(), String> {
        enable_shutdown_privilege()?;
        unsafe {
            if !SetSuspendState(false, false, false) {
                return Err("Bilgisayar uyku moduna alınamadı.".into());
            }
        }
        Ok(())
    }

    pub fn shutdown_now() -> Result<(), String> {
        let _ = Command::new("shutdown")
            .args(["/a"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        let output = Command::new("shutdown")
            .args(["/s", "/t", "5"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|_| "Bilgisayar kapatılamadı.".to_string())?;
        if !output.status.success() {
            return Err("Bilgisayar kapatma komutu başarısız oldu.".into());
        }
        SHUTDOWN_AT_MS.store(now_ms() + 5_000, Ordering::Relaxed);
        Ok(())
    }

    pub fn schedule_shutdown(minutes: i64) -> Result<(), String> {
        if !(1..=720).contains(&minutes) {
            return Err("Kapatma süresi 1 ile 720 dakika arasında olmalıdır.".into());
        }
        let seconds = minutes * 60;
        let _ = Command::new("shutdown")
            .args(["/a"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        let output = Command::new("shutdown")
            .args(["/s", "/t", &seconds.to_string()])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|_| "Kapatma zamanlayıcısı başlatılamadı.".to_string())?;
        if !output.status.success() {
            return Err("Kapatma zamanlayıcısı ayarlanamadı.".into());
        }
        SHUTDOWN_AT_MS.store(now_ms() + seconds * 1000, Ordering::Relaxed);
        Ok(())
    }

    pub fn cancel_shutdown() -> Result<(), String> {
        let _ = Command::new("shutdown")
            .args(["/a"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        SHUTDOWN_AT_MS.store(0, Ordering::Relaxed);
        Ok(())
    }
}

#[cfg(not(target_os = "windows"))]
mod win {
    use super::DeckNowPlaying;
    pub fn read_volume() -> (u32, bool) {
        (50, false)
    }
    pub fn set_volume(_percent: u32) -> Result<(), String> {
        Err("Bu özellik yalnızca Windows'ta desteklenir.".into())
    }
    pub fn toggle_mute() -> Result<(), String> {
        Err("Bu özellik yalnızca Windows'ta desteklenir.".into())
    }
    pub fn send_media_key(_kind: &str) -> Result<(), String> {
        Err("Bu özellik yalnızca Windows'ta desteklenir.".into())
    }
    pub fn read_now_playing() -> Option<DeckNowPlaying> {
        None
    }
    pub fn lock_screen() -> Result<(), String> {
        Err("Bu özellik yalnızca Windows'ta desteklenir.".into())
    }
    pub fn monitor_off(_hwnd_raw: Option<isize>) -> Result<(), String> {
        Err("Bu özellik yalnızca Windows'ta desteklenir.".into())
    }
    pub fn sleep_pc() -> Result<(), String> {
        Err("Bu özellik yalnızca Windows'ta desteklenir.".into())
    }
    pub fn shutdown_now() -> Result<(), String> {
        Err("Bu özellik yalnızca Windows'ta desteklenir.".into())
    }
    pub fn schedule_shutdown(_minutes: i64) -> Result<(), String> {
        Err("Bu özellik yalnızca Windows'ta desteklenir.".into())
    }
    pub fn cancel_shutdown() -> Result<(), String> {
        Err("Bu özellik yalnızca Windows'ta desteklenir.".into())
    }
}

fn snapshot_sync() -> DeckState {
    let (volume, muted) = win::read_volume();
    let now_playing = win::read_now_playing();
    DeckState {
        volume,
        muted,
        now_playing,
        shutdown_at: current_shutdown_at(),
        updated_at: now_ms(),
    }
}

fn execute_sync(action: &str, value: Option<i64>, hwnd_raw: Option<isize>) -> Result<(), String> {
    match action {
        "play_pause" | "next" | "prev" => win::send_media_key(action),
        "set_volume" => {
            let v = value.ok_or("Ses seviyesi eksik.")?;
            if !(0..=100).contains(&v) {
                return Err("Ses seviyesi 0 ile 100 arasında olmalıdır.".into());
            }
            win::set_volume(v as u32)
        }
        "toggle_mute" => win::toggle_mute(),
        "lock" => win::lock_screen(),
        "monitor_off" => win::monitor_off(hwnd_raw),
        "sleep" => win::sleep_pc(),
        "shutdown_now" => win::shutdown_now(),
        "shutdown_timer" => {
            let mins = value.ok_or("Kapatma süresi eksik.")?;
            win::schedule_shutdown(mins)
        }
        "cancel_shutdown" => win::cancel_shutdown(),
        _ => Err("Bilinmeyen Deck komutu.".into()),
    }
}

#[tauri::command]
pub async fn deck_get_state() -> Result<DeckState, String> {
    tokio::task::spawn_blocking(snapshot_sync)
        .await
        .map_err(|_| "Deck durumu okunamadı.".to_string())
}

#[tauri::command]
pub async fn deck_execute(
    app: tauri::AppHandle,
    action: String,
    value: Option<i64>,
) -> Result<DeckState, String> {
    use tauri::Manager;
    #[cfg(target_os = "windows")]
    let hwnd_raw: Option<isize> = app
        .get_webview_window("main")
        .and_then(|w| w.hwnd().ok())
        .map(|h| h.0 as isize);
    #[cfg(not(target_os = "windows"))]
    let hwnd_raw: Option<isize> = {
        let _ = &app;
        None
    };

    let action_copy = action.clone();
    tokio::task::spawn_blocking(move || execute_sync(&action_copy, value, hwnd_raw))
        .await
        .map_err(|_| "Deck komutu çalıştırılamadı.".to_string())??;

    // Give Windows media session / audio endpoint a brief moment to reflect the new state.
    if matches!(action.as_str(), "play_pause" | "next" | "prev") {
        tokio::time::sleep(std::time::Duration::from_millis(120)).await;
    }

    tokio::task::spawn_blocking(snapshot_sync)
        .await
        .map_err(|_| "Deck durumu güncellenemedi.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn friendly_source_name_recognizes_common_apps() {
        assert_eq!(friendly_source_name("Spotify.exe").as_deref(), Some("Spotify"));
        assert_eq!(friendly_source_name("chrome.exe").as_deref(), Some("Chrome"));
        assert_eq!(friendly_source_name("MSEdge").as_deref(), Some("Edge"));
        assert_eq!(friendly_source_name("vlc.exe").as_deref(), Some("VLC"));
        assert_eq!(friendly_source_name("308046B0AF4A39CB").as_deref(), Some("Firefox"));
        assert_eq!(friendly_source_name(""), None);
    }

    #[test]
    fn execute_sync_rejects_unknown_action_and_out_of_bounds_values() {
        assert!(execute_sync("rm_rf", None, None).is_err());
        assert!(execute_sync("set_volume", Some(150), None).is_err());
        assert!(execute_sync("set_volume", Some(-1), None).is_err());
        assert!(execute_sync("shutdown_timer", Some(0), None).is_err());
        assert!(execute_sync("shutdown_timer", Some(999), None).is_err());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn enable_shutdown_privilege_succeeds_for_current_user() {
        assert!(win::enable_shutdown_privilege().is_ok());
    }
}
