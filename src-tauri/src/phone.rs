use keyring::{Entry, Error as KeyringError};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PhoneConfig {
    pub url: String,
    pub enabled: bool,
}
fn credential() -> Result<Entry, String> {
    Entry::new("com.alican.ackdeck", "phone-owner")
        .map_err(|_| "Telefon kimlik bilgilerine erişilemedi.".into())
}
fn read_config(app: &tauri::AppHandle) -> Result<PhoneConfig, String> {
    let path = app
        .path()
        .app_config_dir()
        .map_err(|_| "Telefon ayarları okunamadı.")?
        .join("phone.v1.json");
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|_| "Telefon ayarları okunamadı. Mevcut ayarlar korunuyor.".into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(PhoneConfig::default()),
        Err(_) => Err("Telefon ayarları okunamadı.".into()),
    }
}
const OFFLINE_BEACON_TIMEOUT: Duration = Duration::from_millis(450);

fn valid_url(input: &str) -> bool {
    let Ok(url) = reqwest::Url::parse(input) else {
        return false;
    };
    url.scheme() == "https"
        && url.host_str().is_some_and(|host| {
            host.ends_with(".workers.dev")
                && host.len() > ".workers.dev".len()
                && !host.starts_with('.')
                && !host.contains("..")
        })
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none()
        && url.path() == "/"
        && url.port().is_none()
}
#[tauri::command]
pub fn phone_status(app: tauri::AppHandle) -> Result<Value, String> {
    let config = read_config(&app)?;
    let configured = match credential()?.get_password() {
        Ok(value) if !value.is_empty() => true,
        Err(KeyringError::NoEntry) => false,
        Ok(_) => false,
        Err(_) => return Err("Telefon kimlik bilgilerine erişilemedi.".into()),
    };
    Ok(json!({"url":config.url,"enabled":config.enabled,"configured":configured}))
}
fn valid_owner_secret(input: &str) -> bool {
    let trimmed = input.trim();
    trimmed.len() >= 32
        && trimmed.len() <= 256
        && !trimmed.chars().any(|c| c.is_control() || c.is_whitespace())
}

#[tauri::command]
pub fn phone_save_owner_secret(window: tauri::WebviewWindow, secret: String) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Bu işlem yalnızca ana pencereden yapılabilir.".into());
    }
    let clean = secret.trim();
    if !valid_owner_secret(clean) {
        return Err("Sahip anahtarı en az 32 karakter olmalı ve boşluk içermemelidir.".into());
    }
    credential()?
        .set_password(clean)
        .map_err(|_| "Sahip anahtarı Windows Kimlik Bilgisi Yöneticisi'ne kaydedilemedi.".into())
}

#[tauri::command]
pub fn phone_configure(app: tauri::AppHandle, url: String, enabled: bool) -> Result<(), String> {
    if !valid_url(&url) {
        return Err("Geçerli bir HTTPS workers.dev adresi girin.".into());
    }
    if enabled && credential()?.get_password().is_err() {
        return Err(
            "Önce PHONE_SETUP.md içindeki güvenli sahip anahtarı kurulumunu tamamlayın.".into(),
        );
    }
    let directory = app
        .path()
        .app_config_dir()
        .map_err(|_| "Telefon ayarları kaydedilemedi.")?;
    std::fs::create_dir_all(&directory).map_err(|_| "Telefon ayarları kaydedilemedi.")?;
    let bytes = serde_json::to_vec(&PhoneConfig {
        url: url.trim_end_matches('/').to_string(),
        enabled,
    })
    .map_err(|_| "Telefon ayarları kaydedilemedi.")?;
    std::fs::write(directory.join("phone.v1.json"), bytes)
        .map_err(|_| "Telefon ayarları kaydedilemedi.".into())
}
fn route(operation: &str, body: &Value) -> Result<(&'static str, String), String> {
    let result = match operation {
        "status" => ("GET", "status".into()),
        "pair" => ("POST", "pair".into()),
        "devices" => ("GET", "devices".into()),
        "revoke" => ("POST", "revoke".into()),
        "mutate" => ("POST", "mutations".into()),
        "heartbeat" => ("POST", "heartbeat".into()),
        "workspaces" => ("POST", "workspaces".into()),
        "inbox" => ("GET", "inbox".into()),
        "commands" => ("GET", "commands".into()),
        "claim" => ("POST", "commands/claim".into()),
        "result" => ("POST", "commands/result".into()),
        "ai_key_status" => ("GET", "ai/key".into()),
        "ai_key_clear" => ("DELETE", "ai/key".into()),
        "ai_threads_list" => ("GET", "ai/threads".into()),
        "ai_thread_upsert" => {
            let id = body
                .get("id")
                .and_then(Value::as_str)
                .ok_or("Sohbet kimliği geçersiz.")?;
            if !safe_id(id) {
                return Err("Sohbet kimliği geçersiz.".into());
            }
            ("PUT", format!("ai/threads/{id}"))
        }
        "ai_thread_delete" => {
            let id = body
                .get("id")
                .and_then(Value::as_str)
                .ok_or("Sohbet kimliği geçersiz.")?;
            if !safe_id(id) {
                return Err("Sohbet kimliği geçersiz.".into());
            }
            let path = match body.get("deletedAt") {
                None | Some(Value::Null) => format!("ai/threads/{id}"),
                Some(v) => {
                    let ts = v.as_u64().ok_or("Silme zamanı geçersiz.")?;
                    format!("ai/threads/{id}?deletedAt={ts}")
                }
            };
            ("DELETE", path)
        }
        "deck_poll" => ("GET", "deck/poll".into()),
        "deck_state" => ("POST", "deck/state".into()),
        "sync" => (
            "GET",
            format!(
                "sync?cursor={}",
                body.get("cursor")
                    .and_then(Value::as_u64)
                    .ok_or("Eşitleme bilgisi geçersiz.")?
            ),
        ),
        "handled" | "delete_inbox" => {
            let id = body
                .get("id")
                .and_then(Value::as_str)
                .ok_or("Gönderi bilgisi geçersiz.")?;
            if !safe_id(id) {
                return Err("Gönderi bilgisi geçersiz.".into());
            }
            (
                if operation == "handled" {
                    "PATCH"
                } else {
                    "DELETE"
                },
                format!("inbox/{id}"),
            )
        }
        "push/test-device" => ("POST", "push/test-device".into()),
        _ => return Err("Telefon işlemi desteklenmiyor.".into()),
    };
    Ok(result)
}
fn safe_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"_.-".contains(&byte))
}
pub(crate) async fn request(
    app: &tauri::AppHandle,
    method: &str,
    path: &str,
    body: Value,
) -> Result<reqwest::Response, String> {
    let config = read_config(app)?;
    if !config.enabled || !valid_url(&config.url) {
        return Err("Telefon entegrasyonu kapalı veya yapılandırılmamış.".into());
    }
    let secret = credential()?
        .get_password()
        .map_err(|_| "Telefon sahibi anahtarı ayarlanmamış.")?;
    if secret.is_empty() {
        return Err("Telefon sahibi anahtarı ayarlanmamış.".into());
    }
    let serialized = body.to_string();
    let max_body = if path.starts_with("ai/threads/") { 262_144 } else { 65536 };
    if serialized.len() > max_body || crate::privacy::unsafe_sync(&body) || serialized.contains(&secret) {
        return Err("Telefon isteği çok büyük veya gizli bilgi içeriyor.".into());
    }
    let client = crate::http_client::no_redirect_client()?;
    let method =
        reqwest::Method::from_bytes(method.as_bytes()).map_err(|_| "Telefon isteği geçersiz.")?;
    let mut req = client
        .request(method.clone(), format!("{}/api/{path}", config.url))
        .timeout(Duration::from_secs(30))
        .header("X-ACKDeck-Schema", "7")
        .bearer_auth(&secret);
    if method != reqwest::Method::GET {
        req = req.json(&body);
    }
    let response = req
        .send()
        .await
        .map_err(|_| "Telefon sunucusuna ulaşılamadı.")?;
    if !response.status().is_success() {
        let status = response.status().as_u16();
        if let Ok(err_json) = response.json::<Value>().await {
            if let Some(err_msg) = err_json.get("error").and_then(Value::as_str) {
                return Err(err_msg.to_string());
            }
        }
        return Err(match status {
            401 | 403 => {
                "Telefon erişimi doğrulanamadı. Sahip anahtarı ve sunucu adresini kontrol edin."
            }
            409 => "Kayıt başka cihazda değişmiş veya istek daha önce işlenmiş.",
            410 => "Dosyanın saklama süresi dolmuş.",
            429 => "Ücretsiz hizmet sınırına ulaşıldı. Daha sonra tekrar deneyin.",
            _ => "Telefon işlemi tamamlanamadı.",
        }
        .into());
    }
    Ok(response)
}
#[tauri::command]
pub async fn phone_request(
    app: tauri::AppHandle,
    operation: String,
    body: Value,
) -> Result<Value, String> {
    let (method, path) = route(&operation, &body)?;
    let mut response = request(&app, method, &path, body).await?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Telefon yanıtı okunamadı.")?
    {
        if bytes.len() + chunk.len() > 2_000_000 {
            return Err("Telefon yanıtı çok büyük.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let value = String::from_utf8(bytes).map_err(|_| "Telefon yanıtı okunamadı.")?;
    let secret = credential()?
        .get_password()
        .map_err(|_| "Telefon kimlik bilgilerine erişilemedi.")?;
    if secret.is_empty() {
        return Err("Telefon sahibi anahtarı ayarlanmamış.".into());
    }
    if value.contains(&secret) || crate::privacy::has_google_key(&value) {
        return Err("Telefon yanıtı güvenli biçimde işlenemedi.".into());
    }
    serde_json::from_str(&value).map_err(|_| "Telefon yanıtı okunamadı.".into())
}
#[tauri::command]
pub async fn phone_download(
    app: tauri::AppHandle,
    id: String,
    name: String,
) -> Result<bool, String> {
    if !safe_id(&id) || name.is_empty() || name.len() > 180 || name.contains(['/', '\\', ':']) {
        return Err("Gönderi bilgisi geçersiz.".into());
    }
    let mut response = request(&app, "GET", &format!("attachments/{id}"), Value::Null).await?;
    let mime = response
        .headers()
        .get("content-type")
        .and_then(|header| header.to_str().ok())
        .unwrap_or("")
        .to_string();
    if ![
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/heic",
        "application/pdf",
        "audio/mp4",
        "audio/mpeg",
        "audio/ogg",
        "audio/webm",
        "audio/wav",
        "text/plain",
    ]
    .contains(&mime.as_str())
    {
        return Err("Bu dosya türü indirilemez.".into());
    }
    let extension = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    if ![
        "png", "jpg", "jpeg", "webp", "heic", "pdf", "mp4", "m4a", "mp3", "ogg", "webm", "wav",
        "txt",
    ]
    .contains(&extension.as_str())
    {
        return Err("Dosya uzantısı desteklenmiyor.".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "Dosya indirilemedi.")? {
        if bytes.len() + chunk.len() > 10 * 1024 * 1024 {
            return Err("Dosya en fazla 10 MB olabilir.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    if bytes.starts_with(b"MZ") || bytes.starts_with(b"#!") {
        return Err("Çalıştırılabilir içerik indirilemez.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let Some(destination) = app
            .dialog()
            .file()
            .set_title("Telefon gelenini kaydet")
            .set_file_name(&name)
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = destination
            .into_path()
            .map_err(|_| "Dosya konumu geçersiz.")?;
        if !path
            .extension()
            .is_some_and(|value| value.eq_ignore_ascii_case(&extension))
        {
            return Err("Dosya uzantısını değiştirmeden kaydedin.".into());
        }
        std::fs::write(path, bytes).map_err(|_| "Dosya kaydedilemedi.")?;
        Ok(true)
    })
    .await
    .map_err(|_| "Dosya kaydedilemedi.".to_string())?
}
#[tauri::command]
pub async fn phone_provision_mobile_ai(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Bu işlem yalnızca ana pencereden yapılabilir.".into());
    }
    let config = read_config(&app)?;
    if !config.enabled || !valid_url(&config.url) {
        return Err("Önce telefon entegrasyonunu etkinleştirin.".into());
    }
    let owner_secret = credential()?
        .get_password()
        .map_err(|_| "Telefon sahibi anahtarı ayarlanmamış.")?;
    if owner_secret.is_empty() {
        return Err("Telefon sahibi anahtarı ayarlanmamış.".into());
    }
    let gemini_entry = Entry::new("com.alican.ackdeck", "gemini-api-key")
        .map_err(|_| "Windows kimlik bilgilerine erişilemedi.")?;
    let gemini_key = match gemini_entry.get_password() {
        Ok(k) if !k.trim().is_empty() => k.trim().to_string(),
        _ => return Err("Önce Ayarlar > Bağlantılar > ACK AI bölümünden Gemini API anahtarını kaydedin.".into()),
    };
    let client = crate::http_client::no_redirect_client()?;
    let base_url = config.url.trim_end_matches('/');
    let response = client
        .post(format!("{base_url}/api/ai/key"))
        .timeout(Duration::from_secs(25))
        .header("X-ACKDeck-Schema", "7")
        .bearer_auth(&owner_secret)
        .json(&json!({ "apiKey": gemini_key }))
        .send()
        .await
        .map_err(|e| format!("Telefon sunucusuna ulaşılamadı: {e}"))?;
    if !response.status().is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!("Mobil ACK AI bulut anahtarı kaydedilemedi: {body}"));
    }
    Ok(())
}
pub fn send_offline_beacon(app: &tauri::AppHandle) {
    let Ok(config) = read_config(app) else { return; };
    if !config.enabled || !valid_url(&config.url) { return; }
    let Ok(entry) = credential() else { return; };
    let Ok(secret) = entry.get_password() else { return; };
    if secret.is_empty() { return; }
    let base_url = config.url.trim_end_matches('/');
    if let Ok(client) = crate::http_client::shared_client() {
        let req = client
            .post(format!("{base_url}/api/heartbeat"))
            .timeout(OFFLINE_BEACON_TIMEOUT)
            .header("X-ACKDeck-Schema", "7")
            .bearer_auth(&secret)
            .json(&json!({ "offline": true }));
        tauri::async_runtime::block_on(async move {
            let _ = tokio::time::timeout(OFFLINE_BEACON_TIMEOUT, req.send()).await;
        });
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn owner_routes_and_urls_are_bounded() {
        assert!(valid_url("https://ack-deck-phone.ack-deck-cloud.workers.dev"));
        assert!(valid_url("https://my-custom.workers.dev"));
        assert!(valid_url("https://ack-deck-phone.example.workers.dev"));
        for url in [
            "https://workers.dev",
            "https://.workers.dev",
            "https://a..workers.dev",
            "http://my-custom.workers.dev",
            "http://example.workers.dev",
            "https://evil.com",
            "https://example.com",
            "https://user:secret@example.workers.dev",
            "https://example.workers.dev/path",
            "https://my-custom.workers.dev:8443",
            "https://my-custom.workers.dev?a=1",
            "https://my-custom.workers.dev#frag",
        ] {
            assert!(!valid_url(url), "Expected invalid URL: {url}");
        }
        assert_eq!(OFFLINE_BEACON_TIMEOUT, Duration::from_millis(450));
        for operation in [
            "execute_command",
            "open_path",
            "launch_executable_path",
            "run_powershell",
        ] {
            assert!(route(operation, &json!({})).is_err());
        }
        assert!(route("delete_inbox", &json!({"id":"../file"})).is_err());
        assert_eq!(
            route("ai_thread_delete", &json!({"id":"t-1","deletedAt":123456})).unwrap(),
            ("DELETE", "ai/threads/t-1?deletedAt=123456".to_string())
        );
        assert_eq!(
            route("ai_thread_delete", &json!({"id":"t-1"})).unwrap(),
            ("DELETE", "ai/threads/t-1".to_string())
        );
        assert!(route("ai_thread_delete", &json!({"id":"t-1","deletedAt":-1})).is_err());
        assert!(route("ai_thread_delete", &json!({"id":"t-1","deletedAt":"bad"})).is_err());
        assert!(valid_owner_secret(&"a".repeat(32)));
        assert!(!valid_owner_secret(&"a".repeat(31)));
        assert!(!valid_owner_secret(&format!("{} {}", "a".repeat(16), "b".repeat(16))));
        assert!(!valid_owner_secret(&format!("{}\n{}", "a".repeat(20), "b".repeat(20))));
    }
}
