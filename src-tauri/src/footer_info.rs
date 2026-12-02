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

fn tag<'a>(text: &'a str, name: &str) -> Option<&'a str> {
    text.split_once(&format!("<{name}>"))?
        .1
        .split_once(&format!("</{name}>"))
        .map(|v| v.0)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rate {
    code: String,
    buying: f64,
    selling: f64,
    change_percent: Option<f64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    sparkline: Vec<f64>,
}
#[derive(Serialize)]
pub struct Rates {
    date: String,
    rates: Vec<Rate>,
}

fn parse_rates(xml: &str) -> Option<Rates> {
    let date = xml.split_once("Tarih=\"")?.1.split_once('"')?.0.to_owned();
    let mut rates = Vec::new();
    for code in ["USD", "EUR", "GBP"] {
        let block = xml
            .split_once(&format!("CurrencyCode=\"{code}\""))?
            .1
            .split_once("</Currency>")?
            .0;
        let buying: f64 = tag(block, "ForexBuying")?.parse().ok()?;
        let selling: f64 = tag(block, "ForexSelling")?.parse().ok()?;
        if !buying.is_finite() || !selling.is_finite() || buying <= 0.0 || selling <= 0.0 {
            return None;
        }
        rates.push(Rate {
            code: code.into(),
            buying,
            selling,
            change_percent: None,
            sparkline: Vec::new(),
        });
    }
    Some(Rates { date, rates })
}

fn parse_change_percent(val: &Value) -> Option<f64> {
    let raw = val.as_f64().or_else(|| {
        val.as_str()?
            .trim()
            .trim_start_matches('%')
            .trim_end_matches('%')
            .replace(',', ".")
            .parse::<f64>()
            .ok()
    })?;
    if raw.is_finite() && raw.abs() < 500.0 {
        Some((raw * 100.0).round() / 100.0)
    } else {
        None
    }
}

struct TruncgilPayload {
    gra: Option<Rate>,
    xu100: Option<Rate>,
    fiat_changes: Vec<(&'static str, f64)>,
}

async fn fetch_truncgil_rates(client: &reqwest::Client) -> TruncgilPayload {
    let json: Value = match client
        .get("https://finans.truncgil.com/v4/today.json")
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        )
        .header("Accept", "application/json")
        .send()
        .await
    {
        Ok(res) => match res.error_for_status() {
            Ok(res) => res.json().await.unwrap_or(Value::Null),
            Err(_) => Value::Null,
        },
        Err(_) => Value::Null,
    };

    let gra_rate = (|| {
        let gra = &json["GRA"];
        let buying = gra["Buying"]
            .as_f64()
            .or_else(|| gra["Buying"].as_str()?.replace(',', ".").parse().ok())?;
        let selling = gra["Selling"]
            .as_f64()
            .or_else(|| gra["Selling"].as_str()?.replace(',', ".").parse().ok())?;
        if buying.is_finite() && selling.is_finite() && buying > 0.0 && selling > 0.0 {
            Some(Rate {
                code: "GRA".into(),
                buying,
                selling,
                change_percent: parse_change_percent(&gra["Change"]),
                sparkline: Vec::new(),
            })
        } else {
            None
        }
    })();

    let xu100_rate = (|| {
        let xu = &json["XU100"];
        let selling = xu["Selling"]
            .as_f64()
            .or_else(|| xu["Selling"].as_str()?.replace(',', ".").parse().ok())?;
        let buying = xu["Buying"]
            .as_f64()
            .or_else(|| xu["Buying"].as_str()?.replace(',', ".").parse().ok())
            .unwrap_or(selling);
        if selling.is_finite() && selling > 0.0 {
            Some(Rate {
                code: "XU100".into(),
                buying,
                selling,
                change_percent: parse_change_percent(&xu["Change"]),
                sparkline: Vec::new(),
            })
        } else {
            None
        }
    })();

    let mut fiat_changes = Vec::new();
    for code in ["USD", "EUR", "GBP"] {
        if let Some(chg) = parse_change_percent(&json[code]["Change"]) {
            fiat_changes.push((code, chg));
        }
    }

    TruncgilPayload {
        gra: gra_rate,
        xu100: xu100_rate,
        fiat_changes,
    }
}

async fn fetch_crypto_rates(client: &reqwest::Client) -> (Option<Rate>, Option<Rate>) {
    // 1. Try Binance 24hr public ticker API (price + 24h % change in one call)
    let binance_res = client
        .get("https://api.binance.com/api/v3/ticker/24hr?symbols=%5B%22BTCUSDT%22,%22ETHUSDT%22%5D")
        .send()
        .await;

    if let Ok(res) = binance_res {
        if let Ok(items) = res.json::<Vec<Value>>().await {
            let mut btc = None;
            let mut eth = None;
            for item in items {
                let sym = item["symbol"].as_str().unwrap_or_default();
                let price: f64 = item["lastPrice"]
                    .as_str()
                    .and_then(|s| s.parse().ok())
                    .unwrap_or_default();
                let change_percent = parse_change_percent(&item["priceChangePercent"]);
                if price > 0.0 {
                    if sym == "BTCUSDT" {
                        btc = Some(Rate {
                            code: "BTC".into(),
                            buying: price,
                            selling: price,
                            change_percent,
                            sparkline: Vec::new(),
                        });
                    } else if sym == "ETHUSDT" {
                        eth = Some(Rate {
                            code: "ETH".into(),
                            buying: price,
                            selling: price,
                            change_percent,
                            sparkline: Vec::new(),
                        });
                    }
                }
            }
            if btc.is_some() || eth.is_some() {
                return (btc, eth);
            }
        }
    }

    // 2. Fallback to CoinGecko
    let cg_res = client
        .get("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true")
        .send()
        .await;

    if let Ok(res) = cg_res {
        if let Ok(json) = res.json::<Value>().await {
            let btc_price = json["bitcoin"]["usd"].as_f64().unwrap_or_default();
            let eth_price = json["ethereum"]["usd"].as_f64().unwrap_or_default();
            let btc = if btc_price > 0.0 {
                Some(Rate {
                    code: "BTC".into(),
                    buying: btc_price,
                    selling: btc_price,
                    change_percent: parse_change_percent(&json["bitcoin"]["usd_24h_change"]),
                    sparkline: Vec::new(),
                })
            } else {
                None
            };
            let eth = if eth_price > 0.0 {
                Some(Rate {
                    code: "ETH".into(),
                    buying: eth_price,
                    selling: eth_price,
                    change_percent: parse_change_percent(&json["ethereum"]["usd_24h_change"]),
                    sparkline: Vec::new(),
                })
            } else {
                None
            };
            return (btc, eth);
        }
    }

    (None, None)
}

async fn fetch_tcmb_rates(client: &reqwest::Client) -> Option<Rates> {
    let xml = client
        .get("https://www.tcmb.gov.tr/kurlar/today.xml")
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .text()
        .await
        .ok()?;
    parse_rates(&xml)
}

fn build_rates_result(
    tcmb: Option<Rates>,
    gold_rate: Option<Rate>,
    btc_rate: Option<Rate>,
    eth_rate: Option<Rate>,
    xu100_rate: Option<Rate>,
) -> Result<Rates, String> {
    let mut date = String::new();
    let mut rates = Vec::new();
    if let Some(tcmb_rates) = tcmb {
        date = tcmb_rates.date;
        rates.extend(tcmb_rates.rates);
    }
    for extra in [gold_rate, btc_rate, eth_rate, xu100_rate]
        .into_iter()
        .flatten()
    {
        rates.push(extra);
    }
    if rates.is_empty() {
        return Err("Kurlar alınamadı.".into());
    }
    Ok(Rates { date, rates })
}

async fn fetch_yahoo_chart(client: &reqwest::Client, symbol: &str) -> (Vec<f64>, Option<f64>) {
    let url = format!(
        "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?range=5d&interval=1h"
    );
    let Ok(res) = client
        .get(&url)
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        )
        .send()
        .await
    else {
        return (Vec::new(), None);
    };
    let Ok(res) = res.error_for_status() else {
        return (Vec::new(), None);
    };
    let Ok(json) = res.json::<Value>().await else {
        return (Vec::new(), None);
    };
    let Some(result) = json["chart"]["result"].get(0) else {
        return (Vec::new(), None);
    };
    let mut closes: Vec<f64> = result["indicators"]["quote"]
        .get(0)
        .and_then(|q| q["close"].as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_f64())
                .filter(|v| v.is_finite() && *v > 0.0)
                .collect()
        })
        .unwrap_or_default();
    if closes.len() > 24 {
        closes = closes[closes.len() - 24..].to_vec();
    }
    let change = if let Some(&last) = closes.last() {
        let base = if closes.len() >= 2 {
            closes[0]
        } else {
            result["meta"]["chartPreviousClose"]
                .as_f64()
                .unwrap_or(0.0)
        };
        if base.is_finite() && base > 0.0 {
            let pct = ((last - base) / base) * 100.0;
            if pct.is_finite() && pct.abs() < 500.0 {
                Some((pct * 100.0).round() / 100.0)
            } else {
                None
            }
        } else {
            None
        }
    } else {
        None
    };
    (closes, change)
}

async fn fetch_binance_sparkline(client: &reqwest::Client, symbol: &str) -> Vec<f64> {
    let url = format!(
        "https://api.binance.com/api/v3/klines?symbol={symbol}&interval=1h&limit=24"
    );
    let Ok(res) = client.get(&url).send().await else {
        return Vec::new();
    };
    let Ok(res) = res.error_for_status() else {
        return Vec::new();
    };
    let Ok(rows) = res.json::<Vec<Value>>().await else {
        return Vec::new();
    };
    rows.iter()
        .filter_map(|row| row.get(4)?.as_str()?.parse::<f64>().ok())
        .filter(|v| v.is_finite() && *v > 0.0)
        .collect()
}

#[tauri::command]
pub async fn footer_rates() -> Result<Rates, String> {
    let c = client()?;
    let c_tcmb = c.clone();
    let c_truncgil = c.clone();
    let c_usd = c.clone();
    let c_eur = c.clone();
    let c_gbp = c.clone();
    let c_gra = c.clone();
    let c_xu = c.clone();
    let c_btc = c.clone();
    let c_eth = c.clone();

    let tcmb_task = tauri::async_runtime::spawn(async move { fetch_tcmb_rates(&c_tcmb).await });
    let truncgil_task =
        tauri::async_runtime::spawn(async move { fetch_truncgil_rates(&c_truncgil).await });
    let usd_spark_task =
        tauri::async_runtime::spawn(async move { fetch_yahoo_chart(&c_usd, "USDTRY=X").await });
    let eur_spark_task =
        tauri::async_runtime::spawn(async move { fetch_yahoo_chart(&c_eur, "EURTRY=X").await });
    let gbp_spark_task =
        tauri::async_runtime::spawn(async move { fetch_yahoo_chart(&c_gbp, "GBPTRY=X").await });
    let gra_spark_task =
        tauri::async_runtime::spawn(async move { fetch_yahoo_chart(&c_gra, "GC=F").await });
    let xu_spark_task =
        tauri::async_runtime::spawn(async move { fetch_yahoo_chart(&c_xu, "XU100.IS").await });
    let btc_spark_task =
        tauri::async_runtime::spawn(async move { fetch_binance_sparkline(&c_btc, "BTCUSDT").await });
    let eth_spark_task =
        tauri::async_runtime::spawn(async move { fetch_binance_sparkline(&c_eth, "ETHUSDT").await });

    let (mut btc_rate, mut eth_rate) = fetch_crypto_rates(&c).await;
    let mut tcmb_rates = tcmb_task.await.ok().flatten();
    let mut truncgil = truncgil_task.await.ok().unwrap_or(TruncgilPayload {
        gra: None,
        xu100: None,
        fiat_changes: Vec::new(),
    });
    let (usd_spark, usd_chg) = usd_spark_task.await.ok().unwrap_or_default();
    let (eur_spark, eur_chg) = eur_spark_task.await.ok().unwrap_or_default();
    let (gbp_spark, gbp_chg) = gbp_spark_task.await.ok().unwrap_or_default();
    let (gra_spark, gra_chg) = gra_spark_task.await.ok().unwrap_or_default();
    let (xu_spark, xu_chg) = xu_spark_task.await.ok().unwrap_or_default();
    let btc_spark = btc_spark_task.await.ok().unwrap_or_default();
    let eth_spark = eth_spark_task.await.ok().unwrap_or_default();

    if let Some(ref mut tcmb) = tcmb_rates {
        for r in &mut tcmb.rates {
            if let Some((_, chg)) = truncgil.fiat_changes.iter().find(|(c, _)| *c == r.code) {
                r.change_percent = Some(*chg);
            }
            match r.code.as_str() {
                "USD" => {
                    r.sparkline = usd_spark.clone();
                    if r.change_percent.is_none() {
                        r.change_percent = usd_chg;
                    }
                }
                "EUR" => {
                    r.sparkline = eur_spark.clone();
                    if r.change_percent.is_none() {
                        r.change_percent = eur_chg;
                    }
                }
                "GBP" => {
                    r.sparkline = gbp_spark.clone();
                    if r.change_percent.is_none() {
                        r.change_percent = gbp_chg;
                    }
                }
                _ => {}
            }
        }
    }
    if let Some(ref mut gra) = truncgil.gra {
        gra.sparkline = gra_spark;
        if gra.change_percent.is_none() {
            gra.change_percent = gra_chg;
        }
    } else if let (Some(&oz_usd), Some(&usd_try)) = (
        gra_spark.last(),
        usd_spark
            .last()
            .or_else(|| tcmb_rates.as_ref().and_then(|t| t.rates.iter().find(|r| r.code == "USD").map(|r| &r.selling))),
    ) {
        let gram_try = (oz_usd / 31.1034768) * usd_try;
        if gram_try.is_finite() && gram_try > 0.0 {
            let rounded = (gram_try * 100.0).round() / 100.0;
            truncgil.gra = Some(Rate {
                code: "GRA".into(),
                buying: rounded,
                selling: rounded,
                change_percent: gra_chg,
                sparkline: gra_spark,
            });
        }
    }
    if let Some(ref mut xu) = truncgil.xu100 {
        xu.sparkline = xu_spark;
        if xu.change_percent.is_none() {
            xu.change_percent = xu_chg;
        }
    } else if let Some(&last_xu) = xu_spark.last() {
        if last_xu.is_finite() && last_xu > 0.0 {
            let rounded = (last_xu * 100.0).round() / 100.0;
            truncgil.xu100 = Some(Rate {
                code: "XU100".into(),
                buying: rounded,
                selling: rounded,
                change_percent: xu_chg,
                sparkline: xu_spark,
            });
        }
    }
    if let Some(ref mut btc) = btc_rate {
        btc.sparkline = btc_spark;
    }
    if let Some(ref mut eth) = eth_rate {
        eth.sparkline = eth_spark;
    }

    build_rates_result(tcmb_rates, truncgil.gra, btc_rate, eth_rate, truncgil.xu100)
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rates_require_all_three_positive_forex_pairs() {
        let mut xml = String::from("<Tarih_Date Tarih=\"05.10.2026\">");
        for code in ["USD", "EUR", "GBP"] {
            xml.push_str(&format!("<Currency CurrencyCode=\"{code}\"><ForexBuying>40.25</ForexBuying><ForexSelling>40.50</ForexSelling></Currency>"));
        }
        let parsed = parse_rates(&xml).unwrap();
        assert_eq!(parsed.date, "05.10.2026");
        assert_eq!(parsed.rates.len(), 3);
        assert_eq!(parsed.rates[2].selling, 40.50);
        assert!(parse_rates(&xml.replace("40.25", "NaN")).is_none());
        assert!(parse_rates(&xml.replace("GBP", "XXX")).is_none());
        assert!(parse_rates("<html>Servis kullanılamıyor</html>").is_none());
    }

    #[test]
    fn build_rates_allows_partial_market_rates_when_tcmb_fails_and_errors_if_all_empty() {
        let gra = Rate {
            code: "GRA".into(),
            buying: 3100.0,
            selling: 3150.0,
            change_percent: Some(1.25),
            sparkline: vec![3100.0, 3120.0, 3150.0],
        };
        let btc = Rate {
            code: "BTC".into(),
            buying: 90000.0,
            selling: 90000.0,
            change_percent: Some(-0.85),
            sparkline: Vec::new(),
        };
        let partial = build_rates_result(None, Some(gra), Some(btc), None, None).unwrap();
        assert_eq!(partial.date, "");
        assert_eq!(partial.rates.len(), 2);
        assert_eq!(partial.rates[0].code, "GRA");
        assert_eq!(partial.rates[1].code, "BTC");
        assert_eq!(parse_change_percent(&serde_json::json!("%1,45")), Some(1.45));
        assert_eq!(parse_change_percent(&serde_json::json!("-2.34%")), Some(-2.34));

        let empty_err = build_rates_result(None, None, None, None, None);
        assert_eq!(empty_err.err().as_deref(), Some("Kurlar alınamadı."));

        let tcmb = Rates {
            date: "12.11.2026".into(),
            rates: vec![Rate {
                code: "USD".into(),
                buying: 41.0,
                selling: 41.2,
                change_percent: None,
                sparkline: Vec::new(),
            }],
        };
        let xu = Rate {
            code: "XU100".into(),
            buying: 9500.0,
            selling: 9500.0,
            change_percent: Some(0.5),
            sparkline: Vec::new(),
        };
        let full = build_rates_result(Some(tcmb), None, None, None, Some(xu)).unwrap();
        assert_eq!(full.date, "12.11.2026");
        assert_eq!(full.rates.len(), 2);
        assert_eq!(full.rates[0].code, "USD");
        assert_eq!(full.rates[1].code, "XU100");
    }
}
