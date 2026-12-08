use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(concat!("ACKDeck/", env!("CARGO_PKG_VERSION"), " (Windows)"))
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|_| "Bağlantı kurulamadı.".into())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HourlyForecast {
    pub time: String,
    pub temperature: f64,
    pub code: u64,
    pub precip_prob: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Weather {
    pub city: String,
    pub temperature: f64,
    pub code: u64,
    pub apparent_temperature: Option<f64>,
    pub humidity: Option<u64>,
    pub wind_speed: Option<f64>,
    pub temp_max: Option<f64>,
    pub temp_min: Option<f64>,
    pub hourly: Vec<HourlyForecast>,
}

#[tauri::command]
pub async fn footer_weather(city: String) -> Result<Weather, String> {
    let city = city.trim();
    if city.is_empty() || city.chars().count() > 80 || city.chars().any(char::is_control) {
        return Err("Geçerli bir şehir girin.".into());
    }
    let client = client()?;
    let geo: Value = client
        .get("https://geocoding-api.open-meteo.com/v1/search")
        .query(&[("name", city), ("count", "1"), ("language", "tr")])
        .send()
        .await
        .map_err(|_| "Hava durumu alınamadı.")?
        .error_for_status()
        .map_err(|_| "Hava durumu alınamadı.")?
        .json()
        .await
        .map_err(|_| "Hava durumu alınamadı.")?;
    let location = geo["results"]
        .as_array()
        .and_then(|items| items.first())
        .ok_or("Şehir bulunamadı. Yazımı kontrol edin.")?;
    let lat = location["latitude"].as_f64().ok_or("Şehir bulunamadı.")?;
    let lon = location["longitude"].as_f64().ok_or("Şehir bulunamadı.")?;
    let data: Value = client
        .get("https://api.open-meteo.com/v1/forecast")
        .query(&[
            ("latitude", lat.to_string()),
            ("longitude", lon.to_string()),
            (
                "current",
                "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m".into(),
            ),
            ("daily", "temperature_2m_max,temperature_2m_min".into()),
            ("hourly", "temperature_2m,weather_code,precipitation_probability".into()),
            ("forecast_hours", "24".into()),
            ("timezone", "auto".into()),
        ])
        .send()
        .await
        .map_err(|_| "Hava durumu alınamadı.")?
        .error_for_status()
        .map_err(|_| "Hava durumu alınamadı.")?
        .json()
        .await
        .map_err(|_| "Hava durumu alınamadı.")?;
    let temperature = data["current"]["temperature_2m"]
        .as_f64()
        .ok_or("Hava durumu alınamadı.")?;
    let code = data["current"]["weather_code"]
        .as_u64()
        .ok_or("Hava durumu alınamadı.")?;
    let apparent_temperature = data["current"]["apparent_temperature"].as_f64();
    let humidity = data["current"]["relative_humidity_2m"].as_u64();
    let wind_speed = data["current"]["wind_speed_10m"].as_f64();
    let temp_max = data["daily"]["temperature_2m_max"]
        .as_array()
        .and_then(|a| a.first())
        .and_then(|v| v.as_f64());
    let temp_min = data["daily"]["temperature_2m_min"]
        .as_array()
        .and_then(|a| a.first())
        .and_then(|v| v.as_f64());

    let mut hourly = Vec::new();
    let precips = data["hourly"]["precipitation_probability"].as_array();
    if let (Some(times), Some(temps), Some(codes)) = (
        data["hourly"]["time"].as_array(),
        data["hourly"]["temperature_2m"].as_array(),
        data["hourly"]["weather_code"].as_array(),
    ) {
        let count = times.len().min(temps.len()).min(codes.len()).min(12);
        for i in 0..count {
            if let (Some(t_str), Some(temp), Some(c)) = (
                times[i].as_str(),
                temps[i].as_f64(),
                codes[i].as_u64(),
            ) {
                let time = t_str.split('T').nth(1).unwrap_or(t_str).to_string();
                let precip_prob = precips
                    .and_then(|arr| arr.get(i))
                    .and_then(|v| v.as_u64().or_else(|| v.as_f64().map(|f| f.round().clamp(0.0, 100.0) as u64)))
                    .map(|p| p.min(100));
                hourly.push(HourlyForecast {
                    time,
                    temperature: temp,
                    code: c,
                    precip_prob,
                });
            }
        }
    }

    Ok(Weather {
        city: location["name"].as_str().unwrap_or(city).into(),
        temperature,
        code,
        apparent_temperature,
        humidity,
        wind_speed,
        temp_max,
        temp_min,
        hourly,
    })
}
