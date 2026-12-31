use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

const MECH_SETTINGS_PATH: &str = r"C:\Tools\MechControl\settings.json";
const POLL_TIMEOUT: Duration = Duration::from_millis(5500);
const POLL_INTERVAL: Duration = Duration::from_millis(200);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MechProfileOption {
    pub slot: u8,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MechStatus {
    pub available: bool,
    pub charge_limit: Option<u8>,
    pub last_profile: Option<u8>,
    pub profiles: Vec<MechProfileOption>,
}

fn default_profile_label(slot: u8) -> &'static str {
    match slot {
        3 => "🌙 Sessiz",
        4 => "⚖️ Dengeli",
        5 => "⚡ Tam Güç",
        _ => "Profil",
    }
}

fn default_profiles() -> Vec<MechProfileOption> {
    [3u8, 4, 5]
        .into_iter()
        .map(|slot| MechProfileOption {
            slot,
            label: default_profile_label(slot).to_string(),
        })
        .collect()
}

fn parse_mech_settings(raw: &str) -> Result<MechStatus, String> {
    let cleaned = raw.trim_start_matches('\u{feff}');
    let value: Value = serde_json::from_str(cleaned)
        .map_err(|err| format!("MechControl settings.json okunamadı: {err}"))?;

    let charge_limit = value
        .get("chargeLimit")
        .and_then(|v| v.as_u64())
        .and_then(|v| u8::try_from(v).ok())
        .filter(|&v| matches!(v, 50..=100));

    let last_profile = value
        .get("lastProfile")
        .and_then(|v| v.as_u64())
        .and_then(|v| u8::try_from(v).ok())
        .filter(|&v| matches!(v, 1..=5));

    let names = value.get("profileNames").and_then(|v| v.as_array());
    let profiles = [3u8, 4, 5]
        .into_iter()
        .map(|slot| {
            let idx = (slot - 1) as usize;
            let label = names
                .and_then(|arr| arr.get(idx))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string)
                .unwrap_or_else(|| default_profile_label(slot).to_string());
            MechProfileOption { slot, label }
        })
        .collect();

    Ok(MechStatus {
        available: true,
        charge_limit,
        last_profile,
        profiles,
    })
}

fn read_mech_status_from(path: &Path) -> Result<MechStatus, String> {
    if !path.exists() {
        return Ok(MechStatus {
            available: false,
            charge_limit: None,
            last_profile: None,
            profiles: default_profiles(),
        });
    }
    let raw = fs::read_to_string(path)
        .map_err(|err| format!("MechControl ayarları okunamadı: {err}"))?;
    parse_mech_settings(&raw)
}

fn charge_limit_task_name(limit: u8) -> Result<&'static str, String> {
    match limit {
        80 => Ok("ACKDeck-Battery-80"),
        100 => Ok("ACKDeck-Battery-Full"),
        _ => Err("Geçersiz şarj limiti. Yalnızca 80 veya 100 desteklenir.".to_string()),
    }
}

fn profile_task_name(slot: u8) -> Result<&'static str, String> {
    match slot {
        3 => Ok("ACKDeck-Profile-3"),
        4 => Ok("ACKDeck-Profile-4"),
        5 => Ok("ACKDeck-Profile-5"),
        _ => Err("Geçersiz performans profili. Yalnızca 3, 4 veya 5 desteklenir.".to_string()),
    }
}

#[cfg(windows)]
fn run_scheduled_task(task_name: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let output = Command::new("schtasks")
        .args(["/run", "/tn", task_name])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|err| format!("Görev Zamanlayıcı çalıştırılamadı: {err}"))?;

    if output.status.success() {
        return Ok(());
    }

    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let detail = if !stderr.is_empty() { stderr } else { stdout };

    if detail.is_empty() {
        Err(format!(
            "'{task_name}' görevi çalıştırılamadı. Önce scripts/setup-mechcontrol-tasks.ps1 dosyasını Yönetici olarak çalıştırın."
        ))
    } else {
        Err(format!(
            "'{task_name}' görevi çalıştırılamadı ({detail}). Kurulum için scripts/setup-mechcontrol-tasks.ps1 dosyasını Yönetici olarak çalıştırın."
        ))
    }
}

#[cfg(not(windows))]
fn run_scheduled_task(_task_name: &str) -> Result<(), String> {
    Err("MechControl yalnızca Windows üzerinde desteklenir.".to_string())
}

fn parse_tasklist_pids(csv: &str) -> HashSet<u32> {
    let mut pids = HashSet::new();
    for line in csv.lines() {
        let mut cols = line.split("\",\"");
        let Some(name) = cols.next() else {
            continue;
        };
        let Some(pid_col) = cols.next() else {
            continue;
        };
        if !name.trim_matches('"').eq_ignore_ascii_case("MechControl.exe") {
            continue;
        }
        if let Ok(pid) = pid_col.trim_matches('"').trim().parse::<u32>() {
            pids.insert(pid);
        }
    }
    pids
}

#[cfg(windows)]
fn mech_control_pids() -> HashSet<u32> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    Command::new("tasklist")
        .args(["/FI", "IMAGENAME eq MechControl.exe", "/FO", "CSV", "/NH"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|out| parse_tasklist_pids(&String::from_utf8_lossy(&out.stdout)))
        .unwrap_or_default()
}

#[cfg(not(windows))]
fn mech_control_pids() -> HashSet<u32> {
    HashSet::new()
}

fn wait_for_status<F>(previous_pids: &HashSet<u32>, predicate: F) -> Result<MechStatus, String>
where
    F: Fn(&MechStatus) -> bool,
{
    let path = Path::new(MECH_SETTINGS_PATH);
    let started = Instant::now();
    let mut settings_matched = false;

    while started.elapsed() < POLL_TIMEOUT {
        if let Ok(current) = read_mech_status_from(path) {
            if predicate(&current) {
                settings_matched = true;
                let current_pids = mech_control_pids();
                let restarted = current_pids.iter().any(|pid| !previous_pids.contains(pid));
                if restarted {
                    return Ok(current);
                }
            }
        }
        std::thread::sleep(POLL_INTERVAL);
    }

    if settings_matched {
        Err("Ayar yazıldı ancak MechControl.exe yeni süreçle yeniden başlatılamadı. Uygulamayı kontrol edin.".to_string())
    } else {
        Err("MechControl ayarı güncellenemedi. Görev Zamanlayıcı kurulumunu ve C:\\ProgramData\\ACKDeck\\ackdeck-apply.ps1 dosyasını kontrol edin.".to_string())
    }
}

#[tauri::command]
pub async fn get_mech_status() -> Result<MechStatus, String> {
    tokio::task::spawn_blocking(|| read_mech_status_from(Path::new(MECH_SETTINGS_PATH)))
        .await
        .map_err(|err| format!("MechControl durumu okunamadı: {err}"))?
}

#[tauri::command]
pub async fn set_charge_limit(limit: u8) -> Result<MechStatus, String> {
    let task_name = charge_limit_task_name(limit)?;
    tokio::task::spawn_blocking(move || {
        let path = Path::new(MECH_SETTINGS_PATH);
        if !path.exists() {
            return Err("MechControl settings.json bulunamadı.".to_string());
        }
        let previous_pids = mech_control_pids();
        run_scheduled_task(task_name)?;
        wait_for_status(&previous_pids, |status| {
            status.available && status.charge_limit == Some(limit)
        })
    })
    .await
    .map_err(|err| format!("Pil limiti güncellenemedi: {err}"))?
}

#[tauri::command]
pub async fn set_perf_profile(slot: u8) -> Result<MechStatus, String> {
    let task_name = profile_task_name(slot)?;
    tokio::task::spawn_blocking(move || {
        let path = Path::new(MECH_SETTINGS_PATH);
        if !path.exists() {
            return Err("MechControl settings.json bulunamadı.".to_string());
        }
        let previous_pids = mech_control_pids();
        run_scheduled_task(task_name)?;
        wait_for_status(&previous_pids, |status| {
            status.available && status.last_profile == Some(slot)
        })
    })
    .await
    .map_err(|err| format!("Performans profili güncellenemedi: {err}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_real_mechcontrol_settings_with_emojis() {
        let raw = r#"{
          "chargeLimit": 80,
          "lastProfile": 4,
          "profileNames": [
            "Profile 1",
            "Profile 2",
            "🌙 Sessiz",
            "⚖️ Dengeli",
            "⚡ Tam Güç"
          ]
        }"#;
        let parsed = parse_mech_settings(raw).expect("valid settings");
        assert!(parsed.available);
        assert_eq!(parsed.charge_limit, Some(80));
        assert_eq!(parsed.last_profile, Some(4));
        assert_eq!(parsed.profiles.len(), 3);
        assert_eq!(parsed.profiles[0].slot, 3);
        assert_eq!(parsed.profiles[0].label, "🌙 Sessiz");
        assert_eq!(parsed.profiles[1].label, "⚖️ Dengeli");
        assert_eq!(parsed.profiles[2].label, "⚡ Tam Güç");
    }

    #[test]
    fn rejects_missing_invalid_or_out_of_range_numeric_fields() {
        let parsed = parse_mech_settings(r#"{"chargeLimit": 150, "lastProfile": 99}"#)
            .expect("valid json with out-of-range fields");
        assert_eq!(parsed.charge_limit, None);
        assert_eq!(parsed.last_profile, None);
        assert_eq!(parsed.profiles[2].label, "⚡ Tam Güç");
    }

    #[test]
    fn parses_tasklist_csv_pids() {
        let csv = "\"MechControl.exe\",\"23048\",\"Console\",\"1\",\"25,400 K\"\r\n\"notepad.exe\",\"1234\",\"Console\",\"1\",\"5,000 K\"\r\n";
        let pids = parse_tasklist_pids(csv);
        assert!(pids.contains(&23048));
        assert!(!pids.contains(&1234));
    }

    #[test]
    fn validates_task_names_strictly() {
        assert_eq!(charge_limit_task_name(80).unwrap(), "ACKDeck-Battery-80");
        assert_eq!(charge_limit_task_name(100).unwrap(), "ACKDeck-Battery-Full");
        assert!(charge_limit_task_name(90).is_err());

        assert_eq!(profile_task_name(3).unwrap(), "ACKDeck-Profile-3");
        assert_eq!(profile_task_name(4).unwrap(), "ACKDeck-Profile-4");
        assert_eq!(profile_task_name(5).unwrap(), "ACKDeck-Profile-5");
        assert!(profile_task_name(2).is_err());
        assert!(profile_task_name(6).is_err());
    }
}
