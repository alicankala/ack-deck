use std::io::Write;
use tauri_plugin_dialog::DialogExt;
pub(crate) const MAX_BACKUP_BYTES: usize = 100 * 1024 * 1024;
// Local mirror of browser storage (same data IndexedDB already holds); only shape/size are checked.
pub(crate) fn valid_unlimited_store(content: &str) -> bool {
    if content.len() > MAX_BACKUP_BYTES {
        return false;
    }
    let Ok(serde_json::Value::Object(map)) = serde_json::from_str::<serde_json::Value>(content)
    else {
        return false;
    };
    map.len() <= 500
        && map.iter().all(|(key, val)| {
            (key.starts_with("ack-deck.") || key.starts_with("kontrol-merkezi."))
                && key.len() <= 160
                && val.is_string()
        })
}
pub(crate) fn valid_envelope(content: &str) -> bool {
    if content.len() > MAX_BACKUP_BYTES || crate::privacy::has_credentials(content) {
        return false;
    }
    let Ok(value) = serde_json::from_str::<serde_json::Value>(content) else {
        return false;
    };
    value
        .get("formatVersion")
        .and_then(|value| value.as_u64())
        .is_some_and(|version| version == 1 || version == 2)
        && value.get("data").is_some_and(|value| value.is_object())
}
pub fn get_backup_dir(app: &tauri::AppHandle) -> std::path::PathBuf {
    use tauri::Manager;
    let dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::current_dir().unwrap_or_default())
        .join("auto-backups");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

#[tauri::command]
pub async fn save_backup(
    app: tauri::AppHandle,
    content: String,
    file_name: String,
) -> Result<bool, String> {
    if !valid_envelope(&content)
        || !file_name.starts_with("ACKDeck-Backup-")
        || !file_name.ends_with(".json")
        || file_name.contains(['/', '\\'])
    {
        return Err("Yedek verileri geçersiz veya gizli anahtar içeriyor.".into());
    }
    let default_dir = get_backup_dir(&app);
    tauri::async_runtime::spawn_blocking(move || {
        let Some(file) = app
            .dialog()
            .file()
            .add_filter("JSON", &["json"])
            .set_file_name(file_name)
            .set_directory(default_dir)
            .set_title("ACKDeck yedeğini kaydet")
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = file.into_path().map_err(|_| "Yedek konumu geçersiz.")?;
        if !path
            .extension()
            .is_some_and(|extension| extension.to_string_lossy().eq_ignore_ascii_case("json"))
        {
            return Err("Yedek için .json uzantılı bir dosya seçin.".into());
        }
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let temp = path.with_file_name(format!(
            ".ackdeck-backup-{}-{}.tmp",
            std::process::id(),
            unique
        ));
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|_| "Yedek dosyası kaydedilemedi.")?;
        if file
            .write_all(content.as_bytes())
            .and_then(|_| file.sync_all())
            .is_err()
        {
            drop(file);
            let _ = std::fs::remove_file(&temp);
            return Err("Yedek dosyası kaydedilemedi.".into());
        }
        drop(file);
        if std::fs::rename(&temp, &path).is_err() {
            let _ = std::fs::remove_file(temp);
            return Err("Yedek dosyası kaydedilemedi.".into());
        }
        Ok(true)
    })
    .await
    .map_err(|_| "Yedek işlemi tamamlanamadı.".to_string())?
}
#[tauri::command]
pub async fn choose_backup(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let default_dir = get_backup_dir(&app);
    tauri::async_runtime::spawn_blocking(move || {
        let Some(file) = app
            .dialog()
            .file()
            .add_filter("JSON", &["json"])
            .set_directory(default_dir)
            .set_title("ACKDeck yedeğini seç")
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        let path = file.into_path().map_err(|_| "Yedek konumu geçersiz.")?;
        let metadata = std::fs::metadata(&path).map_err(|_| "Yedek dosyası okunamadı.")?;
        if metadata.len() > MAX_BACKUP_BYTES as u64 {
            return Err("Yedek dosyası çok büyük.".into());
        }
        let content = std::fs::read_to_string(path).map_err(|_| "Yedek dosyası okunamadı.")?;
        if !valid_envelope(&content) {
            return Err(
                "Geçerli bir ACKDeck yedeği seçin. Gizli anahtar içeren yedekler kabul edilmez."
                    .into(),
            );
        }
        Ok(Some(content))
    })
    .await
    .map_err(|_| "Yedek dosyası seçilemedi.".to_string())?
}
fn ensure_main_window(label: &str) -> Result<(), String> {
    if label != "main" {
        return Err("Bu işlem ana pencereden yapılmalıdır.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn save_auto_backup(
    app: tauri::AppHandle,
    content: String,
) -> Result<String, String> {
    if !valid_envelope(&content) {
        return Err("Yedek verileri geçersiz veya gizli anahtar içeriyor.".into());
    }
    let base_dir = get_backup_dir(&app);
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let file_name = format!("ACKDeck-AutoBackup-{}.zip", now);
    let target_path = base_dir.join(&file_name);

    let app_handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::portable_backup::write_zip_with_mode(&content, &target_path, true, |id| {
            crate::phone_media::read_cached(&app_handle, id)
        })
    })
    .await
    .map_err(|_| "Otomatik yedek işlemi tamamlanamadı.".to_string())??;

    // Rotate: keep at most 7 recent backups (supporting both .zip and legacy .json)
    if let Ok(entries) = std::fs::read_dir(&base_dir) {
        let mut files: Vec<(std::path::PathBuf, std::time::SystemTime)> = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file()
                && path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|name| {
                        name.starts_with("ACKDeck-AutoBackup-")
                            && (name.ends_with(".zip") || name.ends_with(".json"))
                    })
            {
                let modified = entry
                    .metadata()
                    .and_then(|m| m.modified())
                    .unwrap_or(std::time::UNIX_EPOCH);
                files.push((path, modified));
            }
        }
        files.sort_by(|a, b| b.1.cmp(&a.1));
        for (old_path, _) in files.into_iter().skip(7) {
            let _ = std::fs::remove_file(old_path);
        }
    }

    Ok(file_name)
}

pub(crate) fn valid_auto_backup_name(file_name: &str) -> bool {
    file_name.len() <= 120
        && file_name.starts_with("ACKDeck-AutoBackup-")
        && (file_name.ends_with(".zip") || file_name.ends_with(".json"))
        && !file_name.contains(['/', '\\'])
        && !file_name.contains("..")
}

#[tauri::command]
pub fn auto_backup_exists(app: tauri::AppHandle, file_name: String) -> Result<bool, String> {
    if !valid_auto_backup_name(&file_name) {
        return Ok(false);
    }
    let target = get_backup_dir(&app).join(file_name);
    Ok(target.is_file())
}

pub fn setup_ticker(app: &tauri::AppHandle) {
    use tauri::{Emitter, Manager};
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(5 * 60));
        // Skip immediate tick at t=0 (frontend runs its own 15s startup check).
        interval.tick().await;
        loop {
            interval.tick().await;
            if let Some(window) = handle.get_webview_window("main") {
                let _ = window.emit("ack-auto-backup-tick", ());
            }
        }
    });
}

#[tauri::command]
pub async fn open_auto_backup_dir(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    ensure_main_window(window.label())?;
    let base_dir = get_backup_dir(&app);

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&base_dir)
            .spawn()
            .map_err(|e| format!("Explorer başlatılamadı: {}", e))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        tauri_plugin_opener::open_path(base_dir.to_string_lossy().as_ref(), None::<&str>)
            .map_err(|_| "Yedekleme klasörü açılamadı.".to_string())
    }
}

#[tauri::command]
pub fn load_unlimited_store(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Result<Option<String>, String> {
    if window.label() != "main" {
        return Err("Depolama erişimi reddedildi.".into());
    }
    use tauri::Manager;
    let path = app
        .path()
        .app_data_dir()
        .map_err(|_| "Uygulama veri dizinine erişilemedi.")?
        .join("unlimited-storage.v1.json");
    if !path.exists() {
        return Ok(None);
    }
    let meta = std::fs::metadata(&path).map_err(|_| "Depolama dosyası okunamadı.")?;
    if meta.len() > MAX_BACKUP_BYTES as u64 {
        return Err("Depolama dosyası sınırın üzerinde.".into());
    }
    let content = std::fs::read_to_string(&path).map_err(|_| "Depolama dosyası okunamadı.")?;
    if !valid_unlimited_store(&content) {
        return Err("Depolama dosyası doğrulanamadı.".into());
    }
    Ok(Some(content))
}

#[tauri::command]
pub fn save_unlimited_store(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    content: String,
) -> Result<(), String> {
    if window.label() != "main" || !valid_unlimited_store(&content) {
        return Err("Depolama verileri doğrulanamadı.".into());
    }
    use tauri::Manager;
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Uygulama veri dizinine erişilemedi.")?;
    std::fs::create_dir_all(&dir).map_err(|_| "Depolama dizini oluşturulamadı.")?;
    let target = dir.join("unlimited-storage.v1.json");
    let unique = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let temp = dir.join(format!(
        ".unlimited-storage-{}-{}.tmp",
        std::process::id(),
        unique
    ));
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(|_| "Depolama dosyası yazılamadı.")?;
    if file
        .write_all(content.as_bytes())
        .and_then(|_| file.sync_all())
        .is_err()
    {
        drop(file);
        let _ = std::fs::remove_file(&temp);
        return Err("Depolama dosyası yazılamadı.".into());
    }
    drop(file);
    if std::fs::rename(&temp, &target).is_err() {
        let _ = std::fs::remove_file(&temp);
        return Err("Depolama dosyası güncellenemedi.".into());
    }
    Ok(())
}

pub(crate) fn media_export_spec(format: &str) -> Option<(&'static str, &'static str)> {
    match format {
        "csv" => Some(("CSV (Excel)", "csv")),
        "markdown" => Some(("Markdown", "md")),
        "json" => Some(("JSON", "json")),
        _ => None,
    }
}

pub(crate) fn valid_media_export_name(file_name: &str, ext: &str) -> bool {
    let suffix = format!(".{}", ext);
    file_name.len() <= 120
        && file_name.starts_with("ACKDeck-Koleksiyon-")
        && file_name.ends_with(&suffix)
        && !file_name.contains(['/', '\\'])
        && !file_name.contains("..")
}

#[tauri::command]
pub async fn save_media_export(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    content: String,
    file_name: String,
    format: String,
) -> Result<Option<String>, String> {
    ensure_main_window(window.label())?;
    let Some((filter_label, ext)) = media_export_spec(&format) else {
        return Err("Desteklenmeyen dışa aktarım biçimi.".into());
    };
    if content.len() > MAX_BACKUP_BYTES
        || crate::privacy::has_credentials(&content)
        || !valid_media_export_name(&file_name, ext)
    {
        return Err("Dışa aktarım verileri geçersiz veya gizli anahtar içeriyor.".into());
    }
    use tauri::Manager;
    let default_dir = app
        .path()
        .document_dir()
        .or_else(|_| app.path().desktop_dir())
        .unwrap_or_else(|_| get_backup_dir(&app));
    let fallback_name = file_name.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(file) = app
            .dialog()
            .file()
            .add_filter(filter_label, &[ext])
            .set_file_name(file_name)
            .set_directory(default_dir)
            .set_title("Koleksiyonu dışa aktar")
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let mut path = file.into_path().map_err(|_| "Kayıt konumu geçersiz.")?;
        match path.extension() {
            None => {
                path.set_extension(ext);
            }
            Some(chosen) if chosen.to_string_lossy().eq_ignore_ascii_case(ext) => {}
            Some(_) => {
                return Err(format!("Dosya uzantısı .{} olmalıdır.", ext));
            }
        }
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let temp = path.with_file_name(format!(
            ".ackdeck-export-{}-{}.tmp",
            std::process::id(),
            unique
        ));
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|_| "Dışa aktarım dosyası kaydedilemedi.")?;
        if file
            .write_all(content.as_bytes())
            .and_then(|_| file.sync_all())
            .is_err()
        {
            drop(file);
            let _ = std::fs::remove_file(&temp);
            return Err("Dışa aktarım dosyası kaydedilemedi.".into());
        }
        drop(file);
        if std::fs::rename(&temp, &path).is_err() {
            let _ = std::fs::remove_file(&temp);
            return Err("Dışa aktarım dosyası kaydedilemedi.".into());
        }
        let saved_name = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or(&fallback_name)
            .to_string();
        Ok(Some(saved_name))
    })
    .await
    .map_err(|_| "Dışa aktarım işlemi tamamlanamadı.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_unknown_formats_and_secrets() {
        assert!(valid_envelope(r#"{"formatVersion":1,"data":{}}"#));
        assert!(valid_envelope(r#"{"formatVersion":2,"data":{}}"#));
        assert!(!valid_envelope(r#"{"formatVersion":3,"data":{}}"#));
        assert!(valid_envelope(&format!(
            r#"{{"formatVersion":1,"data":{{"x":"{}"}}}}"#,
            ["AI", "za"].concat()
        )));
        assert!(!valid_envelope(&format!(
            r#"{{"formatVersion":1,"data":{{"x":"{}"}}}}"#,
            ["AI", "zaSyTestSecretKey1234567890"].concat()
        )));
        assert!(valid_unlimited_store(r#"{"ack-deck.notes.v1":"[]"}"#));
        assert!(!valid_unlimited_store(r#"{"other.key":"[]"}"#));
        assert!(valid_unlimited_store(&format!(
            r#"{{"ack-deck.notes.v1":"{} password=12345678"}}"#,
            ["AI", "za"].concat()
        )));
    }

    #[test]
    fn open_auto_backup_dir_requires_main_window() {
        assert!(ensure_main_window("main").is_ok());
        assert_eq!(
            ensure_main_window("secondary").err().as_deref(),
            Some("Bu işlem ana pencereden yapılmalıdır.")
        );
    }

    #[test]
    fn validates_auto_backup_filenames_strictly() {
        assert!(valid_auto_backup_name("ACKDeck-AutoBackup-1795603105.zip"));
        assert!(valid_auto_backup_name("ACKDeck-AutoBackup-1795603105.json"));
        assert!(!valid_auto_backup_name("../ACKDeck-AutoBackup-1.zip"));
        assert!(!valid_auto_backup_name("ACKDeck-AutoBackup-1/evil.zip"));
        assert!(!valid_auto_backup_name("ACKDeck-Backup-1.zip"));
    }

    #[test]
    fn validates_media_export_specs_and_filenames() {
        assert_eq!(media_export_spec("csv"), Some(("CSV (Excel)", "csv")));
        assert_eq!(media_export_spec("markdown"), Some(("Markdown", "md")));
        assert_eq!(media_export_spec("json"), Some(("JSON", "json")));
        assert_eq!(media_export_spec("xlsx"), None);
        assert!(valid_media_export_name("ACKDeck-Koleksiyon-2026-12-16.csv", "csv"));
        assert!(valid_media_export_name("ACKDeck-Koleksiyon-2026-12-16.md", "md"));
        assert!(valid_media_export_name("ACKDeck-Koleksiyon-2026-12-16.json", "json"));
        assert!(!valid_media_export_name("ACKDeck-Koleksiyon-2026-12-16.exe", "csv"));
        assert!(!valid_media_export_name("../ACKDeck-Koleksiyon-2026-12-16.csv", "csv"));
        assert!(!valid_media_export_name("other.csv", "csv"));
    }
}
