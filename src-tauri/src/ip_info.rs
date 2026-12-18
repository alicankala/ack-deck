use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use std::net::Ipv4Addr;
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::time::Duration;
use windows_sys::Win32::Networking::WinInet::InternetGetConnectedState;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const PROTECTED_PROCESSES: &[&str] = &[
    "system",
    "idle",
    "registry",
    "smss",
    "csrss",
    "wininit",
    "services",
    "lsass",
    "svchost",
    "spoolsv",
    "dwm",
    "winlogon",
    "explorer",
    "ack-deck",
];

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LocalIpInfo {
    local_ipv4: Option<String>,
    adapter_name: Option<String>,
    gateway: Option<String>,
    internet_connected: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ListeningPort {
    pub port: u16,
    pub pid: u32,
    pub process_name: String,
    pub address: String,
}

#[tauri::command]
pub fn local_ip_info() -> LocalIpInfo {
    let interface = default_net::get_default_interface().ok();
    let local_ipv4 = interface
        .as_ref()
        .and_then(|item| item.ipv4.first())
        .map(|address| address.addr.to_string());
    let adapter_name = interface.as_ref().map(|item| {
        item.friendly_name
            .clone()
            .unwrap_or_else(|| item.name.clone())
    });
    let gateway = interface
        .as_ref()
        .and_then(|item| item.gateway.as_ref())
        .map(|value| value.ip_addr.to_string());
    let mut flags = 0;
    let internet_connected = unsafe { InternetGetConnectedState(&mut flags, 0) != 0 };
    LocalIpInfo {
        local_ipv4,
        adapter_name,
        gateway,
        internet_connected,
    }
}

#[tauri::command]
pub async fn public_ip_info() -> Option<String> {
    let client = crate::http_client::shared_client().ok()?;
    let response = client
        .get("https://api.ipify.org")
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    response
        .text()
        .await
        .ok()?
        .trim()
        .parse::<Ipv4Addr>()
        .ok()
        .map(|address| address.to_string())
}

fn parse_csv_line(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    for ch in line.chars() {
        match ch {
            '"' => in_quotes = !in_quotes,
            ',' if !in_quotes => {
                fields.push(current.trim().to_string());
                current.clear();
            }
            _ => current.push(ch),
        }
    }
    fields.push(current.trim().to_string());
    fields
}

fn process_name_map() -> HashMap<u32, String> {
    let mut map = HashMap::new();
    let output = match Command::new("tasklist")
        .args(["/FO", "CSV", "/NH"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        Ok(out) if out.status.success() => out,
        _ => return map,
    };
    let text = String::from_utf8_lossy(&output.stdout);
    for line in text.lines() {
        let cols = parse_csv_line(line);
        if cols.len() >= 2 {
            if let Ok(pid) = cols[1].parse::<u32>() {
                let clean = cols[0]
                    .trim_end_matches(".exe")
                    .trim_end_matches(".EXE")
                    .to_string();
                map.insert(pid, clean);
            }
        }
    }
    map
}

fn is_protected_process(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    PROTECTED_PROCESSES.iter().any(|p| *p == lower)
}

pub fn parse_netstat_listening(
    netstat_output: &str,
    names: &HashMap<u32, String>,
    self_pid: u32,
) -> Vec<ListeningPort> {
    let mut by_port: BTreeMap<(u16, u32), ListeningPort> = BTreeMap::new();
    for raw_line in netstat_output.lines() {
        let parts: Vec<&str> = raw_line.split_whitespace().collect();
        if parts.len() < 5 {
            continue;
        }
        if !parts[0].eq_ignore_ascii_case("TCP") {
            continue;
        }
        if !parts[3].eq_ignore_ascii_case("LISTENING") {
            continue;
        }
        let local_addr = parts[1];
        let pid: u32 = match parts[4].parse() {
            Ok(v) if v > 4 && v != self_pid => v,
            _ => continue,
        };
        let (host, port_str) = match local_addr.rsplit_once(':') {
            Some(pair) => pair,
            None => continue,
        };
        let port: u16 = match port_str.parse() {
            Ok(p) if p >= 1024 || matches!(p, 80 | 443 | 8080 | 8000 | 3000) => p,
            _ => continue,
        };
        if matches!(port, 135 | 139 | 445 | 5040 | 7680 | 49152..=65535) {
            continue;
        }
        let process_name = names
            .get(&pid)
            .cloned()
            .unwrap_or_else(|| format!("PID {pid}"));
        if is_protected_process(&process_name) {
            continue;
        }
        let address = if host == "0.0.0.0" || host == "[::]" || host == "[::1]" {
            "localhost".to_string()
        } else {
            host.trim_matches(['[', ']']).to_string()
        };
        by_port.entry((port, pid)).or_insert(ListeningPort {
            port,
            pid,
            process_name,
            address,
        });
    }
    by_port.into_values().collect()
}

fn list_listening_ports_blocking() -> Vec<ListeningPort> {
    let output = match Command::new("netstat")
        .args(["-ano", "-p", "TCP"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        Ok(out) if out.status.success() => out,
        _ => return Vec::new(),
    };
    let text = String::from_utf8_lossy(&output.stdout);
    let names = process_name_map();
    parse_netstat_listening(&text, &names, std::process::id())
}

#[tauri::command]
pub async fn list_listening_ports() -> Vec<ListeningPort> {
    tauri::async_runtime::spawn_blocking(list_listening_ports_blocking)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn kill_port_process(pid: u32) -> Result<(), String> {
    if pid <= 4 || pid == std::process::id() {
        return Err("Bu sistem süreci kapatılamaz.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let active = list_listening_ports_blocking();
        if !active.iter().any(|item| item.pid == pid) {
            return Err("Geçerli bir yerel port süreci bulunamadı.".to_string());
        }
        let status = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|_| "Süreç durdurulamadı.".to_string())?;
        if status.success() {
            Ok(())
        } else {
            Err("Süreç durdurulamadı (yetki gerekebilir).".to_string())
        }
    })
    .await
    .map_err(|_| "Süreç durdurulamadı.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_dev_ports_and_skips_protected_or_ephemeral() {
        let sample = "\
  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1200
  TCP    127.0.0.1:5173         0.0.0.0:0              LISTENING       4321
  TCP    [::1]:8787             [::]:0                 LISTENING       5555
  TCP    0.0.0.0:50123          0.0.0.0:0              LISTENING       4321
  TCP    127.0.0.1:3000         0.0.0.0:0              LISTENING       9999
";
        let mut names = HashMap::new();
        names.insert(1200, "svchost".to_string());
        names.insert(4321, "node".to_string());
        names.insert(5555, "workerd".to_string());
        names.insert(9999, "ack-deck".to_string());

        let ports = parse_netstat_listening(sample, &names, 9999);
        assert_eq!(ports.len(), 2);
        assert_eq!(ports[0].port, 5173);
        assert_eq!(ports[0].process_name, "node");
        assert_eq!(ports[1].port, 8787);
        assert_eq!(ports[1].process_name, "workerd");
    }
}
